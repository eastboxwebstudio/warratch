import type { PagesContext } from '../../types';

export async function onRequestGet({ params, env }: PagesContext): Promise<Response> {
  const key = String(params.key || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(key)) {
    return new Response('Invalid media key', { status: 400 });
  }
  const object = await env.PRODUCT_IMAGES.get(key);
  if (!object) {
    return new Response('Not found', { status: 404 });
  }
  return new Response(object.body, {
    headers: {
      'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}
