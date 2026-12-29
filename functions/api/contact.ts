import type { PagesContext } from '../types';
import { isValidEmail } from '../_lib/commerce';

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid contact payload.' }, { status: 400 });
  }

  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const subject = String(body.subject || '').trim();
  const message = String(body.message || '').trim();

  if (name.length < 2 || name.length > 120) {
    return Response.json({ error: 'Please enter your name.' }, { status: 400 });
  }
  if (!isValidEmail(email) || email.length > 180) {
    return Response.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  }
  if (subject.length < 2 || subject.length > 160) {
    return Response.json({ error: 'Please enter a subject.' }, { status: 400 });
  }
  if (message.length < 10 || message.length > 2000) {
    return Response.json({ error: 'Message must be at least 10 characters.' }, { status: 400 });
  }

  await env.DB.prepare('INSERT INTO contact_messages (name, email, subject, message) VALUES (?, ?, ?, ?)')
    .bind(name, email, subject, message)
    .run();

  return Response.json({ ok: true, message: 'Your enquiry has been received.' }, { status: 201 });
}
