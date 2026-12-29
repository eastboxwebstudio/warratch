import type { PagesContext } from '../types';

export async function onRequestGet({ env }: PagesContext): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT p.id, p.category_id, c.name AS category_name, c.slug AS category_slug,
            p.name, p.slug, p.sku, p.short_description, p.base_price, p.sale_price,
            p.is_featured, p.is_best_seller, p.is_limited_edition,
            (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
            (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.status = 'active'
     ORDER BY p.is_featured DESC, p.created_at DESC
     LIMIT 12`
  ).all<Record<string, unknown>>();

  const enriched: Array<Record<string, unknown>> = await Promise.all(
    rows.results.map(async (p) => {
      const variants = await env.DB.prepare(
        'SELECT id, sku, size, colour, price_override, stock_quantity, reserved_quantity, is_active FROM product_variants WHERE product_id = ? AND is_active = 1'
      )
        .bind(Number(p.id))
        .all();
      return { ...p, variants: variants.results };
    })
  );

  return Response.json({
    featured: enriched.filter((p) => Number(p.is_featured) === 1),
    bestSellers: enriched.filter((p) => Number(p.is_best_seller) === 1),
    limitedEdition: enriched.filter((p) => Number(p.is_limited_edition) === 1),
    newArrivals: enriched.slice(0, 6),
  });
}
