import type { PagesContext } from '../../types';

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const url = new URL(request.url);
  const orderNumber = (url.searchParams.get('orderNumber') || '').trim();
  const email = (url.searchParams.get('email') || '').trim().toLowerCase();
  if (!orderNumber || !email) {
    return Response.json({ error: 'Order number and email address are required.' }, { status: 400 });
  }

  const order = await env.DB.prepare(
    `SELECT id, order_number, customer_name, shipping_address_json, subtotal, shipping_fee,
            discount_amount, total_amount, currency, order_status, payment_status,
            tracking_number, courier_name, created_at, updated_at
     FROM orders
     WHERE UPPER(order_number) = UPPER(?) AND LOWER(customer_email) = ?`
  )
    .bind(orderNumber, email)
    .first<{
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
    }>();

  if (!order) {
    return Response.json({ error: 'No matching order found for that order number and email.' }, { status: 404 });
  }

  const [itemsRes, historyRes] = await Promise.all([
    env.DB.prepare('SELECT product_name_snapshot, variant_snapshot, quantity, unit_price, line_total FROM order_items WHERE order_id = ?')
      .bind(order.id)
      .all(),
    env.DB.prepare('SELECT new_status, notes, created_at FROM order_status_history WHERE order_id = ? ORDER BY created_at ASC')
      .bind(order.id)
      .all(),
  ]);

  return Response.json({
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
    items: itemsRes.results,
    history: historyRes.results,
  });
}
