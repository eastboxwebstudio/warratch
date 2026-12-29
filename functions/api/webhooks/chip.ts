import type { PagesContext } from '../../types';

async function verifyHmacSha256(rawBody: string, signature: string, secret: string): Promise<boolean> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  const hex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const clean = signature.trim().replace(/^sha256=/i, '').toLowerCase();
  if (hex.length !== clean.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) {
    diff |= hex.charCodeAt(i) ^ clean.charCodeAt(i);
  }
  return diff === 0;
}

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  const rawBody = await request.text();
  const signature = request.headers.get('x-signature') || request.headers.get('x-chip-signature') || '';
  const secret = (env.CHIP_WEBHOOK_SECRET || '').trim();

  if (!secret || !(await verifyHmacSha256(rawBody, signature, secret))) {
    return Response.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  const payload = JSON.parse(rawBody) as {
    id?: string;
    event_id?: string;
    event_type?: string;
    status?: string;
    purchase?: { total?: number; currency?: string };
  };

  const purchaseId = String(payload.id || '').trim();
  if (!purchaseId) {
    return Response.json({ error: 'Missing purchase ID.' }, { status: 400 });
  }

  const eventId = String(payload.event_id || `${purchaseId}:${payload.event_type || ''}:${payload.status || ''}`);
  const dup = await env.DB.prepare('SELECT id FROM payment_events WHERE provider_event_id = ?').bind(eventId).first();
  if (dup) {
    return Response.json({ ok: true, duplicate: true });
  }

  const payment = await env.DB.prepare(
    `SELECT p.id, p.order_id, p.amount, p.currency, p.payment_status, o.order_status
     FROM payments p
     INNER JOIN orders o ON o.id = p.order_id
     WHERE p.provider_purchase_id = ?`
  )
    .bind(purchaseId)
    .first<{ id: number; order_id: number; amount: number; currency: string; payment_status: string; order_status: string }>();

  if (!payment) {
    return Response.json({ error: 'Order payment not found.' }, { status: 422 });
  }

  const amountSen = Number(payload.purchase?.total ?? 0);
  const currency = String(payload.purchase?.currency ?? 'MYR');
  if (amountSen !== payment.amount || currency.toUpperCase() !== payment.currency.toUpperCase()) {
    return Response.json({ error: 'Amount or currency mismatch.' }, { status: 422 });
  }

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rawBody));
  const payloadHash = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  await env.DB.prepare(
    `INSERT INTO payment_events (provider, provider_event_id, provider_purchase_id, event_type, payload_hash, processing_status)
     VALUES ('chip', ?, ?, ?, ?, 'processed')`
  )
    .bind(eventId, purchaseId, String(payload.event_type || payload.status || 'update'), payloadHash)
    .run();

  const status = String(payload.status || '').toLowerCase();
  if ((status === 'paid' || status === 'settled') && payment.payment_status !== 'paid') {
    await env.DB.prepare("UPDATE payments SET payment_status = 'paid', paid_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
      .bind(payment.id)
      .run();
    await env.DB.prepare("UPDATE orders SET payment_status = 'paid', order_status = 'paid', updated_at = datetime('now') WHERE id = ?")
      .bind(payment.order_id)
      .run();
  }

  return Response.json({ ok: true });
}
