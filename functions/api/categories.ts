import type { PagesContext } from '../types';

export async function onRequestGet({ env }: PagesContext): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT c.id, c.name, c.slug, c.description, c.image_key, c.sort_order,
      (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'active') AS product_count
     FROM categories c
     WHERE c.is_active = 1
     ORDER BY c.sort_order ASC, c.id ASC`
  ).all();
  return Response.json({ categories: rows.results });
}
