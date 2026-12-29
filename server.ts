import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { z } from 'zod';
import { LocalD1Database } from './server/db.ts';
import { createAdminRouter } from './server/adminRoutes.ts';
import { createRateLimiter } from './server/security.ts';
import { getChipConfig, createChipPurchase, verifyChipPurchaseStatus, verifyChipWebhookSignature } from './server/chip.ts';
import { validateCartItems, generateOrderNumber, processChipPaymentEvent } from './server/commerce.ts';

const MEDIA_BASE_DIR = path.resolve('.local/r2-uploads');

async function startServer() {
  const db = await LocalD1Database.open({
    seedDevData: process.env.NODE_ENV !== 'production',
  });

  const app = express();
  app.set('trust proxy', 1);

  // Capture rawBody for CHIP HMAC webhook signature verification
  app.use(
    express.json({
      limit: '2mb',
      verify: (req: Request, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      },
    })
  );

  // Baseline security headers (avoid X-Frame-Options for preview iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const publicWriteLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, max: 30, keyPrefix: 'public-write' });
  const trackLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, max: 30, keyPrefix: 'order-track' });

  // Controlled media delivery endpoint (simulating R2 public delivery with path confinement)
  app.get('/api/media/:key', (req, res) => {
    const rawKey = path.basename(String(req.params.key || ''));
    if (!/^[a-zA-Z0-9._-]+$/.test(rawKey)) {
      res.status(400).json({ error: 'Invalid media key.' });
      return;
    }
    const resolved = path.resolve(MEDIA_BASE_DIR, rawKey);
    if (!resolved.startsWith(MEDIA_BASE_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.sendFile(resolved);
  });

  // Public Store Settings
  app.get('/api/settings/public', (_req, res) => {
    const rows = db.all<{ setting_key: string; setting_value: string }>('SELECT setting_key, setting_value FROM store_settings');
    const settings: Record<string, string> = {};
    for (const r of rows) {
      settings[r.setting_key] = r.setting_value;
    }
    const shippingZones = db.all(
      'SELECT id, name, states, shipping_fee, free_shipping_threshold, delivery_note FROM shipping_zones WHERE is_active = 1 ORDER BY id ASC'
    );
    const chip = getChipConfig();
    res.json({
      settings,
      shippingZones,
      payment: {
        provider: 'CHIP Collect',
        currency: 'MYR',
        testMode: chip.testMode,
        configured: chip.configured,
      },
    });
  });

  // Public Categories
  app.get('/api/categories', (_req, res) => {
    const categories = db.all(
      `SELECT c.id, c.name, c.slug, c.description, c.image_key, c.sort_order,
        (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'active') AS product_count
       FROM categories c
       WHERE c.is_active = 1
       ORDER BY c.sort_order ASC, c.id ASC`
    );
    res.json({ categories });
  });

  // Featured & Curated Products
  app.get('/api/featured-products', (_req, res) => {
    const mapProduct = (p: Record<string, unknown>) => {
      const variants = db.all(
        'SELECT id, sku, size, colour, price_override, stock_quantity, reserved_quantity, is_active FROM product_variants WHERE product_id = ? AND is_active = 1',
        [Number(p.id)]
      );
      return { ...p, variants };
    };
    const rows = db.all<Record<string, unknown>>(
      `SELECT p.id, p.category_id, c.name AS category_name, c.slug AS category_slug,
              p.name, p.slug, p.sku, p.short_description, p.base_price, p.sale_price,
              p.is_featured, p.is_best_seller, p.is_limited_edition,
              (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
              (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.status = 'active'
       ORDER BY p.is_featured DESC, p.created_at DESC
       LIMIT 12`
    );
    const enriched = rows.map(mapProduct);
    res.json({
      featured: enriched.filter((p) => Number((p as Record<string, unknown>).is_featured) === 1),
      bestSellers: enriched.filter((p) => Number((p as Record<string, unknown>).is_best_seller) === 1),
      limitedEdition: enriched.filter((p) => Number((p as Record<string, unknown>).is_limited_edition) === 1),
      newArrivals: enriched.slice(0, 6),
    });
  });

  // Public Product Catalog with filtering, search, sorting, pagination
  app.get('/api/products', (req, res) => {
    const search = String(req.query.search || '').trim();
    const category = String(req.query.category || '').trim();
    const availability = String(req.query.availability || '').trim();
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
    const sort = String(req.query.sort || 'featured');
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(48, Math.max(1, Number(req.query.limit || 12)));
    const offset = (page - 1) * limit;

    const clauses: string[] = ["p.status = 'active'"];
    const params: (string | number)[] = [];

    if (search) {
      clauses.push('(p.name LIKE ? OR p.short_description LIKE ? OR p.sku LIKE ?)');
      const pat = `%${search}%`;
      params.push(pat, pat, pat);
    }
    if (category) {
      clauses.push('c.slug = ?');
      params.push(category);
    }
    if (minPrice !== null && Number.isFinite(minPrice)) {
      clauses.push('COALESCE(p.sale_price, p.base_price) >= ?');
      params.push(Math.round(minPrice * 100));
    }
    if (maxPrice !== null && Number.isFinite(maxPrice)) {
      clauses.push('COALESCE(p.sale_price, p.base_price) <= ?');
      params.push(Math.round(maxPrice * 100));
    }
    if (availability === 'in_stock') {
      clauses.push(
        '(SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) > 0'
      );
    }

    let orderBy = 'p.is_featured DESC, p.created_at DESC';
    if (sort === 'latest') orderBy = 'p.created_at DESC, p.id DESC';
    else if (sort === 'price_asc') orderBy = 'COALESCE(p.sale_price, p.base_price) ASC';
    else if (sort === 'price_desc') orderBy = 'COALESCE(p.sale_price, p.base_price) DESC';
    else if (sort === 'best_selling') orderBy = 'p.is_best_seller DESC, p.created_at DESC';

    const whereSql = clauses.join(' AND ');
    const totalRow = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${whereSql}`,
      params
    );

    const rows = db.all(
      `SELECT p.id, p.category_id, c.name AS category_name, c.slug AS category_slug,
              p.name, p.slug, p.sku, p.short_description, p.base_price, p.sale_price,
              p.is_featured, p.is_best_seller, p.is_limited_edition,
              (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
              (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE ${whereSql}
       ORDER BY ${orderBy}
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    res.json({
      products: rows,
      pagination: {
        page,
        limit,
        total: Number(totalRow?.count ?? 0),
        totalPages: Math.max(1, Math.ceil(Number(totalRow?.count ?? 0) / limit)),
      },
    });
  });

  // Public Product Detail
  app.get('/api/products/:slug', (req, res) => {
    const slug = String(req.params.slug || '');
    const product = db.get<Record<string, unknown>>(
      `SELECT p.*, c.name AS category_name, c.slug AS category_slug
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.slug = ? AND p.status = 'active'`,
      [slug]
    );
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const productId = Number(product.id);
    const images = db.all(
      'SELECT id, r2_object_key, alt_text, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC',
      [productId]
    );
    const variants = db.all(
      `SELECT id, sku, size, colour, price_override,
              stock_quantity, reserved_quantity,
              MAX(0, stock_quantity - reserved_quantity) AS available_stock,
              is_active
       FROM product_variants
       WHERE product_id = ? AND is_active = 1
       ORDER BY id ASC`,
      [productId]
    );
    const related = db.all(
      `SELECT p.id, p.name, p.slug, p.base_price, p.sale_price, c.name AS category_name,
              (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
              (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.status = 'active' AND p.id != ?
       ORDER BY CASE WHEN p.category_id = ? THEN 0 ELSE 1 END, p.is_featured DESC
       LIMIT 3`,
      [productId, product.category_id as number | null]
    );

    res.json({ product, images, variants, related });
  });

  // Cart Server Revalidation
  app.post('/api/cart/validate', (req, res) => {
    const schema = z.object({
      items: z
        .array(
          z.object({
            variantId: z.number().int().positive(),
            quantity: z.number().int().min(1).max(99),
          })
        )
        .max(50),
      state: z.string().max(100).optional(),
      discountCode: z.string().max(50).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart payload.' });
      return;
    }
    const result = validateCartItems(db, parsed.data.items, parsed.data.state, parsed.data.discountCode);
    res.json(result);
  });

  // Checkout + Order Creation + CHIP Collect Purchase Creation
  app.post('/api/checkout', publicWriteLimiter, async (req: Request, res: Response) => {
    const schema = z.object({
      customerName: z.string().trim().min(2).max(160),
      customerEmail: z.string().trim().email().max(180),
      customerPhone: z.string().trim().min(7).max(40),
      addressLine1: z.string().trim().min(4).max(250),
      addressLine2: z.string().trim().max(250).optional().default(''),
      city: z.string().trim().min(2).max(120),
      state: z.string().trim().min(2).max(120),
      postcode: z.string().trim().min(4).max(20),
      country: z.string().trim().min(2).max(80).default('Malaysia'),
      customerNote: z.string().trim().max(600).optional().default(''),
      discountCode: z.string().trim().max(50).optional().default(''),
      items: z
        .array(
          z.object({
            variantId: z.number().int().positive(),
            quantity: z.number().int().min(1).max(99),
          })
        )
        .min(1)
        .max(50),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please complete all required checkout fields.' });
      return;
    }

    const input = parsed.data;
    const validation = validateCartItems(db, input.items, input.state, input.discountCode);

    if (validation.lines.length === 0 || validation.errors.length > 0) {
      res.status(400).json({
        error: validation.errors[0] || 'One or more cart items are unavailable.',
        details: validation.errors,
      });
      return;
    }
    if (input.discountCode && !validation.discount.valid) {
      res.status(400).json({ error: validation.discount.message });
      return;
    }

    const orderNumber = generateOrderNumber();
    const shippingJson = JSON.stringify({
      addressLine1: input.addressLine1,
      addressLine2: input.addressLine2,
      city: input.city,
      state: input.state,
      postcode: input.postcode,
      country: input.country,
    });

    let createdOrder: { id: number; orderNumber: string; totalAmount: number };
    try {
      createdOrder = db.transaction(() => {
        // Atomic stock reservation guard against overselling
        for (const line of validation.lines) {
          const v = db.get<{ stock_quantity: number; reserved_quantity: number }>(
            'SELECT stock_quantity, reserved_quantity FROM product_variants WHERE id = ? AND is_active = 1',
            [line.variantId]
          );
          if (!v || v.stock_quantity - v.reserved_quantity < line.quantity) {
            throw new Error(`OUT_OF_STOCK:${line.productName} (${line.variantLabel})`);
          }
        }

        // Upsert customer
        let customer = db.get<{ id: number }>('SELECT id FROM customers WHERE email = ?', [
          input.customerEmail.toLowerCase(),
        ]);
        if (!customer) {
          const cInsert = db.run(
            'INSERT INTO customers (full_name, email, phone) VALUES (?, ?, ?)',
            [input.customerName, input.customerEmail.toLowerCase(), input.customerPhone]
          );
          customer = { id: cInsert.lastInsertRowid };
        } else {
          db.run(
            "UPDATE customers SET full_name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?",
            [input.customerName, input.customerPhone, customer.id]
          );
        }

        db.run(
          `INSERT INTO addresses (customer_id, address_line_1, address_line_2, city, state, postcode, country)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [customer.id, input.addressLine1, input.addressLine2, input.city, input.state, input.postcode, input.country]
        );

        const oInsert = db.run(
          `INSERT INTO orders (order_number, customer_id, customer_name, customer_email, customer_phone,
                               shipping_address_json, subtotal, shipping_fee, discount_amount, discount_code,
                               total_amount, currency, order_status, payment_status, customer_note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MYR', 'pending_payment', 'pending', ?)`,
          [
            orderNumber,
            customer.id,
            input.customerName,
            input.customerEmail.toLowerCase(),
            input.customerPhone,
            shippingJson,
            validation.subtotal,
            validation.shippingFee,
            validation.discount.discountAmount,
            validation.discount.code,
            validation.totalAmount,
            input.customerNote,
          ]
        );
        const orderId = oInsert.lastInsertRowid;

        for (const line of validation.lines) {
          db.run(
            `INSERT INTO order_items (order_id, product_id, variant_id, product_name_snapshot, sku_snapshot, variant_snapshot, unit_price, quantity, line_total)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [orderId, line.productId, line.variantId, line.productName, line.sku, line.variantLabel, line.unitPrice, line.quantity, line.lineTotal]
          );
          db.run(
            `UPDATE product_variants SET reserved_quantity = reserved_quantity + ?, updated_at = datetime('now') WHERE id = ?`,
            [line.quantity, line.variantId]
          );
          db.run(
            `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason)
             VALUES (?, 'reservation', ?, 'order', ?, 'Stock reserved at checkout')`,
            [line.variantId, -line.quantity, orderNumber]
          );
        }

        if (validation.discount.code) {
          db.run('UPDATE discount_codes SET usage_count = usage_count + 1 WHERE UPPER(code) = ?', [
            validation.discount.code.toUpperCase(),
          ]);
        }

        db.run(
          `INSERT INTO order_status_history (order_id, previous_status, new_status, notes)
           VALUES (?, NULL, 'pending_payment', 'Order created awaiting CHIP payment verification.')`,
          [orderId]
        );

        return { id: orderId, orderNumber, totalAmount: validation.totalAmount };
      });
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.startsWith('OUT_OF_STOCK:')) {
        res.status(409).json({ error: `Insufficient stock for ${msg.slice('OUT_OF_STOCK:'.length)}.` });
        return;
      }
      res.status(500).json({ error: 'Unable to create order.' });
      return;
    }

    const chip = getChipConfig();
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const successUrl = `${baseUrl}/order/success?order=${encodeURIComponent(createdOrder.orderNumber)}`;
    const failureUrl = `${baseUrl}/order/success?order=${encodeURIComponent(createdOrder.orderNumber)}&failed=1`;
    const callbackUrl = `${baseUrl}/api/webhooks/chip`;

    let purchaseId = `pending_${crypto.randomUUID()}`;
    let checkoutUrl = '';
    let chipConfigured = false;
    let paymentMessage = 'Order created in pending payment state. Configure CHIP_API_KEY and CHIP_BRAND_ID to redirect to live CHIP hosted checkout.';

    if (chip.configured) {
      chipConfigured = true;
      try {
        const chipItems = validation.lines.map((l) => ({
          name: `${l.productName} (${l.variantLabel})`,
          quantity: l.quantity,
          unitPriceSen: l.unitPrice,
        }));
        if (validation.shippingFee > 0) {
          chipItems.push({ name: 'Shipping', quantity: 1, unitPriceSen: validation.shippingFee });
        }
        if (validation.discount.discountAmount > 0) {
          chipItems.push({ name: `Discount (${validation.discount.code})`, quantity: 1, unitPriceSen: -validation.discount.discountAmount });
        }

        const purchase = await createChipPurchase({
          orderNumber: createdOrder.orderNumber,
          customerEmail: input.customerEmail,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          amountSen: createdOrder.totalAmount,
          currency: 'MYR',
          items: chipItems,
          successRedirectUrl: successUrl,
          failureRedirectUrl: failureUrl,
          callbackUrl,
        });
        purchaseId = purchase.id;
        checkoutUrl = purchase.checkoutUrl;
        paymentMessage = 'Redirecting to CHIP Collect hosted checkout.';
      } catch (err) {
        paymentMessage = (err as Error).message;
      }
    }

    db.run(
      `INSERT INTO payments (order_id, provider, provider_purchase_id, payment_reference, amount, currency, payment_status, checkout_url)
       VALUES (?, 'chip', ?, ?, ?, 'MYR', 'pending', ?)`,
      [createdOrder.id, purchaseId, createdOrder.orderNumber, createdOrder.totalAmount, checkoutUrl]
    );

    res.status(201).json({
      orderNumber: createdOrder.orderNumber,
      totalAmount: createdOrder.totalAmount,
      currency: 'MYR',
      paymentStatus: 'pending',
      orderStatus: 'pending_payment',
      chipConfigured,
      testMode: chip.testMode,
      checkoutUrl,
      successUrl,
      message: paymentMessage,
    });
  });

  // Check order / payment status (server-side verification)
  app.get('/api/payments/chip/status/:orderNumber', async (req, res) => {
    const orderNumber = String(req.params.orderNumber || '').trim();
    const order = db.get<{
      id: number;
      order_number: string;
      customer_name: string;
      customer_email: string;
      shipping_address_json: string;
      subtotal: number;
      shipping_fee: number;
      discount_amount: number;
      total_amount: number;
      currency: string;
      order_status: string;
      payment_status: string;
      created_at: string;
    }>(
      `SELECT id, order_number, customer_name, customer_email, shipping_address_json,
              subtotal, shipping_fee, discount_amount, total_amount, currency,
              order_status, payment_status, created_at
       FROM orders WHERE order_number = ?`,
      [orderNumber]
    );
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const payment = db.get<{ provider_purchase_id: string; payment_status: string; checkout_url: string }>(
      'SELECT provider_purchase_id, payment_status, checkout_url FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1',
      [order.id]
    );

    const chip = getChipConfig();
    if (
      chip.configured &&
      payment?.provider_purchase_id &&
      !payment.provider_purchase_id.startsWith('pending_') &&
      order.payment_status === 'pending'
    ) {
      try {
        const verified = await verifyChipPurchaseStatus(payment.provider_purchase_id);
        if (verified.status === 'paid' && verified.amountSen === order.total_amount && verified.currency === order.currency) {
          processChipPaymentEvent(db, {
            eventId: `poll_${verified.id}_paid`,
            purchaseId: verified.id,
            eventType: 'purchase.status_poll',
            status: 'paid',
            amountSen: verified.amountSen,
            currency: verified.currency,
            rawBody: JSON.stringify(verified),
          });
        }
      } catch {
        // Keep current authoritative DB state if upstream poll fails transiently
      }
    }

    const freshOrder = db.get<{
      order_number: string;
      customer_name: string;
      customer_email: string;
      shipping_address_json: string;
      subtotal: number;
      shipping_fee: number;
      discount_amount: number;
      total_amount: number;
      currency: string;
      order_status: string;
      payment_status: string;
      created_at: string;
    }>(
      `SELECT order_number, customer_name, customer_email, shipping_address_json,
              subtotal, shipping_fee, discount_amount, total_amount, currency,
              order_status, payment_status, created_at
       FROM orders WHERE id = ?`,
      [order.id]
    );

    const items = db.all(
      'SELECT product_name_snapshot, sku_snapshot, variant_snapshot, unit_price, quantity, line_total FROM order_items WHERE order_id = ?',
      [order.id]
    );

    res.json({
      order: freshOrder,
      items,
      chipConfigured: chip.configured,
      testMode: chip.testMode,
    });
  });

  // CHIP Collect Webhook (HMAC verified, idempotent)
  app.post('/api/webhooks/chip', (req: Request, res: Response) => {
    const chip = getChipConfig();
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const signature = (req.headers['x-signature'] as string | undefined) || (req.headers['x-chip-signature'] as string | undefined);

    if (!chip.webhookSecret || !verifyChipWebhookSignature(rawBody, signature, chip.webhookSecret)) {
      res.status(401).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const body = req.body as {
      id?: string;
      event_type?: string;
      status?: string;
      purchase?: { total?: number; currency?: string };
      amount?: number;
      currency?: string;
      event_id?: string;
    };

    const purchaseId = String(body.id || '').trim();
    if (!purchaseId) {
      res.status(400).json({ error: 'Missing purchase ID.' });
      return;
    }

    const eventType = String(body.event_type || `purchase.${body.status || 'update'}`);
    const eventId = String(body.event_id || `${purchaseId}:${eventType}:${body.status || ''}`);
    const amountSen = Number(body.purchase?.total ?? body.amount ?? 0);
    const currency = String(body.purchase?.currency ?? body.currency ?? 'MYR');

    const result = processChipPaymentEvent(db, {
      eventId,
      purchaseId,
      eventType,
      status: String(body.status || eventType),
      amountSen,
      currency,
      rawBody,
    });

    if (!result.handled && !result.duplicate) {
      res.status(422).json({ error: result.reason });
      return;
    }
    res.json({ ok: true, duplicate: result.duplicate, orderNumber: result.orderNumber, paymentStatus: result.paymentStatus });
  });

  // Public Order Tracking (Order Number + Email required; no internal notes exposed)
  app.get('/api/orders/track', trackLimiter, (req, res) => {
    const orderNumber = String(req.query.orderNumber || '').trim();
    const email = String(req.query.email || '').trim().toLowerCase();
    if (!orderNumber || !email) {
      res.status(400).json({ error: 'Order number and email address are required.' });
      return;
    }

    const order = db.get<{
      id: number;
      order_number: string;
      customer_name: string;
      shipping_address_json: string;
      subtotal: number;
      shipping_fee: number;
      discount_amount: number;
      total_amount: number;
      currency: string;
      order_status: string;
      payment_status: string;
      tracking_number: string;
      courier_name: string;
      created_at: string;
      updated_at: string;
    }>(
      `SELECT id, order_number, customer_name, shipping_address_json, subtotal, shipping_fee,
              discount_amount, total_amount, currency, order_status, payment_status,
              tracking_number, courier_name, created_at, updated_at
       FROM orders
       WHERE UPPER(order_number) = UPPER(?) AND LOWER(customer_email) = ?`,
      [orderNumber, email]
    );

    if (!order) {
      res.status(404).json({ error: 'No matching order found for that order number and email.' });
      return;
    }

    const items = db.all(
      'SELECT product_name_snapshot, variant_snapshot, quantity, unit_price, line_total FROM order_items WHERE order_id = ?',
      [order.id]
    );
    const history = db.all(
      'SELECT new_status, notes, created_at FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC',
      [order.id]
    );

    res.json({
      order: {
        order_number: order.order_number,
        customer_name: order.customer_name,
        shipping_address_json: order.shipping_address_json,
        subtotal: order.subtotal,
        shipping_fee: order.shipping_fee,
        discount_amount: order.discount_amount,
        total_amount: order.total_amount,
        currency: order.currency,
        order_status: order.order_status,
        payment_status: order.payment_status,
        tracking_number: order.tracking_number,
        courier_name: order.courier_name,
        created_at: order.created_at,
        updated_at: order.updated_at,
      },
      items,
      history,
    });
  });

  // Public Contact Form
  app.post('/api/contact', publicWriteLimiter, (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(180),
      subject: z.string().trim().min(2).max(160),
      message: z.string().trim().min(10).max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please complete all contact fields.' });
      return;
    }
    db.run(
      'INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)',
      [parsed.data.name, parsed.data.email.toLowerCase(), parsed.data.subject, parsed.data.message]
    );
    res.status(201).json({ ok: true, message: 'Your enquiry has been received.' });
  });

  // Public Newsletter Subscription
  app.post('/api/newsletter', publicWriteLimiter, (req, res) => {
    const schema = z.object({ email: z.string().trim().email().max(180) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    db.run(
      `INSERT INTO newsletter_subscribers (email, is_active) VALUES (?, 1)
       ON CONFLICT(email) DO UPDATE SET is_active = 1`,
      [parsed.data.email.toLowerCase()]
    );
    res.status(201).json({ ok: true, message: 'Subscribed to release updates.' });
  });

  // Mount Admin Router
  app.use('/api/admin', createAdminRouter(db));

  // Dynamic XML Sitemap
  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const categories = db.all<{ slug: string }>('SELECT slug FROM categories WHERE is_active = 1');
    const products = db.all<{ slug: string; updated_at: string }>("SELECT slug, updated_at FROM products WHERE status = 'active'");
    const urls = [
      `${baseUrl}/`,
      `${baseUrl}/shop`,
      `${baseUrl}/about`,
      `${baseUrl}/contact`,
      `${baseUrl}/track-order`,
      ...categories.map((c) => `${baseUrl}/category/${c.slug}`),
      ...products.map((p) => `${baseUrl}/product/${p.slug}`),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u.replace(/&/g, '&amp;')}</loc></url>`).join('\n')}
</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
  });

  // Unknown API route 404
  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Vite dev middleware vs static production dist
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    // Prevent Vite 8's client script from opening a failing HMR WebSocket in middlewareMode
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`WARRATHMC Store server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
