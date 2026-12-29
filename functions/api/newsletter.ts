import type { PagesContext } from '../types';
import { isValidEmail } from '../_lib/commerce';

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  }

  const email = String(body.email || '').trim().toLowerCase();
  if (!isValidEmail(email) || email.length > 180) {
    return Response.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  }

  await env.DB.prepare(
    `INSERT INTO newsletter_subscribers (email, is_active) VALUES (?, 1)
     ON CONFLICT(email) DO UPDATE SET is_active = 1`
  )
    .bind(email)
    .run();

  return Response.json({ ok: true, message: 'Subscribed to release updates.' }, { status: 201 });
}
