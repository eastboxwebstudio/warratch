import type { PagesContext } from '../../../../types';
import { getChipConfig, verifyChipPurchaseStatus } from '../../../../_lib/chip';
import { processChipPaymentEvent } from '../../../../_lib/commerce';

export async function onRequestGet({ params, env }: PagesContext): Promise<Response> {
  const orderNumber = String(params.orderNumber || '').trim();
  const order = await env.DB.prepare(
    `SELECT id, order_number, customer_name, customer_email, shipping_address_json,
            subtotal, shipping_fee, discount_amount, total_amount, currency,
            order_status, payment_status, created_at
     FROM orders WHERE order_number = ?`
  )
    .bind(orderNumber)
    .first<{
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
    }>();

  if (!order) {
    return Response.json({ error: 'Order not found.' }, { status: 404 });
  }

  const payment = await env.DB.prepare(
    'SELECT provider_purchase_id, payment_status, checkout_url FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1'
  )
    .bind(order.id)
    .first<{ provider_purchase_id: string; payment_status: string; checkout_url: string }>();

  const chip = getChipConfig(env);
  if (
    chip.configured &&
    payment?.provider_purchase_id &&
    !payment.provider_purchase_id.startsWith('pending_') &&
    order.payment_status === 'pending'
  ) {
    try {
      const verified = await verifyChipPurchaseStatus(env, payment.provider_purchase_id);
      if (verified.status === 'paid' && verified.amountSen === order.total_amount && verified.currency === order.currency) {
        await processChipPaymentEvent(env.DB, {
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
      // Keep authoritative DB state if upstream poll fails transiently
    }
  }

  const [freshOrder, itemsRes] = await Promise.all([
    env.DB.prepare(
      `SELECT order_number, customer_name, customer_email, shipping_address_json,
              subtotal, shipping_fee, discount_amount, total_amount, currency,
              order_status, payment_status, created_at
       FROM orders WHERE id = ?`
    )
      .bind(order.id)
      .first(),
    env.DB.prepare(
      'SELECT product_name_snapshot, sku_snapshot, variant_snapshot, unit_price, quantity, line_total FROM order_items WHERE order_id = ?'
    )
      .bind(order.id)
      .all(),
  ]);

  return Response.json({
    order: freshOrder,
    items: itemsRes.results,
    chipConfigured: chip.configured,
    testMode: chip.testMode,
  });
}
