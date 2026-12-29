import type { PagesContext } from '../../types';

export async function onRequestGet({ params, env }: PagesContext): Promise<Response> {
  const slug = String(params.slug || '').trim();
  if (!slug) {
    return Response.json({ error: 'Product not found.' }, { status: 404 });
  }

  const product = await env.DB.prepare(
    `SELECT p.*, c.name AS category_name, c.slug AS category_slug
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE p.slug = ? AND p.status = 'active'`
  )
    .bind(slug)
    .first<Record<string, unknown>>();

  if (!product) {
    return Response.json({ error: 'Product not found.' }, { status: 404 });
  }

  const productId = Number(product.id);
  const [imagesRes, variantsRes, relatedRes] = await Promise.all([
    env.DB.prepare(
      'SELECT id, r2_object_key, alt_text, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC'
    )
      .bind(productId)
      .all(),
    env.DB.prepare(
      `SELECT id, sku, size, colour, price_override,
              stock_quantity, reserved_quantity,
              MAX(0, stock_quantity - reserved_quantity) AS available_stock,
              is_active
       FROM product_variants
       WHERE product_id = ? AND is_active = 1
       ORDER BY id ASC`
    )
      .bind(productId)
      .all(),
    env.DB.prepare(
      `SELECT p.id, p.name, p.slug, p.base_price, p.sale_price, c.name AS category_name,
              (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
              (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock
       FROM products p
       LEFT JOIN categories c ON c.id = p.category_id
       WHERE p.status = 'active' AND p.id != ?
       ORDER BY CASE WHEN p.category_id = ? THEN 0 ELSE 1 END, p.is_featured DESC
       LIMIT 3`
    )
      .bind(productId, (product.category_id as number | null) ?? -1)
      .all(),
  ]);

  return Response.json({
    product,
    images: imagesRes.results,
    variants: variantsRes.results,
    related: relatedRes.results,
  });
}
