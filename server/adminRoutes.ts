import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { z } from 'zod';
import { LocalD1Database, slugify } from './db.ts';
import {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  sha256Hex,
  safeCompareStrings,
  detectImageMime,
  createRateLimiter,
  csvEscape,
  canTransitionOrderStatus,
  hasRole,
  sanitizeUrl,
  type AdminRole,
} from './security.ts';
import { getChipConfig } from './chip.ts';
import { processChipPaymentEvent } from './commerce.ts';

export interface AuthedAdmin {
  id: number;
  name: string;
  email: string;
  role: AdminRole;
  is_active: number;
}

declare global {
  namespace Express {
    interface Request {
      admin?: AuthedAdmin;
      rawBody?: string;
    }
  }
}

const MEDIA_BASE_DIR = path.resolve('.local/r2-uploads');

function ensureMediaDir(): void {
  if (!fs.existsSync(MEDIA_BASE_DIR)) {
    fs.mkdirSync(MEDIA_BASE_DIR, { recursive: true });
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function logAudit(
  db: LocalD1Database,
  adminId: number | null,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details: Record<string, unknown> = {}
): void {
  db.run(
    `INSERT INTO audit_logs (administrator_id, action, entity_type, entity_id, details_json)
     VALUES (?, ?, ?, ?, ?)`,
    [adminId, action, entityType, entityId !== null ? String(entityId) : null, JSON.stringify(details)]
  );
}

export function createAdminRouter(db: LocalD1Database) {
  const router = express.Router();
  const authLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20, keyPrefix: 'admin-auth' });

  const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }

    const tokenHash = sha256Hex(token);
    const session = db.get<{
      id: number;
      name: string;
      email: string;
      role: AdminRole;
      is_active: number;
      expires_at: string;
    }>(
      `SELECT a.id, a.name, a.email, a.role, a.is_active, s.expires_at
       FROM admin_sessions s
       INNER JOIN administrators a ON a.id = s.administrator_id
       WHERE s.token_hash = ?`,
      [tokenHash]
    );

    if (!session || session.is_active !== 1 || new Date(session.expires_at).getTime() <= Date.now()) {
      res.status(401).json({ error: 'Invalid or expired session.' });
      return;
    }

    req.admin = {
      id: session.id,
      name: session.name,
      email: session.email,
      role: session.role,
      is_active: session.is_active,
    };
    next();
  };

  const requireRoles = (allowed: AdminRole[]) => (req: Request, res: Response, next: NextFunction): void => {
    if (!req.admin || !hasRole(req.admin.role, allowed)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };

  const issueSession = (adminId: number): { token: string; expiresAt: string } => {
    const token = generateSessionToken();
    const tokenHash = sha256Hex(token);
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    db.run(
      'INSERT INTO admin_sessions (administrator_id, token_hash, expires_at) VALUES (?, ?, ?)',
      [adminId, tokenHash, expiresAt]
    );
    db.run("UPDATE administrators SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?", [adminId]);
    return { token, expiresAt };
  };

  // Auth status (determines if first-run setup claim form should appear)
  router.get('/auth/status', (_req, res) => {
    const adminCount = db.get<{ count: number }>('SELECT COUNT(*) as count FROM administrators');
    const envOverrideConfigured = Boolean((process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim());
    const hasAdmins = Number(adminCount?.count ?? 0) > 0;
    res.json({
      setupRequired: !hasAdmins && !envOverrideConfigured,
      envOverrideConfigured,
      hasAdmins,
    });
  });

  // One-time atomic first-run Super Admin bootstrap
  router.post('/auth/bootstrap', authLimiter, (req, res) => {
    const envPasscode = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(180),
      password: z.string().min(10, 'Password must be at least 10 characters.').max(128),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid setup input.' });
      return;
    }

    try {
      const created = db.transaction(() => {
        const count = db.get<{ count: number }>('SELECT COUNT(*) as count FROM administrators');
        if (envPasscode || Number(count?.count ?? 0) > 0) {
          return null;
        }
        const hash = hashPassword(parsed.data.password);
        const result = db.run(
          `INSERT INTO administrators (name, email, password_hash, role, is_active)
           VALUES (?, ?, ?, 'super_admin', 1)`,
          [parsed.data.name, parsed.data.email.toLowerCase(), hash]
        );
        const adminId = result.lastInsertRowid;
        logAudit(db, adminId, 'admin.bootstrap', 'administrator', adminId, {
          email: parsed.data.email.toLowerCase(),
        });
        return {
          id: adminId,
          name: parsed.data.name,
          email: parsed.data.email.toLowerCase(),
          role: 'super_admin' as AdminRole,
        };
      });

      if (!created) {
        res.status(409).json({ error: 'Initial administrator account has already been configured.' });
        return;
      }

      const session = issueSession(created.id);
      res.status(201).json({ token: session.token, expiresAt: session.expiresAt, admin: created });
    } catch {
      res.status(500).json({ error: 'Unable to complete initial setup.' });
    }
  });

  // Admin Login
  router.post('/auth/login', authLimiter, (req, res) => {
    const schema = z.object({
      email: z.string().trim().email(),
      password: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid credentials.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const envPasscode = (process.env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();

    // If ADMIN_BOOTSTRAP_PASSCODE is configured, allow override login strictly matching env passcode
    if (envPasscode && safeCompareStrings(parsed.data.password, envPasscode)) {
      let existing = db.get<AuthedAdmin>('SELECT id, name, email, role, is_active FROM administrators WHERE email = ?', [email]);
      if (!existing) {
        const resInsert = db.run(
          `INSERT INTO administrators (name, email, password_hash, role, is_active)
           VALUES ('Super Admin', ?, ?, 'super_admin', 1)`,
          [email, hashPassword(envPasscode)]
        );
        existing = {
          id: resInsert.lastInsertRowid,
          name: 'Super Admin',
          email,
          role: 'super_admin',
          is_active: 1,
        };
      }
      if (existing.is_active !== 1) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }
      const session = issueSession(existing.id);
      logAudit(db, existing.id, 'admin.login', 'administrator', existing.id, { method: 'env_override' });
      res.json({ token: session.token, expiresAt: session.expiresAt, admin: existing });
      return;
    }

    const row = db.get<{
      id: number;
      name: string;
      email: string;
      password_hash: string;
      role: AdminRole;
      is_active: number;
    }>('SELECT id, name, email, password_hash, role, is_active FROM administrators WHERE email = ?', [email]);

    if (!row || row.is_active !== 1 || !verifyPassword(parsed.data.password, row.password_hash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const session = issueSession(row.id);
    logAudit(db, row.id, 'admin.login', 'administrator', row.id);
    res.json({
      token: session.token,
      expiresAt: session.expiresAt,
      admin: { id: row.id, name: row.name, email: row.email, role: row.role },
    });
  });

  router.post('/auth/logout', requireAuth, (req, res) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) {
      db.run('DELETE FROM admin_sessions WHERE token_hash = ?', [sha256Hex(token)]);
    }
    res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    res.json({ admin: req.admin });
  });

  // Change own password
  router.post('/auth/change-password', requireAuth, (req, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(10).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
      return;
    }
    const row = db.get<{ password_hash: string }>('SELECT password_hash FROM administrators WHERE id = ?', [req.admin!.id]);
    if (!row || !verifyPassword(parsed.data.currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.run("UPDATE administrators SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", [
      hashPassword(parsed.data.newPassword),
      req.admin!.id,
    ]);
    logAudit(db, req.admin!.id, 'admin.password_changed', 'administrator', req.admin!.id);
    res.json({ ok: true });
  });

  // Dashboard Overview (verified revenue only!)
  router.get('/dashboard', requireAuth, (req, res) => {
    const daysParam = Number(req.query.days ?? 30);
    const days = Number.isFinite(daysParam) && daysParam > 0 && daysParam <= 365 ? Math.floor(daysParam) : 30;
    const cutoffSql = `-${days} days`;

    const summary = db.get<{
      verified_revenue: number;
      total_orders: number;
      pending_payments: number;
      paid_orders: number;
      processing_orders: number;
      shipped_orders: number;
      completed_orders: number;
    }>(
      `SELECT
        COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS verified_revenue,
        COUNT(*) AS total_orders,
        SUM(CASE WHEN payment_status = 'pending' THEN 1 ELSE 0 END) AS pending_payments,
        SUM(CASE WHEN order_status = 'paid' THEN 1 ELSE 0 END) AS paid_orders,
        SUM(CASE WHEN order_status IN ('processing', 'packed') THEN 1 ELSE 0 END) AS processing_orders,
        SUM(CASE WHEN order_status = 'shipped' THEN 1 ELSE 0 END) AS shipped_orders,
        SUM(CASE WHEN order_status = 'completed' THEN 1 ELSE 0 END) AS completed_orders
       FROM orders
       WHERE created_at >= datetime('now', ?)`,
      [cutoffSql]
    );

    const lowStock = db.all<{
      id: number;
      sku: string;
      size: string;
      colour: string;
      stock_quantity: number;
      reserved_quantity: number;
      product_name: string;
      product_id: number;
    }>(
      `SELECT v.id, v.sku, v.size, v.colour, v.stock_quantity, v.reserved_quantity,
              p.name AS product_name, p.id AS product_id
       FROM product_variants v
       INNER JOIN products p ON p.id = v.product_id
       WHERE v.is_active = 1 AND (v.stock_quantity - v.reserved_quantity) <= 5
       ORDER BY (v.stock_quantity - v.reserved_quantity) ASC
       LIMIT 10`
    );

    const recentOrders = db.all(
      `SELECT id, order_number, customer_name, customer_email, total_amount, currency, order_status, payment_status, created_at
       FROM orders
       ORDER BY created_at DESC
       LIMIT 8`
    );

    const salesByDay = db.all<{ day: string; revenue: number; orders: number }>(
      `SELECT substr(created_at, 1, 10) AS day,
              COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS revenue,
              COUNT(*) AS orders
       FROM orders
       WHERE created_at >= datetime('now', ?)
       GROUP BY substr(created_at, 1, 10)
       ORDER BY day ASC`,
      [cutoffSql]
    );

    const chip = getChipConfig();
    res.json({
      summary: {
        verifiedRevenue: Number(summary?.verified_revenue ?? 0),
        totalOrders: Number(summary?.total_orders ?? 0),
        pendingPayments: Number(summary?.pending_payments ?? 0),
        paidOrders: Number(summary?.paid_orders ?? 0),
        processingOrders: Number(summary?.processing_orders ?? 0),
        shippedOrders: Number(summary?.shipped_orders ?? 0),
        completedOrders: Number(summary?.completed_orders ?? 0),
      },
      lowStock,
      recentOrders,
      salesByDay,
      chipStatus: {
        configured: chip.configured,
        testMode: chip.testMode,
        apiBaseUrl: chip.apiBaseUrl,
        webhookSecretConfigured: Boolean(chip.webhookSecret),
      },
    });
  });

  // Orders Management
  router.get('/orders', requireAuth, requireRoles(['order_manager']), (req, res) => {
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const paymentStatus = String(req.query.paymentStatus || '').trim();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();

    const clauses: string[] = ['1=1'];
    const params: (string | number)[] = [];

    if (search) {
      clauses.push('(order_number LIKE ? OR customer_name LIKE ? OR customer_email LIKE ?)');
      const pattern = `%${search}%`;
      params.push(pattern, pattern, pattern);
    }
    if (status) {
      clauses.push('order_status = ?');
      params.push(status);
    }
    if (paymentStatus) {
      clauses.push('payment_status = ?');
      params.push(paymentStatus);
    }
    if (dateFrom) {
      clauses.push('substr(created_at, 1, 10) >= ?');
      params.push(dateFrom);
    }
    if (dateTo) {
      clauses.push('substr(created_at, 1, 10) <= ?');
      params.push(dateTo);
    }

    const orders = db.all(
      `SELECT * FROM orders WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`,
      params
    );
    res.json({ orders });
  });

  router.get('/orders/export.csv', requireAuth, requireRoles(['order_manager']), (_req, res) => {
    const rows = db.all<Record<string, unknown>>(
      'SELECT order_number, customer_name, customer_email, customer_phone, subtotal, shipping_fee, discount_amount, total_amount, currency, order_status, payment_status, tracking_number, courier_name, created_at FROM orders ORDER BY created_at DESC'
    );
    const headers = [
      'Order Number',
      'Customer',
      'Email',
      'Phone',
      'Subtotal (MYR)',
      'Shipping (MYR)',
      'Discount (MYR)',
      'Total (MYR)',
      'Currency',
      'Order Status',
      'Payment Status',
      'Tracking Number',
      'Courier',
      'Created At',
    ];
    const lines = [
      headers.map(csvEscape).join(','),
      ...rows.map((r) =>
        [
          r.order_number,
          r.customer_name,
          r.customer_email,
          r.customer_phone,
          (Number(r.subtotal) / 100).toFixed(2),
          (Number(r.shipping_fee) / 100).toFixed(2),
          (Number(r.discount_amount) / 100).toFixed(2),
          (Number(r.total_amount) / 100).toFixed(2),
          r.currency,
          r.order_status,
          r.payment_status,
          r.tracking_number,
          r.courier_name,
          r.created_at,
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="warrathmc-orders.csv"');
    res.send(lines.join('\n'));
  });

  router.get('/orders/:id', requireAuth, requireRoles(['order_manager']), (req, res) => {
    const orderId = Number(req.params.id);
    const order = db.get('SELECT * FROM orders WHERE id = ?', [orderId]);
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }
    const items = db.all('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
    const payments = db.all('SELECT id, provider, provider_purchase_id, payment_reference, amount, currency, payment_status, paid_at, created_at FROM payments WHERE order_id = ?', [orderId]);
    const history = db.all(
      `SELECT h.*, a.name AS admin_name
       FROM order_status_history h
       LEFT JOIN administrators a ON a.id = h.administrator_id
       WHERE h.order_id = ?
       ORDER BY h.created_at ASC`,
      [orderId]
    );
    res.json({ order, items, payments, history });
  });

  router.patch('/orders/:id/status', requireAuth, requireRoles(['order_manager']), (req, res) => {
    const orderId = Number(req.params.id);
    const schema = z.object({
      orderStatus: z.enum(['pending_payment', 'paid', 'processing', 'packed', 'shipped', 'completed', 'cancelled', 'refunded']),
      trackingNumber: z.string().max(120).optional(),
      courierName: z.string().max(120).optional(),
      internalNote: z.string().max(1000).optional(),
      historyNote: z.string().max(500).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid status update.' });
      return;
    }

    const order = db.get<{
      id: number;
      order_number: string;
      order_status: string;
      payment_status: string;
      tracking_number: string;
      courier_name: string;
      internal_note: string;
    }>('SELECT * FROM orders WHERE id = ?', [orderId]);

    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    // NEVER automatically mark an order as paid via fulfillment update!
    if (parsed.data.orderStatus === 'paid' && order.payment_status !== 'paid') {
      res.status(400).json({
        error: 'Cannot manually transition an unpaid order to Paid. Payment status is updated exclusively after server-side CHIP verification.',
      });
      return;
    }

    if (!canTransitionOrderStatus(order.order_status, parsed.data.orderStatus)) {
      res.status(400).json({
        error: `Invalid status transition from "${order.order_status}" to "${parsed.data.orderStatus}".`,
      });
      return;
    }

    db.transaction(() => {
      db.run(
        `UPDATE orders
         SET order_status = ?, tracking_number = ?, courier_name = ?, internal_note = ?, updated_at = datetime('now')
         WHERE id = ?`,
        [
          parsed.data.orderStatus,
          parsed.data.trackingNumber ?? order.tracking_number,
          parsed.data.courierName ?? order.courier_name,
          parsed.data.internalNote ?? order.internal_note,
          orderId,
        ]
      );

      if (parsed.data.orderStatus !== order.order_status || parsed.data.historyNote) {
        db.run(
          `INSERT INTO order_status_history (order_id, previous_status, new_status, administrator_id, notes)
           VALUES (?, ?, ?, ?, ?)`,
          [orderId, order.order_status, parsed.data.orderStatus, req.admin!.id, parsed.data.historyNote || '']
        );
      }

      // Release reserved stock if cancelling an unpaid order
      if (parsed.data.orderStatus === 'cancelled' && order.payment_status === 'pending') {
        const items = db.all<{ variant_id: number | null; quantity: number }>(
          'SELECT variant_id, quantity FROM order_items WHERE order_id = ?',
          [orderId]
        );
        for (const item of items) {
          if (!item.variant_id) continue;
          db.run(
            `UPDATE product_variants SET reserved_quantity = MAX(0, reserved_quantity - ?), updated_at = datetime('now') WHERE id = ?`,
            [item.quantity, item.variant_id]
          );
          db.run(
            `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason, administrator_id)
             VALUES (?, 'release', ?, 'order', ?, 'Order cancelled by administrator', ?)`,
            [item.variant_id, item.quantity, order.order_number, req.admin!.id]
          );
        }
      }

      logAudit(db, req.admin!.id, 'order.status_updated', 'order', orderId, {
        from: order.order_status,
        to: parsed.data.orderStatus,
      });
    });

    const updated = db.get('SELECT * FROM orders WHERE id = ?', [orderId]);
    res.json({ order: updated });
  });

  // Sandbox-only manual payment simulation via internal webhook pipeline (NEVER available when CHIP_TEST_MODE=false)
  router.post('/orders/:id/simulate-chip-webhook', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const chip = getChipConfig();
    if (!chip.testMode) {
      res.status(403).json({ error: 'Test webhook simulation is disabled in production mode.' });
      return;
    }
    const orderId = Number(req.params.id);
    const status = String(req.body?.status || 'paid');
    if (!['paid', 'failed', 'refunded'].includes(status)) {
      res.status(400).json({ error: 'Status must be paid, failed, or refunded.' });
      return;
    }
    const payment = db.get<{ provider_purchase_id: string; amount: number; currency: string }>(
      'SELECT provider_purchase_id, amount, currency FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1',
      [orderId]
    );
    if (!payment || !payment.provider_purchase_id) {
      res.status(404).json({ error: 'No payment record found for this order.' });
      return;
    }

    const eventId = `sandbox_evt_${payment.provider_purchase_id}_${status}`;
    const result = processChipPaymentEvent(db, {
      eventId,
      purchaseId: payment.provider_purchase_id,
      eventType: `purchase.${status}`,
      status,
      amountSen: payment.amount,
      currency: payment.currency,
      rawBody: JSON.stringify({ eventId, purchaseId: payment.provider_purchase_id, status }),
    });
    logAudit(db, req.admin!.id, 'payment.sandbox_webhook', 'order', orderId, { status, result });
    res.json({ result });
  });

  // Media Upload (R2-compatible local storage with magic-byte verification)
  router.post('/media/upload', requireAuth, requireRoles(['product_manager']), upload.single('file'), (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No image file provided.' });
      return;
    }
    const detected = detectImageMime(file.buffer);
    if (!detected) {
      res.status(400).json({ error: 'Unsupported or invalid image file. Only JPEG, PNG, and WebP are permitted.' });
      return;
    }
    ensureMediaDir();
    const key = `wmc-${crypto.randomUUID()}.${detected.ext}`;
    const targetPath = path.resolve(MEDIA_BASE_DIR, key);
    if (!targetPath.startsWith(MEDIA_BASE_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload path.' });
      return;
    }
    fs.writeFileSync(targetPath, file.buffer);
    logAudit(db, req.admin!.id, 'media.uploaded', 'media', key, { mime: detected.mime, size: file.size });
    res.status(201).json({
      objectKey: `/api/media/${key}`,
      mime: detected.mime,
      size: file.size,
    });
  });

  // Products CRUD
  router.get('/products', requireAuth, requireRoles(['product_manager']), (_req, res) => {
    const products = db.all(
      `SELECT p.*, c.name AS category_name,
        (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
        (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock,
        (SELECT COUNT(*) FROM product_variants WHERE product_id = p.id) AS variant_count
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       ORDER BY p.updated_at DESC, p.id DESC`
    );
    res.json({ products });
  });

  router.get('/products/:id', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const id = Number(req.params.id);
    const product = db.get('SELECT * FROM products WHERE id = ?', [id]);
    if (!product) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const images = db.all('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC', [id]);
    const variants = db.all('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC', [id]);
    res.json({ product, images, variants });
  });

  const productSchema = z.object({
    name: z.string().trim().min(2).max(180),
    slug: z.string().trim().max(180).optional(),
    sku: z.string().trim().min(2).max(80),
    categoryId: z.number().int().positive().nullable().optional(),
    shortDescription: z.string().max(400).default(''),
    description: z.string().max(5000).default(''),
    basePrice: z.number().int().min(0),
    salePrice: z.number().int().min(0).nullable().optional(),
    status: z.enum(['draft', 'active', 'archived']).default('draft'),
    isFeatured: z.boolean().default(false),
    isBestSeller: z.boolean().default(false),
    isLimitedEdition: z.boolean().default(false),
    images: z
      .array(
        z.object({
          objectKey: z.string().min(1).max(500),
          altText: z.string().max(250).default(''),
        })
      )
      .optional(),
    variants: z
      .array(
        z.object({
          id: z.number().int().positive().optional(),
          sku: z.string().trim().min(2).max(80),
          size: z.string().trim().min(1).max(60),
          colour: z.string().trim().min(1).max(60),
          priceOverride: z.number().int().min(0).nullable().optional(),
          stockQuantity: z.number().int().min(0).default(0),
          isActive: z.boolean().default(true),
        })
      )
      .optional(),
  });

  router.post('/products', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product data.' });
      return;
    }
    const data = parsed.data;
    const slug = slugify(data.slug || data.name) || `product-${Date.now()}`;

    try {
      const productId = db.transaction(() => {
        const result = db.run(
          `INSERT INTO products (category_id, name, slug, sku, short_description, description, base_price, sale_price, status, is_featured, is_best_seller, is_limited_edition)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            data.categoryId ?? null,
            data.name,
            slug,
            data.sku,
            data.shortDescription,
            data.description,
            data.basePrice,
            data.salePrice ?? null,
            data.status,
            data.isFeatured ? 1 : 0,
            data.isBestSeller ? 1 : 0,
            data.isLimitedEdition ? 1 : 0,
          ]
        );
        const newId = result.lastInsertRowid;

        if (data.images?.length) {
          data.images.forEach((img, idx) => {
            const safeKey = sanitizeUrl(img.objectKey);
            if (safeKey) {
              db.run(
                'INSERT INTO product_images (product_id, r2_object_key, alt_text, sort_order) VALUES (?, ?, ?, ?)',
                [newId, safeKey, img.altText || data.name, idx]
              );
            }
          });
        }

        const variantsToCreate = data.variants?.length
          ? data.variants
          : [
              {
                sku: `${data.sku}-OS`,
                size: 'One Size',
                colour: 'Black',
                priceOverride: null,
                stockQuantity: 0,
                isActive: true,
              },
            ];

        for (const v of variantsToCreate) {
          db.run(
            `INSERT INTO product_variants (product_id, sku, size, colour, price_override, stock_quantity, reserved_quantity, is_active)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
            [newId, v.sku, v.size, v.colour, v.priceOverride ?? null, v.stockQuantity, v.isActive ? 1 : 0]
          );
        }

        logAudit(db, req.admin!.id, 'product.created', 'product', newId, { name: data.name, sku: data.sku });
        return newId;
      });

      res.status(201).json({ id: productId, slug });
    } catch (err) {
      res.status(409).json({ error: (err as Error).message.includes('UNIQUE') ? 'Product slug or SKU already exists.' : 'Failed to create product.' });
    }
  });

  router.patch('/products/:id', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const productId = Number(req.params.id);
    const parsed = productSchema.partial().safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid product update.' });
      return;
    }

    const existing = db.get<Record<string, unknown>>('SELECT * FROM products WHERE id = ?', [productId]);
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    const data = parsed.data;
    try {
      db.transaction(() => {
        db.run(
          `UPDATE products
           SET category_id = ?, name = ?, slug = ?, sku = ?, short_description = ?, description = ?,
               base_price = ?, sale_price = ?, status = ?, is_featured = ?, is_best_seller = ?, is_limited_edition = ?,
               updated_at = datetime('now')
           WHERE id = ?`,
          [
            data.categoryId !== undefined ? data.categoryId : (existing.category_id as number | null),
            data.name ?? (existing.name as string),
            data.slug ? slugify(data.slug) : (existing.slug as string),
            data.sku ?? (existing.sku as string),
            data.shortDescription ?? (existing.short_description as string),
            data.description ?? (existing.description as string),
            data.basePrice ?? (existing.base_price as number),
            data.salePrice !== undefined ? data.salePrice : (existing.sale_price as number | null),
            data.status ?? (existing.status as string),
            data.isFeatured !== undefined ? (data.isFeatured ? 1 : 0) : (existing.is_featured as number),
            data.isBestSeller !== undefined ? (data.isBestSeller ? 1 : 0) : (existing.is_best_seller as number),
            data.isLimitedEdition !== undefined ? (data.isLimitedEdition ? 1 : 0) : (existing.is_limited_edition as number),
            productId,
          ]
        );

        if (data.images) {
          db.run('DELETE FROM product_images WHERE product_id = ?', [productId]);
          data.images.forEach((img, idx) => {
            const safeKey = sanitizeUrl(img.objectKey);
            if (safeKey) {
              db.run(
                'INSERT INTO product_images (product_id, r2_object_key, alt_text, sort_order) VALUES (?, ?, ?, ?)',
                [productId, safeKey, img.altText || '', idx]
              );
            }
          });
        }

        if (data.variants) {
          for (const v of data.variants) {
            if (v.id) {
              db.run(
                `UPDATE product_variants
                 SET sku = ?, size = ?, colour = ?, price_override = ?, stock_quantity = ?, is_active = ?, updated_at = datetime('now')
                 WHERE id = ? AND product_id = ?`,
                [v.sku, v.size, v.colour, v.priceOverride ?? null, v.stockQuantity, v.isActive ? 1 : 0, v.id, productId]
              );
            } else {
              db.run(
                `INSERT INTO product_variants (product_id, sku, size, colour, price_override, stock_quantity, reserved_quantity, is_active)
                 VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
                [productId, v.sku, v.size, v.colour, v.priceOverride ?? null, v.stockQuantity, v.isActive ? 1 : 0]
              );
            }
          }
        }

        logAudit(db, req.admin!.id, 'product.updated', 'product', productId);
      });
      res.json({ ok: true });
    } catch (err) {
      res.status(409).json({ error: (err as Error).message.includes('UNIQUE') ? 'Slug or SKU already exists.' : 'Failed to update product.' });
    }
  });

  router.post('/products/:id/duplicate', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const productId = Number(req.params.id);
    const existing = db.get<Record<string, unknown>>('SELECT * FROM products WHERE id = ?', [productId]);
    if (!existing) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const newId = db.transaction(() => {
      const insert = db.run(
        `INSERT INTO products (category_id, name, slug, sku, short_description, description, base_price, sale_price, status, is_featured, is_best_seller, is_limited_edition)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, 0, ?)`,
        [
          existing.category_id as number | null,
          `${existing.name} (Copy)`,
          `${existing.slug}-copy-${suffix.toLowerCase()}`,
          `${existing.sku}-${suffix}`,
          existing.short_description as string,
          existing.description as string,
          existing.base_price as number,
          existing.sale_price as number | null,
          existing.is_limited_edition as number,
        ]
      );
      const id = insert.lastInsertRowid;
      const images = db.all<{ r2_object_key: string; alt_text: string; sort_order: number }>(
        'SELECT r2_object_key, alt_text, sort_order FROM product_images WHERE product_id = ?',
        [productId]
      );
      for (const img of images) {
        db.run(
          'INSERT INTO product_images (product_id, r2_object_key, alt_text, sort_order) VALUES (?, ?, ?, ?)',
          [id, img.r2_object_key, img.alt_text, img.sort_order]
        );
      }
      logAudit(db, req.admin!.id, 'product.duplicated', 'product', id, { sourceId: productId });
      return id;
    });
    res.status(201).json({ id: newId });
  });

  router.delete('/products/:id', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const productId = Number(req.params.id);
    db.run('DELETE FROM products WHERE id = ?', [productId]);
    logAudit(db, req.admin!.id, 'product.deleted', 'product', productId);
    res.json({ ok: true });
  });

  // Categories CRUD
  router.get('/categories', requireAuth, requireRoles(['product_manager']), (_req, res) => {
    const categories = db.all(
      `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
       FROM categories c
       ORDER BY c.sort_order ASC, c.id ASC`
    );
    res.json({ categories });
  });

  router.post('/categories', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      slug: z.string().trim().max(120).optional(),
      description: z.string().max(400).default(''),
      imageKey: z.string().max(500).default(''),
      sortOrder: z.number().int().default(0),
      isActive: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid category data.' });
      return;
    }
    const slug = slugify(parsed.data.slug || parsed.data.name);
    try {
      const insert = db.run(
        `INSERT INTO categories (name, slug, description, image_key, sort_order, is_active)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [parsed.data.name, slug, parsed.data.description, sanitizeUrl(parsed.data.imageKey), parsed.data.sortOrder, parsed.data.isActive ? 1 : 0]
      );
      logAudit(db, req.admin!.id, 'category.created', 'category', insert.lastInsertRowid, { name: parsed.data.name });
      res.status(201).json({ id: insert.lastInsertRowid, slug });
    } catch {
      res.status(409).json({ error: 'Category slug already exists.' });
    }
  });

  router.patch('/categories/:id', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get<Record<string, unknown>>('SELECT * FROM categories WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      slug: z.string().trim().max(120).optional(),
      description: z.string().max(400).optional(),
      imageKey: z.string().max(500).optional(),
      sortOrder: z.number().int().optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid category update.' });
      return;
    }
    db.run(
      `UPDATE categories
       SET name = ?, slug = ?, description = ?, image_key = ?, sort_order = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [
        parsed.data.name ?? (existing.name as string),
        parsed.data.slug ? slugify(parsed.data.slug) : (existing.slug as string),
        parsed.data.description ?? (existing.description as string),
        parsed.data.imageKey !== undefined ? sanitizeUrl(parsed.data.imageKey) : (existing.image_key as string),
        parsed.data.sortOrder ?? (existing.sort_order as number),
        parsed.data.isActive !== undefined ? (parsed.data.isActive ? 1 : 0) : (existing.is_active as number),
        id,
      ]
    );
    logAudit(db, req.admin!.id, 'category.updated', 'category', id);
    res.json({ ok: true });
  });

  router.delete('/categories/:id', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const id = Number(req.params.id);
    db.run('DELETE FROM categories WHERE id = ?', [id]);
    logAudit(db, req.admin!.id, 'category.deleted', 'category', id);
    res.json({ ok: true });
  });

  // Inventory
  router.get('/inventory', requireAuth, requireRoles(['product_manager']), (_req, res) => {
    const variants = db.all(
      `SELECT v.*, p.name AS product_name, p.slug AS product_slug, p.status AS product_status
       FROM product_variants v
       INNER JOIN products p ON p.id = v.product_id
       ORDER BY (v.stock_quantity - v.reserved_quantity) ASC, p.name ASC`
    );
    const movements = db.all(
      `SELECT m.*, v.sku, p.name AS product_name, a.name AS admin_name
       FROM inventory_movements m
       INNER JOIN product_variants v ON v.id = m.variant_id
       INNER JOIN products p ON p.id = v.product_id
       LEFT JOIN administrators a ON a.id = m.administrator_id
       ORDER BY m.created_at DESC
       LIMIT 60`
    );
    res.json({ variants, movements });
  });

  router.post('/inventory/adjust', requireAuth, requireRoles(['product_manager']), (req, res) => {
    const schema = z.object({
      variantId: z.number().int().positive(),
      quantityDelta: z.number().int().refine((n) => n !== 0, 'Adjustment cannot be zero.'),
      movementType: z.enum(['restock', 'adjustment', 'return']),
      reason: z.string().trim().min(2).max(250),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid stock adjustment.' });
      return;
    }

    try {
      const updated = db.transaction(() => {
        const variant = db.get<{ id: number; stock_quantity: number; reserved_quantity: number; sku: string }>(
          'SELECT id, stock_quantity, reserved_quantity, sku FROM product_variants WHERE id = ?',
          [parsed.data.variantId]
        );
        if (!variant) {
          throw new Error('NOT_FOUND');
        }
        const nextQty = variant.stock_quantity + parsed.data.quantityDelta;
        if (nextQty < variant.reserved_quantity) {
          throw new Error('BELOW_RESERVED');
        }
        db.run(
          "UPDATE product_variants SET stock_quantity = ?, updated_at = datetime('now') WHERE id = ?",
          [nextQty, variant.id]
        );
        db.run(
          `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason, administrator_id)
           VALUES (?, ?, ?, 'manual', ?, ?, ?)`,
          [variant.id, parsed.data.movementType, parsed.data.quantityDelta, variant.sku, parsed.data.reason, req.admin!.id]
        );
        logAudit(db, req.admin!.id, 'inventory.adjusted', 'variant', variant.id, {
          delta: parsed.data.quantityDelta,
          reason: parsed.data.reason,
        });
        return { variantId: variant.id, stockQuantity: nextQty };
      });
      res.json(updated);
    } catch (err) {
      const msg = (err as Error).message;
      if (msg === 'NOT_FOUND') {
        res.status(404).json({ error: 'Variant not found.' });
        return;
      }
      if (msg === 'BELOW_RESERVED') {
        res.status(400).json({ error: 'Stock cannot drop below currently reserved quantity.' });
        return;
      }
      res.status(500).json({ error: 'Failed to adjust inventory.' });
    }
  });

  // Customers
  router.get('/customers', requireAuth, requireRoles(['order_manager']), (req, res) => {
    const search = String(req.query.search || '').trim();
    const params: string[] = [];
    let where = '';
    if (search) {
      where = 'WHERE c.full_name LIKE ? OR c.email LIKE ?';
      params.push(`%${search}%`, `%${search}%`);
    }
    const customers = db.all(
      `SELECT c.*,
        COUNT(o.id) AS total_orders,
        COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total_amount ELSE 0 END), 0) AS total_spent
       FROM customers c
       LEFT JOIN orders o ON o.customer_id = c.id
       ${where}
       GROUP BY c.id
       ORDER BY c.updated_at DESC
       LIMIT 200`,
      params
    );
    res.json({ customers });
  });

  router.get('/customers/:id', requireAuth, requireRoles(['order_manager']), (req, res) => {
    const id = Number(req.params.id);
    const customer = db.get('SELECT * FROM customers WHERE id = ?', [id]);
    if (!customer) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    const orders = db.all('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC', [id]);
    res.json({ customer, orders });
  });

  // Discounts
  router.get('/discounts', requireAuth, requireRoles(['super_admin']), (_req, res) => {
    const discounts = db.all('SELECT * FROM discount_codes ORDER BY created_at DESC');
    res.json({ discounts });
  });

  router.post('/discounts', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const schema = z.object({
      code: z.string().trim().min(3).max(40),
      discountType: z.enum(['percentage', 'fixed', 'free_shipping']),
      discountValue: z.number().int().min(0),
      minimumOrderAmount: z.number().int().min(0).default(0),
      maximumDiscount: z.number().int().min(0).nullable().optional(),
      usageLimit: z.number().int().positive().nullable().optional(),
      expiresAt: z.string().nullable().optional(),
      isActive: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid discount code.' });
      return;
    }
    const code = parsed.data.code.toUpperCase();
    try {
      const result = db.run(
        `INSERT INTO discount_codes (code, discount_type, discount_value, minimum_order_amount, maximum_discount, usage_limit, expires_at, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          code,
          parsed.data.discountType,
          parsed.data.discountValue,
          parsed.data.minimumOrderAmount,
          parsed.data.maximumDiscount ?? null,
          parsed.data.usageLimit ?? null,
          parsed.data.expiresAt || null,
          parsed.data.isActive ? 1 : 0,
        ]
      );
      logAudit(db, req.admin!.id, 'discount.created', 'discount', result.lastInsertRowid, { code });
      res.status(201).json({ id: result.lastInsertRowid, code });
    } catch {
      res.status(409).json({ error: 'Discount code already exists.' });
    }
  });

  router.patch('/discounts/:id', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const id = Number(req.params.id);
    const isActive = req.body?.isActive ? 1 : 0;
    db.run('UPDATE discount_codes SET is_active = ? WHERE id = ?', [isActive, id]);
    logAudit(db, req.admin!.id, 'discount.toggled', 'discount', id, { isActive });
    res.json({ ok: true });
  });

  // Settings & Content
  router.get('/settings', requireAuth, (_req, res) => {
    const rows = db.all<{ setting_key: string; setting_value: string }>('SELECT setting_key, setting_value FROM store_settings');
    const settings: Record<string, string> = {};
    for (const r of rows) {
      settings[r.setting_key] = r.setting_value;
    }
    const shippingZones = db.all('SELECT * FROM shipping_zones ORDER BY id ASC');
    const chip = getChipConfig();
    const transactions = db.all(
      `SELECT p.id, p.provider, p.provider_purchase_id, p.payment_reference, p.amount, p.currency, p.payment_status, p.paid_at, p.created_at, o.order_number
       FROM payments p
       INNER JOIN orders o ON o.id = p.order_id
       ORDER BY p.created_at DESC
       LIMIT 50`
    );
    const messages = db.all('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 50');
    const subscribers = db.all('SELECT * FROM newsletter_subscribers ORDER BY created_at DESC LIMIT 100');
    res.json({
      settings,
      shippingZones,
      chipStatus: {
        configured: chip.configured,
        testMode: chip.testMode,
        apiBaseUrl: chip.apiBaseUrl,
        webhookSecretConfigured: Boolean(chip.webhookSecret),
      },
      transactions,
      messages,
      subscribers,
    });
  });

  router.patch('/settings', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const schema = z.record(z.string(), z.string().max(5000));
    const parsed = schema.safeParse(req.body?.settings ?? req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings payload.' });
      return;
    }
    const allowedKeys = new Set([
      'store_name',
      'store_full_name',
      'store_currency',
      'announcement_bar',
      'hero_headline',
      'hero_subheadline',
      'hero_primary_cta',
      'hero_secondary_cta',
      'hero_image_url',
      'about_title',
      'about_body',
      'contact_email',
      'contact_phone',
      'contact_address',
      'instagram_url',
      'facebook_url',
      'footer_note',
      'payment_instructions',
      'maintenance_mode',
      'seo_default_title',
      'seo_default_description',
    ]);

    db.transaction(() => {
      for (const [key, value] of Object.entries(parsed.data)) {
        if (!allowedKeys.has(key)) continue;
        const cleanValue =
          key.endsWith('_url') ? sanitizeUrl(value) : value;
        db.run(
          `INSERT INTO store_settings (setting_key, setting_value, updated_at)
           VALUES (?, ?, datetime('now'))
           ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`,
          [key, cleanValue]
        );
      }
      logAudit(db, req.admin!.id, 'settings.updated', 'settings', 'store_settings');
    });
    res.json({ ok: true });
  });

  // Shipping Zones
  router.post('/shipping-zones', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      countries: z.string().trim().default('Malaysia'),
      states: z.string().trim().default('*'),
      shippingFee: z.number().int().min(0),
      freeShippingThreshold: z.number().int().min(0).nullable().optional(),
      deliveryNote: z.string().max(300).default(''),
      isActive: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid shipping zone.' });
      return;
    }
    const insert = db.run(
      `INSERT INTO shipping_zones (name, countries, states, shipping_fee, free_shipping_threshold, delivery_note, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        parsed.data.name,
        parsed.data.countries,
        parsed.data.states,
        parsed.data.shippingFee,
        parsed.data.freeShippingThreshold ?? null,
        parsed.data.deliveryNote,
        parsed.data.isActive ? 1 : 0,
      ]
    );
    logAudit(db, req.admin!.id, 'shipping_zone.created', 'shipping_zone', insert.lastInsertRowid);
    res.status(201).json({ id: insert.lastInsertRowid });
  });

  router.patch('/shipping-zones/:id', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const id = Number(req.params.id);
    const existing = db.get<Record<string, unknown>>('SELECT * FROM shipping_zones WHERE id = ?', [id]);
    if (!existing) {
      res.status(404).json({ error: 'Shipping zone not found.' });
      return;
    }
    const schema = z.object({
      name: z.string().trim().min(2).max(120).optional(),
      states: z.string().trim().optional(),
      shippingFee: z.number().int().min(0).optional(),
      freeShippingThreshold: z.number().int().min(0).nullable().optional(),
      deliveryNote: z.string().max(300).optional(),
      isActive: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid shipping zone update.' });
      return;
    }
    db.run(
      `UPDATE shipping_zones
       SET name = ?, states = ?, shipping_fee = ?, free_shipping_threshold = ?, delivery_note = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [
        parsed.data.name ?? (existing.name as string),
        parsed.data.states ?? (existing.states as string),
        parsed.data.shippingFee ?? (existing.shipping_fee as number),
        parsed.data.freeShippingThreshold !== undefined ? parsed.data.freeShippingThreshold : (existing.free_shipping_threshold as number | null),
        parsed.data.deliveryNote ?? (existing.delivery_note as string),
        parsed.data.isActive !== undefined ? (parsed.data.isActive ? 1 : 0) : (existing.is_active as number),
        id,
      ]
    );
    logAudit(db, req.admin!.id, 'shipping_zone.updated', 'shipping_zone', id);
    res.json({ ok: true });
  });

  // Admin Users Management (Super Admin only)
  router.get('/users', requireAuth, requireRoles(['super_admin']), (_req, res) => {
    const users = db.all('SELECT id, name, email, role, is_active, last_login_at, created_at FROM administrators ORDER BY id ASC');
    res.json({ users });
  });

  router.post('/users', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email(),
      password: z.string().min(10).max(128),
      role: z.enum(['super_admin', 'order_manager', 'product_manager']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid administrator input.' });
      return;
    }
    try {
      const insert = db.run(
        `INSERT INTO administrators (name, email, password_hash, role, is_active)
         VALUES (?, ?, ?, ?, 1)`,
        [parsed.data.name, parsed.data.email.toLowerCase(), hashPassword(parsed.data.password), parsed.data.role]
      );
      logAudit(db, req.admin!.id, 'admin_user.created', 'administrator', insert.lastInsertRowid, {
        email: parsed.data.email.toLowerCase(),
        role: parsed.data.role,
      });
      res.status(201).json({ id: insert.lastInsertRowid });
    } catch {
      res.status(409).json({ error: 'An administrator with that email already exists.' });
    }
  });

  router.patch('/users/:id', requireAuth, requireRoles(['super_admin']), (req, res) => {
    const id = Number(req.params.id);
    if (id === req.admin!.id && req.body?.isActive === false) {
      res.status(400).json({ error: 'You cannot deactivate your own active account.' });
      return;
    }
    const isActive = req.body?.isActive ? 1 : 0;
    db.run("UPDATE administrators SET is_active = ?, updated_at = datetime('now') WHERE id = ?", [isActive, id]);
    if (!isActive) {
      db.run('DELETE FROM admin_sessions WHERE administrator_id = ?', [id]);
    }
    logAudit(db, req.admin!.id, 'admin_user.updated', 'administrator', id, { isActive });
    res.json({ ok: true });
  });

  return router;
}
