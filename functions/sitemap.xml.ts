import type { PagesContext } from './types';

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const origin = new URL(request.url).origin;
  const baseUrl = (env.APP_URL || origin).replace(/\/+$/, '');

  const [categoriesRes, productsRes] = await Promise.all([
    env.DB.prepare('SELECT slug FROM categories WHERE is_active = 1').all<{ slug: string }>(),
    env.DB.prepare("SELECT slug FROM products WHERE status = 'active'").all<{ slug: string }>(),
  ]);

  const urls = [
    `${baseUrl}/`,
    `${baseUrl}/shop`,
    `${baseUrl}/about`,
    `${baseUrl}/contact`,
    `${baseUrl}/track-order`,
    ...categoriesRes.results.map((c) => `${baseUrl}/category/${c.slug}`),
    ...productsRes.results.map((p) => `${baseUrl}/product/${p.slug}`),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u.replace(/&/g, '&amp;')}</loc></url>`).join('\n')}
</urlset>`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
