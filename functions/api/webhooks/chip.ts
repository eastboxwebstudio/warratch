import type { PagesContext } from '../../types';
import { getChipConfig, verifyHmacSha256 } from '../../_lib/chip';
import { processChipPaymentEvent } from '../../_lib/commerce';

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  const rawBody = await request.text();
  const signature = request.headers.get('x-signature') || request.headers.get('x-chip-signature') || '';
  const chip = getChipConfig(env);

  if (!chip.webhookSecret || !(await verifyHmacSha256(rawBody, signature, chip.webhookSecret))) {
    return Response.json({ error: 'Invalid webhook signature.' }, { status: 401 });
  }

  let payload: {
    id?: string;
    event_id?: string;
    event_type?: string;
    status?: string;
    purchase?: { total?: number; currency?: string };
    amount?: number;
    currency?: string;
  };
  try {
    payload = JSON.parse(rawBody) as typeof payload;
  } catch {
    return Response.json({ error: 'Invalid JSON payload.' }, { status: 400 });
  }

  const purchaseId = String(payload.id || '').trim();
  if (!purchaseId) {
    return Response.json({ error: 'Missing purchase ID.' }, { status: 400 });
  }

  const eventType = String(payload.event_type || `purchase.${payload.status || 'update'}`);
  const eventId = String(payload.event_id || `${purchaseId}:${eventType}:${payload.status || ''}`);
  const amountSen = Number(payload.purchase?.total ?? payload.amount ?? 0);
  const currency = String(payload.purchase?.currency ?? payload.currency ?? 'MYR');

  const result = await processChipPaymentEvent(env.DB, {
    eventId,
    purchaseId,
    eventType,
    status: String(payload.status || eventType),
    amountSen,
    currency,
    rawBody,
  });

  if (!result.handled && !result.duplicate) {
    return Response.json({ error: result.reason }, { status: 422 });
  }

  return Response.json({
    ok: true,
    duplicate: result.duplicate,
    orderNumber: result.orderNumber,
    paymentStatus: result.paymentStatus,
  });
}
