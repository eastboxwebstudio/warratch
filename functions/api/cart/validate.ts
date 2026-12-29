import type { PagesContext } from '../../types';
import { validateCartItems } from '../../_lib/commerce';

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  let body: { items?: unknown; state?: unknown; discountCode?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ error: 'Invalid cart payload.' }, { status: 400 });
  }

  if (!Array.isArray(body.items) || body.items.length > 50) {
    return Response.json({ error: 'Invalid cart payload.' }, { status: 400 });
  }

  const items: Array<{ variantId: number; quantity: number }> = [];
  for (const raw of body.items) {
    const it = raw as { variantId?: unknown; quantity?: unknown };
    const variantId = Number(it.variantId);
    const quantity = Number(it.quantity);
    if (!Number.isInteger(variantId) || variantId <= 0 || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return Response.json({ error: 'Invalid cart payload.' }, { status: 400 });
    }
    items.push({ variantId, quantity });
  }

  const state = typeof body.state === 'string' ? body.state.slice(0, 100) : undefined;
  const discountCode = typeof body.discountCode === 'string' ? body.discountCode.slice(0, 50) : undefined;
  const result = await validateCartItems(env.DB, items, state, discountCode);
  return Response.json(result);
}
