import crypto from 'crypto';
import type { LocalD1Database } from './db.ts';
import { sha256Hex } from './security.ts';

export interface ValidatedCartLine {
  productId: number;
  variantId: number;
  productName: string;
  productSlug: string;
  sku: string;
  variantLabel: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  availableStock: number;
  imageUrl: string;
  inStock: boolean;
}

export interface DiscountValidationResult {
  valid: boolean;
  code: string | null;
  discountAmount: number;
  freeShipping: boolean;
  message: string;
}

export function getEffectiveUnitPrice(basePrice: number, salePrice: number | null, priceOverride: number | null): number {
  if (priceOverride !== null && priceOverride !== undefined && Number(priceOverride) >= 0) {
    return Number(priceOverride);
  }
  if (salePrice !== null && salePrice !== undefined && Number(salePrice) >= 0 && Number(salePrice) < Number(basePrice)) {
    return Number(salePrice);
  }
  return Number(basePrice);
}

export function validateCartItems(
  db: LocalD1Database,
  items: Array<{ variantId: number; quantity: number }>,
  state?: string,
  discountCode?: string
): {
  lines: ValidatedCartLine[];
  subtotal: number;
  shippingFee: number;
  shippingZoneName: string;
  discount: DiscountValidationResult;
  totalAmount: number;
  errors: string[];
} {
  const errors: string[] = [];
  const lines: ValidatedCartLine[] = [];
  let subtotal = 0;

  for (const item of items) {
    const row = db.get<{
      variant_id: number;
      variant_sku: string;
      size: string;
      colour: string;
      price_override: number | null;
      stock_quantity: number;
      reserved_quantity: number;
      variant_active: number;
      product_id: number;
      product_name: string;
      product_slug: string;
      base_price: number;
      sale_price: number | null;
      product_status: string;
      image_url: string | null;
    }>(
      `SELECT
        v.id AS variant_id,
        v.sku AS variant_sku,
        v.size,
        v.colour,
        v.price_override,
        v.stock_quantity,
        v.reserved_quantity,
        v.is_active AS variant_active,
        p.id AS product_id,
        p.name AS product_name,
        p.slug AS product_slug,
        p.base_price,
        p.sale_price,
        p.status AS product_status,
        (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS image_url
       FROM product_variants v
       INNER JOIN products p ON p.id = v.product_id
       WHERE v.id = ?`,
      [item.variantId]
    );

    if (!row || row.product_status !== 'active' || row.variant_active !== 1) {
      errors.push(`Selected variant #${item.variantId} is no longer available.`);
      continue;
    }

    const available = Math.max(0, Number(row.stock_quantity) - Number(row.reserved_quantity));
    const unitPrice = getEffectiveUnitPrice(row.base_price, row.sale_price, row.price_override);
    const qty = Math.max(1, Math.floor(Number(item.quantity)));
    const inStock = available >= qty;

    if (!inStock) {
      errors.push(`${row.product_name} (${row.colour} / ${row.size}) has only ${available} in stock.`);
    }

    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;

    lines.push({
      productId: row.product_id,
      variantId: row.variant_id,
      productName: row.product_name,
      productSlug: row.product_slug,
      sku: row.variant_sku,
      variantLabel: `${row.colour} / ${row.size}`,
      unitPrice,
      quantity: qty,
      lineTotal,
      availableStock: available,
      imageUrl: row.image_url || '',
      inStock,
    });
  }

  // Determine shipping zone from DB (never hardcoded rates)
  let shippingFee = 0;
  let shippingZoneName = 'Standard Shipping';
  const zones = db.all<{
    id: number;
    name: string;
    states: string;
    shipping_fee: number;
    free_shipping_threshold: number | null;
  }>('SELECT id, name, states, shipping_fee, free_shipping_threshold FROM shipping_zones WHERE is_active = 1 ORDER BY id ASC');

  if (zones.length > 0) {
    const normalizedState = (state || '').trim().toLowerCase();
    const matched =
      zones.find((z) => {
        if (z.states === '*') return true;
        return z.states
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .includes(normalizedState);
      }) || zones[0];

    shippingZoneName = matched.name;
    shippingFee = Number(matched.shipping_fee);
    if (matched.free_shipping_threshold !== null && subtotal >= Number(matched.free_shipping_threshold)) {
      shippingFee = 0;
    }
  }

  const discount = validateDiscountCode(db, discountCode || '', subtotal);
  if (discount.freeShipping) {
    shippingFee = 0;
  }

  const totalAmount = Math.max(0, subtotal - discount.discountAmount + shippingFee);

  return {
    lines,
    subtotal,
    shippingFee,
    shippingZoneName,
    discount,
    totalAmount,
    errors,
  };
}

export function validateDiscountCode(
  db: LocalD1Database,
  rawCode: string,
  subtotalSen: number
): DiscountValidationResult {
  const code = rawCode.trim().toUpperCase();
  if (!code) {
    return { valid: true, code: null, discountAmount: 0, freeShipping: false, message: '' };
  }

  const row = db.get<{
    id: number;
    code: string;
    discount_type: 'percentage' | 'fixed' | 'free_shipping';
    discount_value: number;
    minimum_order_amount: number;
    maximum_discount: number | null;
    usage_limit: number | null;
    usage_count: number;
    starts_at: string | null;
    expires_at: string | null;
    is_active: number;
  }>('SELECT * FROM discount_codes WHERE UPPER(code) = ?', [code]);

  if (!row || row.is_active !== 1) {
    return { valid: false, code: null, discountAmount: 0, freeShipping: false, message: 'Invalid or inactive discount code.' };
  }

  const now = Date.now();
  if (row.starts_at && new Date(row.starts_at).getTime() > now) {
    return { valid: false, code: null, discountAmount: 0, freeShipping: false, message: 'This discount code is not active yet.' };
  }
  if (row.expires_at && new Date(row.expires_at).getTime() < now) {
    return { valid: false, code: null, discountAmount: 0, freeShipping: false, message: 'This discount code has expired.' };
  }
  if (row.usage_limit !== null && row.usage_count >= row.usage_limit) {
    return { valid: false, code: null, discountAmount: 0, freeShipping: false, message: 'This discount code has reached its usage limit.' };
  }
  if (subtotalSen < row.minimum_order_amount) {
    return {
      valid: false,
      code: null,
      discountAmount: 0,
      freeShipping: false,
      message: `Minimum order of RM ${(row.minimum_order_amount / 100).toFixed(2)} required for code ${row.code}.`,
    };
  }

  if (row.discount_type === 'free_shipping') {
    return {
      valid: true,
      code: row.code,
      discountAmount: 0,
      freeShipping: true,
      message: `Free shipping applied (${row.code}).`,
    };
  }

  let discountAmount = 0;
  if (row.discount_type === 'percentage') {
    discountAmount = Math.floor((subtotalSen * Math.min(100, row.discount_value)) / 100);
  } else {
    discountAmount = row.discount_value;
  }

  if (row.maximum_discount !== null) {
    discountAmount = Math.min(discountAmount, row.maximum_discount);
  }
  discountAmount = Math.min(discountAmount, subtotalSen);

  return {
    valid: true,
    code: row.code,
    discountAmount,
    freeShipping: false,
    message: `Discount ${row.code} applied.`,
  };
}

export function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `WMC-${datePart}-${randPart}`;
}

export interface ProcessWebhookResult {
  handled: boolean;
  duplicate: boolean;
  orderNumber?: string;
  paymentStatus?: string;
  reason?: string;
}

export function processChipPaymentEvent(
  db: LocalD1Database,
  payload: {
    eventId: string;
    purchaseId: string;
    eventType: string;
    status: string;
    amountSen: number;
    currency: string;
    rawBody: string;
  }
): ProcessWebhookResult {
  return db.transaction(() => {
    const existingEvent = db.get<{ id: number }>(
      'SELECT id FROM payment_events WHERE provider_event_id = ?',
      [payload.eventId]
    );
    if (existingEvent) {
      return { handled: true, duplicate: true, reason: 'Duplicate event ignored idempotently.' };
    }

    const payment = db.get<{
      id: number;
      order_id: number;
      amount: number;
      currency: string;
      payment_status: string;
      order_number: string;
      order_status: string;
    }>(
      `SELECT p.id, p.order_id, p.amount, p.currency, p.payment_status, o.order_number, o.order_status
       FROM payments p
       INNER JOIN orders o ON o.id = p.order_id
       WHERE p.provider_purchase_id = ?`,
      [payload.purchaseId]
    );

    const payloadHash = sha256Hex(payload.rawBody);

    if (!payment) {
      db.run(
        `INSERT INTO payment_events (provider, provider_event_id, provider_purchase_id, event_type, payload_hash, processing_status)
         VALUES ('chip', ?, ?, ?, ?, 'unmatched')`,
        [payload.eventId, payload.purchaseId, payload.eventType, payloadHash]
      );
      return { handled: false, duplicate: false, reason: 'Matching payment purchase ID not found.' };
    }

    // Strict currency & amount verification
    if (
      payload.currency.toUpperCase() !== payment.currency.toUpperCase() ||
      Number(payload.amountSen) !== Number(payment.amount)
    ) {
      db.run(
        `INSERT INTO payment_events (provider, provider_event_id, provider_purchase_id, event_type, payload_hash, processing_status)
         VALUES ('chip', ?, ?, ?, ?, 'amount_mismatch')`,
        [payload.eventId, payload.purchaseId, payload.eventType, payloadHash]
      );
      return { handled: false, duplicate: false, reason: 'Payment amount or currency mismatch.' };
    }

    const normalized = payload.status.toLowerCase();
    let newPaymentStatus: 'paid' | 'failed' | 'refunded' | null = null;
    if (normalized === 'paid' || normalized === 'settled' || normalized === 'purchase.paid') {
      newPaymentStatus = 'paid';
    } else if (normalized === 'expired' || normalized === 'cancelled' || normalized === 'failed' || normalized === 'error' || normalized === 'purchase.payment_failure') {
      newPaymentStatus = 'failed';
    } else if (normalized === 'refunded' || normalized === 'purchase.refunded') {
      newPaymentStatus = 'refunded';
    }

    db.run(
      `INSERT INTO payment_events (provider, provider_event_id, provider_purchase_id, event_type, payload_hash, processing_status)
       VALUES ('chip', ?, ?, ?, ?, 'processed')`,
      [payload.eventId, payload.purchaseId, payload.eventType, payloadHash]
    );

    if (newPaymentStatus === 'paid' && payment.payment_status !== 'paid') {
      db.run(
        `UPDATE payments SET payment_status = 'paid', paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
        [payment.id]
      );
      db.run(
        `UPDATE orders SET payment_status = 'paid', order_status = 'paid', updated_at = datetime('now') WHERE id = ?`,
        [payment.order_id]
      );
      db.run(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, notes)
         VALUES (?, ?, 'paid', 'Payment verified via CHIP Collect webhook.')`,
        [payment.order_id, payment.order_status]
      );

      // Deduct reserved stock permanently into sold stock
      const items = db.all<{ variant_id: number | null; quantity: number }>(
        'SELECT variant_id, quantity FROM order_items WHERE order_id = ?',
        [payment.order_id]
      );
      for (const item of items) {
        if (!item.variant_id) continue;
        db.run(
          `UPDATE product_variants
           SET stock_quantity = MAX(0, stock_quantity - ?),
               reserved_quantity = MAX(0, reserved_quantity - ?),
               updated_at = datetime('now')
           WHERE id = ?`,
          [item.quantity, item.quantity, item.variant_id]
        );
        db.run(
          `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason)
           VALUES (?, 'sale', ?, 'order', ?, 'Stock deducted on verified payment')`,
          [item.variant_id, -item.quantity, payment.order_number]
        );
      }
    } else if (newPaymentStatus === 'failed' && payment.payment_status === 'pending') {
      db.run(
        `UPDATE payments SET payment_status = 'failed', updated_at = datetime('now') WHERE id = ?`,
        [payment.id]
      );
      db.run(
        `UPDATE orders SET payment_status = 'failed', order_status = 'cancelled', updated_at = datetime('now') WHERE id = ?`,
        [payment.order_id]
      );
      db.run(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, notes)
         VALUES (?, ?, 'cancelled', 'Payment failed or expired; reserved stock released.')`,
        [payment.order_id, payment.order_status]
      );

      const items = db.all<{ variant_id: number | null; quantity: number }>(
        'SELECT variant_id, quantity FROM order_items WHERE order_id = ?',
        [payment.order_id]
      );
      for (const item of items) {
        if (!item.variant_id) continue;
        db.run(
          `UPDATE product_variants
           SET reserved_quantity = MAX(0, reserved_quantity - ?),
               updated_at = datetime('now')
           WHERE id = ?`,
          [item.quantity, item.variant_id]
        );
        db.run(
          `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason)
           VALUES (?, 'release', ?, 'order', ?, 'Reserved stock released on failed payment')`,
          [item.variant_id, item.quantity, payment.order_number]
        );
      }
    } else if (newPaymentStatus === 'refunded' && payment.payment_status !== 'refunded') {
      db.run(
        `UPDATE payments SET payment_status = 'refunded', updated_at = datetime('now') WHERE id = ?`,
        [payment.id]
      );
      db.run(
        `UPDATE orders SET payment_status = 'refunded', order_status = 'refunded', updated_at = datetime('now') WHERE id = ?`,
        [payment.order_id]
      );
      db.run(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, notes)
         VALUES (?, ?, 'refunded', 'Refund confirmed via CHIP Collect webhook.')`,
        [payment.order_id, payment.order_status]
      );
    }

    return {
      handled: true,
      duplicate: false,
      orderNumber: payment.order_number,
      paymentStatus: newPaymentStatus || payment.payment_status,
    };
  });
}
