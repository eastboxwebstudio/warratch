import type { PagesContext } from '../../types';

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const url = new URL(request.url);
  const category = (url.searchParams.get('category') || '').trim();
  const search = (url.searchParams.get('search') || '').trim();
  const availability = (url.searchParams.get('availability') || '').trim();
  const minPriceParam = url.searchParams.get('minPrice');
  const maxPriceParam = url.searchParams.get('maxPrice');
  const minPrice = minPriceParam !== null && minPriceParam !== '' ? Number(minPriceParam) : null;
  const maxPrice = maxPriceParam !== null && maxPriceParam !== '' ? Number(maxPriceParam) : null;
  const sort = url.searchParams.get('sort') || 'featured';
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(48, Math.max(1, Number(url.searchParams.get('limit') || 12)));
  const offset = (page - 1) * limit;

  const clauses = ["p.status = 'active'"];
  const params: unknown[] = [];

  if (search) {
    clauses.push('(p.name LIKE ? OR p.short_description LIKE ? OR p.sku LIKE ?)');
    const pat = `%${search}%`;
    params.push(pat, pat, pat);
  }
  if (category) {
    clauses.push('c.slug = ?');
    params.push(category);
  }
  if (minPrice !== null && Number.isFinite(minPrice)) {
    clauses.push('COALESCE(p.sale_price, p.base_price) >= ?');
    params.push(Math.round(minPrice * 100));
  }
  if (maxPrice !== null && Number.isFinite(maxPrice)) {
    clauses.push('COALESCE(p.sale_price, p.base_price) <= ?');
    params.push(Math.round(maxPrice * 100));
  }
  if (availability === 'in_stock') {
    clauses.push(
      '(SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) > 0'
    );
  }

  let orderBy = 'p.is_featured DESC, p.created_at DESC';
  if (sort === 'latest') orderBy = 'p.created_at DESC, p.id DESC';
  else if (sort === 'price_asc') orderBy = 'COALESCE(p.sale_price, p.base_price) ASC';
  else if (sort === 'price_desc') orderBy = 'COALESCE(p.sale_price, p.base_price) DESC';
  else if (sort === 'best_selling') orderBy = 'p.is_best_seller DESC, p.created_at DESC';

  const whereSql = clauses.join(' AND ');
  const countRow = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${whereSql}`
  )
    .bind(...params)
    .first<{ count: number }>();

  const rows = await env.DB.prepare(
    `SELECT p.id, p.category_id, c.name AS category_name, c.slug AS category_slug,
            p.name, p.slug, p.sku, p.short_description, p.base_price, p.sale_price,
            p.is_featured, p.is_best_seller, p.is_limited_edition,
            (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
            (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     WHERE ${whereSql}
     ORDER BY ${orderBy}
     LIMIT ? OFFSET ?`
  )
    .bind(...params, limit, offset)
    .all();

  const total = Number(countRow?.count ?? 0);
  return Response.json({
    products: rows.results,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
}
