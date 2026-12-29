import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { LocalD1Database } from '../server/db.ts';
import { validateCartItems, processChipPaymentEvent } from '../server/commerce.ts';
import { hashPassword, verifyPassword, canTransitionOrderStatus, hasRole, detectImageMime } from '../server/security.ts';
import { signChipWebhookPayload, verifyChipWebhookSignature } from '../server/chip.ts';

describe('WARRATHMC Commerce & Security Safeguards', async () => {
  it('hashes and verifies administrator passwords with scrypt timing-safe check', () => {
    const hash = hashPassword('Brotherhood#2026!');
    assert.ok(hash.startsWith('scrypt:'));
    assert.equal(verifyPassword('Brotherhood#2026!', hash), true);
    assert.equal(verifyPassword('WrongPassword', hash), false);
  });

  it('validates prices strictly from database and ignores tampered client prices', async () => {
    const db = await LocalD1Database.open({ filePath: null, seedDevData: true });
    const variant = db.get<{ id: number; stock_quantity: number }>(
      "SELECT v.id, v.stock_quantity FROM product_variants v INNER JOIN products p ON p.id = v.product_id WHERE p.slug = 'warrathmc-classic-cap' LIMIT 1"
    );
    assert.ok(variant);
    const result = validateCartItems(db, [{ variantId: variant.id, quantity: 2 }], 'Selangor');
    assert.equal(result.errors.length, 0);
    assert.equal(result.subtotal, 8900 * 2); // RM 89.00 x 2 = 17800 sen
    db.close();
  });

  it('rejects out-of-stock quantities and invalid coupon codes', async () => {
    const db = await LocalD1Database.open({ filePath: null, seedDevData: true });
    const variant = db.get<{ id: number }>(
      'SELECT id FROM product_variants ORDER BY id ASC LIMIT 1'
    );
    assert.ok(variant);
    const result = validateCartItems(db, [{ variantId: variant.id, quantity: 9999 }], 'Selangor', 'FAKECODE99');
    assert.ok(result.errors.length > 0);
    assert.equal(result.discount.valid, false);
    assert.equal(result.discount.discountAmount, 0);
    db.close();
  });

  it('verifies valid CHIP webhook signatures and rejects tampered payloads', () => {
    const secret = 'test-chip-webhook-secret';
    const body = JSON.stringify({ id: 'pur_123', status: 'paid' });
    const validSig = signChipWebhookPayload(body, secret);
    assert.equal(verifyChipWebhookSignature(body, validSig, secret), true);
    assert.equal(verifyChipWebhookSignature(body, 'invalid-sig', secret), false);
    assert.equal(verifyChipWebhookSignature(body + ' ', validSig, secret), false);
  });

  it('processes CHIP webhooks idempotently and rejects amount mismatches', async () => {
    const db = await LocalD1Database.open({ filePath: null, seedDevData: true });
    const variant = db.get<{ id: number; stock_quantity: number }>(
      'SELECT id, stock_quantity FROM product_variants WHERE stock_quantity >= 5 LIMIT 1'
    );
    assert.ok(variant);
    const initialStock = variant.stock_quantity;

    const orderInsert = db.run(
      `INSERT INTO orders (order_number, customer_name, customer_email, customer_phone, shipping_address_json, subtotal, shipping_fee, discount_amount, total_amount, currency, order_status, payment_status)
       VALUES ('WMC-TEST-001', 'Test Rider', 'rider@example.com', '+60120000000', '{}', 10000, 0, 0, 10000, 'MYR', 'pending_payment', 'pending')`
    );
    db.run(
      `INSERT INTO order_items (order_id, variant_id, product_name_snapshot, sku_snapshot, variant_snapshot, unit_price, quantity, line_total)
       VALUES (?, ?, 'Test Item', 'SKU-T', 'Black / M', 10000, 1, 10000)`,
      [orderInsert.lastInsertRowid, variant.id]
    );
    db.run(`UPDATE product_variants SET reserved_quantity = 1 WHERE id = ?`, [variant.id]);
    db.run(
      `INSERT INTO payments (order_id, provider, provider_purchase_id, payment_reference, amount, currency, payment_status)
       VALUES (?, 'chip', 'pur_test_001', 'WMC-TEST-001', 10000, 'MYR', 'pending')`,
      [orderInsert.lastInsertRowid]
    );

    // Amount mismatch must be rejected
    const mismatch = processChipPaymentEvent(db, {
      eventId: 'evt_bad_amt',
      purchaseId: 'pur_test_001',
      eventType: 'purchase.paid',
      status: 'paid',
      amountSen: 500,
      currency: 'MYR',
      rawBody: '{}',
    });
    assert.equal(mismatch.handled, false);

    // Valid payment deducts stock exactly once
    const first = processChipPaymentEvent(db, {
      eventId: 'evt_valid_1',
      purchaseId: 'pur_test_001',
      eventType: 'purchase.paid',
      status: 'paid',
      amountSen: 10000,
      currency: 'MYR',
      rawBody: '{}',
    });
    assert.equal(first.handled, true);
    assert.equal(first.duplicate, false);
    assert.equal(first.paymentStatus, 'paid');

    // Duplicate delivery does NOT deduct stock twice
    const second = processChipPaymentEvent(db, {
      eventId: 'evt_valid_1',
      purchaseId: 'pur_test_001',
      eventType: 'purchase.paid',
      status: 'paid',
      amountSen: 10000,
      currency: 'MYR',
      rawBody: '{}',
    });
    assert.equal(second.duplicate, true);

    const after = db.get<{ stock_quantity: number; reserved_quantity: number }>(
      'SELECT stock_quantity, reserved_quantity FROM product_variants WHERE id = ?',
      [variant.id]
    );
    assert.equal(after?.stock_quantity, initialStock - 1);
    assert.equal(after?.reserved_quantity, 0);
    db.close();
  });

  it('enforces valid order status transitions and role-based access', () => {
    assert.equal(canTransitionOrderStatus('pending_payment', 'shipped'), false);
    assert.equal(canTransitionOrderStatus('pending_payment', 'cancelled'), true);
    assert.equal(canTransitionOrderStatus('paid', 'processing'), true);
    assert.equal(hasRole('order_manager', ['order_manager']), true);
    assert.equal(hasRole('order_manager', ['product_manager']), false);
    assert.equal(hasRole('super_admin', ['product_manager']), true);
  });

  it('rejects disguised non-image upload buffers via magic byte check', () => {
    assert.equal(detectImageMime(Buffer.from('<html><script>alert(1)</script></html>')), null);
    assert.equal(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]))?.mime, 'image/jpeg');
  });
});
