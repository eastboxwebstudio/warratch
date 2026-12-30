import type { D1Database, Env, PagesContext } from '../../types';
import { getChipConfig } from '../../_lib/chip';
import { isValidEmail, processChipPaymentEvent } from '../../_lib/commerce';
import {
  canTransitionOrderStatus,
  csvEscape,
  detectImageMime,
  generateSessionToken,
  hashPassword,
  hasRole,
  safeCompareStrings,
  sanitizeUrl,
  sha256Hex,
  slugify,
  verifyPassword,
  type AdminRole,
  type AuthedAdmin,
} from '../../_lib/security';

const ALLOWED_ORDER_STATUSES = new Set([
  'pending_payment',
  'paid',
  'processing',
  'packed',
  'shipped',
  'completed',
  'cancelled',
  'refunded',
]);

const ALLOWED_PRODUCT_STATUSES = new Set(['draft', 'active', 'archived']);
const ALLOWED_ADMIN_ROLES = new Set<AdminRole>(['super_admin', 'order_manager', 'product_manager']);
const ALLOWED_DISCOUNT_TYPES = new Set(['percentage', 'fixed', 'free_shipping']);
const ALLOWED_MOVEMENT_TYPES = new Set(['restock', 'adjustment', 'return']);
const ALLOWED_SETTING_KEYS = new Set([
  'store_name',
  'store_full_name',
  'store_currency',
  'announcement_bar',
  'hero_headline',
  'hero_subheadline',
  'hero_primary_cta',
  'hero_secondary_cta',
  'hero_image_url',
  'about_title',
  'about_body',
  'contact_email',
  'contact_phone',
  'contact_address',
  'instagram_url',
  'facebook_url',
  'footer_note',
  'payment_instructions',
  'maintenance_mode',
  'seo_default_title',
  'seo_default_description',
]);

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const val = await request.json();
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return val as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

async function logAudit(
  db: D1Database,
  adminId: number | null,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details: Record<string, unknown> = {}
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO audit_logs (administrator_id, action, entity_type, entity_id, details_json)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(adminId, action, entityType, entityId !== null ? String(entityId) : null, JSON.stringify(details))
      .run();
  } catch {
    // Do not fail primary admin mutations if audit insert encounters transient error
  }
}

async function issueSession(db: D1Database, adminId: number): Promise<{ token: string; expiresAt: string }> {
  const token = generateSessionToken();
  const tokenHash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  await db.batch([
    db
      .prepare('INSERT INTO admin_sessions (administrator_id, token_hash, expires_at) VALUES (?, ?, ?)')
      .bind(adminId, tokenHash, expiresAt),
    db
      .prepare("UPDATE administrators SET last_login_at = datetime('now'), updated_at = datetime('now') WHERE id = ?")
      .bind(adminId),
  ]);
  return { token, expiresAt };
}

async function authenticate(request: Request, db: D1Database): Promise<AuthedAdmin | Response> {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return json({ error: 'Authentication required.' }, 401);
  }
  const tokenHash = await sha256Hex(token);
  const session = await db
    .prepare(
      `SELECT a.id, a.name, a.email, a.role, a.is_active, s.expires_at
       FROM admin_sessions s
       INNER JOIN administrators a ON a.id = s.administrator_id
       WHERE s.token_hash = ?`
    )
    .bind(tokenHash)
    .first<{
      id: number;
      name: string;
      email: string;
      role: AdminRole;
      is_active: number;
      expires_at: string;
    }>();

  if (!session || session.is_active !== 1 || new Date(session.expires_at).getTime() <= Date.now()) {
    return json({ error: 'Invalid or expired session.' }, 401);
  }

  return {
    id: session.id,
    name: session.name,
    email: session.email,
    role: session.role,
    is_active: session.is_active,
  };
}

function checkRoles(admin: AuthedAdmin, allowed: AdminRole[]): Response | null {
  if (!hasRole(admin.role, allowed)) {
    return json({ error: 'You do not have permission to perform this action.' }, 403);
  }
  return null;
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

export async function onRequest(context: PagesContext<Env>): Promise<Response> {
  const { request, env, params } = context;
  const method = request.method.toUpperCase();
  const rawPath = params.path;
  const segments = Array.isArray(rawPath)
    ? rawPath.filter(Boolean)
    : typeof rawPath === 'string' && rawPath
      ? rawPath.split('/').filter(Boolean)
      : [];
  const route = '/' + segments.join('/');
  const url = new URL(request.url);
  const db = env.DB;

  // --- PUBLIC ADMIN AUTH ROUTES ---

  if (route === '/auth/status' && method === 'GET') {
    const adminCount = await db
      .prepare('SELECT COUNT(*) as count FROM administrators')
      .first<{ count: number }>();
    const envOverrideConfigured = Boolean((env.ADMIN_BOOTSTRAP_PASSCODE || '').trim());
    const hasAdmins = Number(adminCount?.count ?? 0) > 0;
    return json({
      setupRequired: !hasAdmins && !envOverrideConfigured,
      envOverrideConfigured,
      hasAdmins,
    });
  }

  if (route === '/auth/bootstrap' && method === 'POST') {
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid setup input.' }, 400);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (name.length < 2 || name.length > 120) return json({ error: 'Name must be between 2 and 120 characters.' }, 400);
    if (!isValidEmail(email) || email.length > 180) return json({ error: 'Please enter a valid email address.' }, 400);
    if (password.length < 10 || password.length > 128) return json({ error: 'Password must be at least 10 characters.' }, 400);

    const envPasscode = (env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    const countRow = await db.prepare('SELECT COUNT(*) as count FROM administrators').first<{ count: number }>();
    if (envPasscode || Number(countRow?.count ?? 0) > 0) {
      return json({ error: 'Initial administrator account has already been configured.' }, 409);
    }

    try {
      const passwordHash = hashPassword(password);
      // Guard atomically with WHERE NOT EXISTS
      const insert = await db
        .prepare(
          `INSERT INTO administrators (name, email, password_hash, role, is_active)
           SELECT ?, ?, ?, 'super_admin', 1
           WHERE NOT EXISTS (SELECT 1 FROM administrators)`
        )
        .bind(name, email, passwordHash)
        .run();

      if ((insert.meta?.changes ?? 0) !== 1) {
        return json({ error: 'Initial administrator account has already been configured.' }, 409);
      }

      const created = await db
        .prepare('SELECT id, name, email, role FROM administrators WHERE email = ?')
        .bind(email)
        .first<{ id: number; name: string; email: string; role: AdminRole }>();
      if (!created) return json({ error: 'Unable to complete initial setup.' }, 500);

      await logAudit(db, created.id, 'admin.bootstrap', 'administrator', created.id, { email });
      const session = await issueSession(db, created.id);
      return json({ token: session.token, expiresAt: session.expiresAt, admin: created }, 201);
    } catch {
      return json({ error: 'Unable to complete initial setup.' }, 500);
    }
  }

  if (route === '/auth/login' && method === 'POST') {
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid credentials.' }, 400);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!isValidEmail(email) || !password) {
      return json({ error: 'Invalid credentials.' }, 400);
    }

    const envPasscode = (env.ADMIN_BOOTSTRAP_PASSCODE || '').trim();
    if (envPasscode && safeCompareStrings(password, envPasscode)) {
      let existing = await db
        .prepare('SELECT id, name, email, role, is_active FROM administrators WHERE email = ?')
        .bind(email)
        .first<AuthedAdmin>();
      if (!existing) {
        const resInsert = await db
          .prepare(
            `INSERT INTO administrators (name, email, password_hash, role, is_active)
             VALUES ('Super Admin', ?, ?, 'super_admin', 1)`
          )
          .bind(email, hashPassword(envPasscode))
          .run();
        existing = {
          id: Number(resInsert.meta.last_row_id),
          name: 'Super Admin',
          email,
          role: 'super_admin',
          is_active: 1,
        };
      }
      if (existing.is_active !== 1) {
        return json({ error: 'Invalid email or password.' }, 401);
      }
      const session = await issueSession(db, existing.id);
      await logAudit(db, existing.id, 'admin.login', 'administrator', existing.id, { method: 'env_override' });
      return json({ token: session.token, expiresAt: session.expiresAt, admin: existing });
    }

    const row = await db
      .prepare('SELECT id, name, email, password_hash, role, is_active FROM administrators WHERE email = ?')
      .bind(email)
      .first<{
        id: number;
        name: string;
        email: string;
        password_hash: string;
        role: AdminRole;
        is_active: number;
      }>();

    if (!row || row.is_active !== 1 || !verifyPassword(password, row.password_hash)) {
      return json({ error: 'Invalid email or password.' }, 401);
    }

    const session = await issueSession(db, row.id);
    await logAudit(db, row.id, 'admin.login', 'administrator', row.id);
    return json({
      token: session.token,
      expiresAt: session.expiresAt,
      admin: { id: row.id, name: row.name, email: row.email, role: row.role },
    });
  }

  // --- AUTHENTICATED ADMIN ROUTES ---

  const auth = await authenticate(request, db);
  if (auth instanceof Response) return auth;
  const admin = auth;

  if (route === '/auth/logout' && method === 'POST') {
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (token) {
      await db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
    }
    return json({ ok: true });
  }

  if (route === '/auth/me' && method === 'GET') {
    return json({ admin });
  }

  if (route === '/auth/change-password' && method === 'POST') {
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid password input.' }, 400);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (!currentPassword || newPassword.length < 10 || newPassword.length > 128) {
      return json({ error: 'New password must be between 10 and 128 characters.' }, 400);
    }
    const row = await db
      .prepare('SELECT password_hash FROM administrators WHERE id = ?')
      .bind(admin.id)
      .first<{ password_hash: string }>();
    if (!row || !verifyPassword(currentPassword, row.password_hash)) {
      return json({ error: 'Current password is incorrect.' }, 400);
    }
    await db
      .prepare("UPDATE administrators SET password_hash = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(hashPassword(newPassword), admin.id)
      .run();
    await logAudit(db, admin.id, 'admin.password_changed', 'administrator', admin.id);
    return json({ ok: true });
  }

  // --- DASHBOARD ---

  if (route === '/dashboard' && method === 'GET') {
    const daysParam = Number(url.searchParams.get('days') ?? 30);
    const days = Number.isFinite(daysParam) && daysParam > 0 && daysParam <= 365 ? Math.floor(daysParam) : 30;
    const cutoffSql = `-${days} days`;

    const [summary, lowStockRes, recentOrdersRes, salesByDayRes] = await Promise.all([
      db
        .prepare(
          `SELECT
            COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS verified_revenue,
            COUNT(*) AS total_orders,
            SUM(CASE WHEN payment_status = 'pending' THEN 1 ELSE 0 END) AS pending_payments,
            SUM(CASE WHEN order_status = 'paid' THEN 1 ELSE 0 END) AS paid_orders,
            SUM(CASE WHEN order_status IN ('processing', 'packed') THEN 1 ELSE 0 END) AS processing_orders,
            SUM(CASE WHEN order_status = 'shipped' THEN 1 ELSE 0 END) AS shipped_orders,
            SUM(CASE WHEN order_status = 'completed' THEN 1 ELSE 0 END) AS completed_orders
           FROM orders
           WHERE created_at >= datetime('now', ?)`
        )
        .bind(cutoffSql)
        .first<Record<string, number>>(),
      db
        .prepare(
          `SELECT v.id, v.sku, v.size, v.colour, v.stock_quantity, v.reserved_quantity,
                  p.name AS product_name, p.id AS product_id
           FROM product_variants v
           INNER JOIN products p ON p.id = v.product_id
           WHERE v.is_active = 1 AND (v.stock_quantity - v.reserved_quantity) <= 5
           ORDER BY (v.stock_quantity - v.reserved_quantity) ASC
           LIMIT 10`
        )
        .all(),
      db
        .prepare(
          `SELECT id, order_number, customer_name, customer_email, total_amount, currency, order_status, payment_status, created_at
           FROM orders
           ORDER BY created_at DESC
           LIMIT 8`
        )
        .all(),
      db
        .prepare(
          `SELECT substr(created_at, 1, 10) AS day,
                  COALESCE(SUM(CASE WHEN payment_status = 'paid' THEN total_amount ELSE 0 END), 0) AS revenue,
                  COUNT(*) AS orders
           FROM orders
           WHERE created_at >= datetime('now', ?)
           GROUP BY substr(created_at, 1, 10)
           ORDER BY day ASC`
        )
        .bind(cutoffSql)
        .all(),
    ]);

    const chip = getChipConfig(env);
    return json({
      summary: {
        verifiedRevenue: Number(summary?.verified_revenue ?? 0),
        totalOrders: Number(summary?.total_orders ?? 0),
        pendingPayments: Number(summary?.pending_payments ?? 0),
        paidOrders: Number(summary?.paid_orders ?? 0),
        processingOrders: Number(summary?.processing_orders ?? 0),
        shippedOrders: Number(summary?.shipped_orders ?? 0),
        completedOrders: Number(summary?.completed_orders ?? 0),
      },
      lowStock: lowStockRes.results,
      recentOrders: recentOrdersRes.results,
      salesByDay: salesByDayRes.results,
      chipStatus: {
        configured: chip.configured,
        testMode: chip.testMode,
        apiBaseUrl: chip.apiBaseUrl,
        webhookSecretConfigured: Boolean(chip.webhookSecret),
      },
    });
  }

  // --- ORDERS ---

  if (route === '/orders' && method === 'GET') {
    const denied = checkRoles(admin, ['order_manager']);
    if (denied) return denied;

    const search = (url.searchParams.get('search') || '').trim();
    const status = (url.searchParams.get('status') || '').trim();
    const paymentStatus = (url.searchParams.get('paymentStatus') || '').trim();
    const dateFrom = (url.searchParams.get('dateFrom') || '').trim();
    const dateTo = (url.searchParams.get('dateTo') || '').trim();

    const clauses = ['1=1'];
    const bindings: unknown[] = [];

    if (search) {
      clauses.push('(order_number LIKE ? OR customer_name LIKE ? OR customer_email LIKE ?)');
      const pat = `%${search}%`;
      bindings.push(pat, pat, pat);
    }
    if (status) {
      clauses.push('order_status = ?');
      bindings.push(status);
    }
    if (paymentStatus) {
      clauses.push('payment_status = ?');
      bindings.push(paymentStatus);
    }
    if (dateFrom) {
      clauses.push('substr(created_at, 1, 10) >= ?');
      bindings.push(dateFrom);
    }
    if (dateTo) {
      clauses.push('substr(created_at, 1, 10) <= ?');
      bindings.push(dateTo);
    }

    const res = await db
      .prepare(`SELECT * FROM orders WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`)
      .bind(...bindings)
      .all();
    return json({ orders: res.results });
  }

  if (route === '/orders/export.csv' && method === 'GET') {
    const denied = checkRoles(admin, ['order_manager']);
    if (denied) return denied;

    const rowsRes = await db
      .prepare(
        'SELECT order_number, customer_name, customer_email, customer_phone, subtotal, shipping_fee, discount_amount, total_amount, currency, order_status, payment_status, tracking_number, courier_name, created_at FROM orders ORDER BY created_at DESC'
      )
      .all<Record<string, unknown>>();
    const headers = [
      'Order Number',
      'Customer',
      'Email',
      'Phone',
      'Subtotal (MYR)',
      'Shipping (MYR)',
      'Discount (MYR)',
      'Total (MYR)',
      'Currency',
      'Order Status',
      'Payment Status',
      'Tracking Number',
      'Courier',
      'Created At',
    ];
    const lines = [
      headers.map(csvEscape).join(','),
      ...rowsRes.results.map((r) =>
        [
          r.order_number,
          r.customer_name,
          r.customer_email,
          r.customer_phone,
          (Number(r.subtotal) / 100).toFixed(2),
          (Number(r.shipping_fee) / 100).toFixed(2),
          (Number(r.discount_amount) / 100).toFixed(2),
          (Number(r.total_amount) / 100).toFixed(2),
          r.currency,
          r.order_status,
          r.payment_status,
          r.tracking_number,
          r.courier_name,
          r.created_at,
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    return new Response(lines.join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="warrathmc-orders.csv"',
      },
    });
  }

  if (segments[0] === 'orders' && segments.length === 2 && method === 'GET') {
    const denied = checkRoles(admin, ['order_manager']);
    if (denied) return denied;
    const orderId = parsePositiveInt(segments[1]);
    if (!orderId) return json({ error: 'Order not found.' }, 404);

    const order = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    if (!order) return json({ error: 'Order not found.' }, 404);

    const [itemsRes, paymentsRes, historyRes] = await Promise.all([
      db.prepare('SELECT * FROM order_items WHERE order_id = ?').bind(orderId).all(),
      db
        .prepare(
          'SELECT id, provider, provider_purchase_id, payment_reference, amount, currency, payment_status, paid_at, created_at FROM payments WHERE order_id = ?'
        )
        .bind(orderId)
        .all(),
      db
        .prepare(
          `SELECT h.*, a.name AS admin_name
           FROM order_status_history h
           LEFT JOIN administrators a ON a.id = h.administrator_id
           WHERE h.order_id = ?
           ORDER BY h.created_at ASC`
        )
        .bind(orderId)
        .all(),
    ]);
    return json({ order, items: itemsRes.results, payments: paymentsRes.results, history: historyRes.results });
  }

  if (segments[0] === 'orders' && segments[2] === 'status' && segments.length === 3 && method === 'PATCH') {
    const denied = checkRoles(admin, ['order_manager']);
    if (denied) return denied;
    const orderId = parsePositiveInt(segments[1]);
    if (!orderId) return json({ error: 'Order not found.' }, 404);

    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid status update.' }, 400);
    const orderStatus = String(body.orderStatus || '');
    if (!ALLOWED_ORDER_STATUSES.has(orderStatus)) {
      return json({ error: 'Invalid status update.' }, 400);
    }

    const order = await db
      .prepare('SELECT * FROM orders WHERE id = ?')
      .bind(orderId)
      .first<{
        id: number;
        order_number: string;
        order_status: string;
        payment_status: string;
        tracking_number: string;
        courier_name: string;
        internal_note: string;
      }>();
    if (!order) return json({ error: 'Order not found.' }, 404);

    if (orderStatus === 'paid' && order.payment_status !== 'paid') {
      return json(
        {
          error:
            'Cannot manually transition an unpaid order to Paid. Payment status is updated exclusively after server-side CHIP verification.',
        },
        400
      );
    }
    if (!canTransitionOrderStatus(order.order_status, orderStatus)) {
      return json({ error: `Invalid status transition from "${order.order_status}" to "${orderStatus}".` }, 400);
    }

    const trackingNumber =
      body.trackingNumber !== undefined ? String(body.trackingNumber).slice(0, 120) : order.tracking_number;
    const courierName = body.courierName !== undefined ? String(body.courierName).slice(0, 120) : order.courier_name;
    const internalNote =
      body.internalNote !== undefined ? String(body.internalNote).slice(0, 1000) : order.internal_note;
    const historyNote = body.historyNote !== undefined ? String(body.historyNote).slice(0, 500) : '';

    const stmts = [
      db
        .prepare(
          `UPDATE orders
           SET order_status = ?, tracking_number = ?, courier_name = ?, internal_note = ?, updated_at = datetime('now')
           WHERE id = ?`
        )
        .bind(orderStatus, trackingNumber, courierName, internalNote, orderId),
    ];

    if (orderStatus !== order.order_status || historyNote) {
      stmts.push(
        db
          .prepare(
            `INSERT INTO order_status_history (order_id, previous_status, new_status, administrator_id, notes)
             VALUES (?, ?, ?, ?, ?)`
          )
          .bind(orderId, order.order_status, orderStatus, admin.id, historyNote)
      );
    }

    if (orderStatus === 'cancelled' && order.payment_status === 'pending') {
      const itemsRes = await db
        .prepare('SELECT variant_id, quantity FROM order_items WHERE order_id = ?')
        .bind(orderId)
        .all<{ variant_id: number | null; quantity: number }>();
      for (const item of itemsRes.results) {
        if (!item.variant_id) continue;
        stmts.push(
          db
            .prepare(
              "UPDATE product_variants SET reserved_quantity = MAX(0, reserved_quantity - ?), updated_at = datetime('now') WHERE id = ?"
            )
            .bind(item.quantity, item.variant_id),
          db
            .prepare(
              `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason, administrator_id)
               VALUES (?, 'release', ?, 'order', ?, 'Order cancelled by administrator', ?)`
            )
            .bind(item.variant_id, item.quantity, order.order_number, admin.id)
        );
      }
    }

    await db.batch(stmts);
    await logAudit(db, admin.id, 'order.status_updated', 'order', orderId, {
      from: order.order_status,
      to: orderStatus,
    });
    const updated = await db.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
    return json({ order: updated });
  }

  if (segments[0] === 'orders' && segments[2] === 'simulate-chip-webhook' && segments.length === 3 && method === 'POST') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const chip = getChipConfig(env);
    if (!chip.testMode) {
      return json({ error: 'Test webhook simulation is disabled in production mode.' }, 403);
    }
    const orderId = parsePositiveInt(segments[1]);
    if (!orderId) return json({ error: 'Order not found.' }, 404);
    const body = await readJson(request);
    const status = String(body?.status || 'paid');
    if (!['paid', 'failed', 'refunded'].includes(status)) {
      return json({ error: 'Status must be paid, failed, or refunded.' }, 400);
    }

    const payment = await db
      .prepare('SELECT provider_purchase_id, amount, currency FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1')
      .bind(orderId)
      .first<{ provider_purchase_id: string; amount: number; currency: string }>();
    if (!payment || !payment.provider_purchase_id) {
      return json({ error: 'No payment record found for this order.' }, 404);
    }

    const eventId = `sandbox_evt_${payment.provider_purchase_id}_${status}`;
    const result = await processChipPaymentEvent(db, {
      eventId,
      purchaseId: payment.provider_purchase_id,
      eventType: `purchase.${status}`,
      status,
      amountSen: payment.amount,
      currency: payment.currency,
      rawBody: JSON.stringify({ eventId, purchaseId: payment.provider_purchase_id, status }),
    });
    await logAudit(db, admin.id, 'payment.sandbox_webhook', 'order', orderId, { status, result });
    return json({ result });
  }

  // --- MEDIA UPLOAD (R2) ---

  if (route === '/media/upload' && method === 'POST') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return json({ error: 'Invalid upload request.' }, 400);
    }
    const file = form.get('file');
    if (!(file instanceof File)) {
      return json({ error: 'No image file provided.' }, 400);
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return json({ error: 'Image must be 5 MB or smaller.' }, 400);
    }
    const buf = new Uint8Array(await file.arrayBuffer());
    const detected = detectImageMime(buf);
    if (!detected) {
      return json({ error: 'Unsupported or invalid image file. Only JPEG, PNG, and WebP are permitted.' }, 400);
    }
    const key = `wmc-${crypto.randomUUID()}.${detected.ext}`;
    await env.PRODUCT_IMAGES.put(key, buf, {
      httpMetadata: { contentType: detected.mime },
    });
    await logAudit(db, admin.id, 'media.uploaded', 'media', key, { mime: detected.mime, size: file.size });
    return json({ objectKey: `/api/media/${key}`, mime: detected.mime, size: file.size }, 201);
  }

  // --- PRODUCTS ---

  if (route === '/products' && method === 'GET') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;

    const res = await db
      .prepare(
        `SELECT p.*, c.name AS category_name,
          (SELECT r2_object_key FROM product_images WHERE product_id = p.id ORDER BY sort_order ASC, id ASC LIMIT 1) AS primary_image,
          (SELECT COALESCE(SUM(stock_quantity - reserved_quantity), 0) FROM product_variants WHERE product_id = p.id AND is_active = 1) AS available_stock,
          (SELECT COUNT(*) FROM product_variants WHERE product_id = p.id) AS variant_count
         FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         ORDER BY p.updated_at DESC, p.id DESC`
      )
      .all();
    return json({ products: res.results });
  }

  if (segments[0] === 'products' && segments.length === 2 && method === 'GET') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const id = parsePositiveInt(segments[1]);
    if (!id) return json({ error: 'Product not found.' }, 404);

    const product = await db.prepare('SELECT * FROM products WHERE id = ?').bind(id).first();
    if (!product) return json({ error: 'Product not found.' }, 404);
    const [imagesRes, variantsRes] = await Promise.all([
      db.prepare('SELECT * FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC').bind(id).all(),
      db.prepare('SELECT * FROM product_variants WHERE product_id = ? ORDER BY id ASC').bind(id).all(),
    ]);
    return json({ product, images: imagesRes.results, variants: variantsRes.results });
  }

  if (route === '/products' && method === 'POST') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid product data.' }, 400);

    const name = String(body.name || '').trim();
    const sku = String(body.sku || '').trim();
    const basePrice = Number(body.basePrice);
    const salePrice = body.salePrice === null || body.salePrice === undefined ? null : Number(body.salePrice);
    const status = body.status ? String(body.status) : 'draft';

    if (name.length < 2 || name.length > 180) return json({ error: 'Product name must be 2–180 characters.' }, 400);
    if (sku.length < 2 || sku.length > 80) return json({ error: 'Product SKU must be 2–80 characters.' }, 400);
    if (!Number.isInteger(basePrice) || basePrice < 0) return json({ error: 'Invalid base price.' }, 400);
    if (salePrice !== null && (!Number.isInteger(salePrice) || salePrice < 0)) return json({ error: 'Invalid sale price.' }, 400);
    if (!ALLOWED_PRODUCT_STATUSES.has(status)) return json({ error: 'Invalid product status.' }, 400);

    const categoryId = body.categoryId === null || body.categoryId === undefined ? null : Number(body.categoryId);
    const slug = slugify(String(body.slug || name)) || `product-${Date.now()}`;
    const shortDescription = String(body.shortDescription || '').slice(0, 400);
    const description = String(body.description || '').slice(0, 5000);
    const isFeatured = body.isFeatured ? 1 : 0;
    const isBestSeller = body.isBestSeller ? 1 : 0;
    const isLimitedEdition = body.isLimitedEdition ? 1 : 0;

    try {
      const insert = await db
        .prepare(
          `INSERT INTO products (category_id, name, slug, sku, short_description, description, base_price, sale_price, status, is_featured, is_best_seller, is_limited_edition)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(categoryId, name, slug, sku, shortDescription, description, basePrice, salePrice, status, isFeatured, isBestSeller, isLimitedEdition)
        .run();
      const newId = Number(insert.meta.last_row_id);
      const stmts = [];

      if (Array.isArray(body.images)) {
        body.images.forEach((rawImg, idx) => {
          const img = rawImg as { objectKey?: unknown; altText?: unknown };
          const safeKey = sanitizeUrl(String(img.objectKey || ''));
          if (safeKey) {
            stmts.push(
              db
                .prepare('INSERT INTO product_images (product_id, r2_object_key, alt_text, sort_order) VALUES (?, ?, ?, ?)')
                .bind(newId, safeKey, String(img.altText || name).slice(0, 250), idx)
            );
          }
        });
      }

      const rawVariants = Array.isArray(body.variants) && body.variants.length > 0
        ? body.variants
        : [{ sku: `${sku}-OS`, size: 'One Size', colour: 'Black', priceOverride: null, stockQuantity: 0, isActive: true }];

      for (const rawV of rawVariants) {
        const v = rawV as Record<string, unknown>;
        const vSku = String(v.sku || '').trim();
        const vSize = String(v.size || '').trim();
        const vColour = String(v.colour || '').trim();
        const vPrice = v.priceOverride === null || v.priceOverride === undefined ? null : Number(v.priceOverride);
        const vStock = Math.max(0, Math.floor(Number(v.stockQuantity ?? 0)));
        const vActive = v.isActive === false ? 0 : 1;
        if (vSku.length < 2 || !vSize || !vColour) continue;
        stmts.push(
          db
            .prepare(
              `INSERT INTO product_variants (product_id, sku, size, colour, price_override, stock_quantity, reserved_quantity, is_active)
               VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
            )
            .bind(newId, vSku, vSize, vColour, vPrice, vStock, vActive)
        );
      }

      if (stmts.length > 0) await db.batch(stmts);
      await logAudit(db, admin.id, 'product.created', 'product', newId, { name, sku });
      return json({ id: newId, slug }, 201);
    } catch (err) {
      return json(
        { error: (err as Error).message.includes('UNIQUE') ? 'Product slug or SKU already exists.' : 'Failed to create product.' },
        409
      );
    }
  }

  if (segments[0] === 'products' && segments.length === 2 && method === 'PATCH') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const productId = parsePositiveInt(segments[1]);
    if (!productId) return json({ error: 'Product not found.' }, 404);
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid product update.' }, 400);

    const existing = await db
      .prepare('SELECT * FROM products WHERE id = ?')
      .bind(productId)
      .first<Record<string, unknown>>();
    if (!existing) return json({ error: 'Product not found.' }, 404);

    if (body.status !== undefined && !ALLOWED_PRODUCT_STATUSES.has(String(body.status))) {
      return json({ error: 'Invalid product status.' }, 400);
    }

    try {
      const stmts = [
        db
          .prepare(
            `UPDATE products
             SET category_id = ?, name = ?, slug = ?, sku = ?, short_description = ?, description = ?,
                 base_price = ?, sale_price = ?, status = ?, is_featured = ?, is_best_seller = ?, is_limited_edition = ?,
                 updated_at = datetime('now')
             WHERE id = ?`
          )
          .bind(
            body.categoryId !== undefined ? (body.categoryId === null ? null : Number(body.categoryId)) : (existing.category_id as number | null),
            body.name !== undefined ? String(body.name).trim() : (existing.name as string),
            body.slug !== undefined ? slugify(String(body.slug)) : (existing.slug as string),
            body.sku !== undefined ? String(body.sku).trim() : (existing.sku as string),
            body.shortDescription !== undefined ? String(body.shortDescription).slice(0, 400) : (existing.short_description as string),
            body.description !== undefined ? String(body.description).slice(0, 5000) : (existing.description as string),
            body.basePrice !== undefined ? Number(body.basePrice) : (existing.base_price as number),
            body.salePrice !== undefined ? (body.salePrice === null ? null : Number(body.salePrice)) : (existing.sale_price as number | null),
            body.status !== undefined ? String(body.status) : (existing.status as string),
            body.isFeatured !== undefined ? (body.isFeatured ? 1 : 0) : (existing.is_featured as number),
            body.isBestSeller !== undefined ? (body.isBestSeller ? 1 : 0) : (existing.is_best_seller as number),
            body.isLimitedEdition !== undefined ? (body.isLimitedEdition ? 1 : 0) : (existing.is_limited_edition as number),
            productId
          ),
      ];

      if (Array.isArray(body.images)) {
        stmts.push(db.prepare('DELETE FROM product_images WHERE product_id = ?').bind(productId));
        body.images.forEach((rawImg, idx) => {
          const img = rawImg as { objectKey?: unknown; altText?: unknown };
          const safeKey = sanitizeUrl(String(img.objectKey || ''));
          if (safeKey) {
            stmts.push(
              db
                .prepare('INSERT INTO product_images (product_id, r2_object_key, alt_text, sort_order) VALUES (?, ?, ?, ?)')
                .bind(productId, safeKey, String(img.altText || '').slice(0, 250), idx)
            );
          }
        });
      }

      if (Array.isArray(body.variants)) {
        for (const rawV of body.variants) {
          const v = rawV as Record<string, unknown>;
          const vId = v.id ? Number(v.id) : null;
          const vSku = String(v.sku || '').trim();
          const vSize = String(v.size || '').trim();
          const vColour = String(v.colour || '').trim();
          const vPrice = v.priceOverride === null || v.priceOverride === undefined ? null : Number(v.priceOverride);
          const vStock = Math.max(0, Math.floor(Number(v.stockQuantity ?? 0)));
          const vActive = v.isActive === false ? 0 : 1;
          if (!vSku || !vSize || !vColour) continue;
          if (vId && Number.isInteger(vId) && vId > 0) {
            stmts.push(
              db
                .prepare(
                  `UPDATE product_variants
                   SET sku = ?, size = ?, colour = ?, price_override = ?, stock_quantity = ?, is_active = ?, updated_at = datetime('now')
                   WHERE id = ? AND product_id = ?`
                )
                .bind(vSku, vSize, vColour, vPrice, vStock, vActive, vId, productId)
            );
          } else {
            stmts.push(
              db
                .prepare(
                  `INSERT INTO product_variants (product_id, sku, size, colour, price_override, stock_quantity, reserved_quantity, is_active)
                   VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
                )
                .bind(productId, vSku, vSize, vColour, vPrice, vStock, vActive)
            );
          }
        }
      }

      await db.batch(stmts);
      await logAudit(db, admin.id, 'product.updated', 'product', productId);
      return json({ ok: true });
    } catch (err) {
      return json(
        { error: (err as Error).message.includes('UNIQUE') ? 'Slug or SKU already exists.' : 'Failed to update product.' },
        409
      );
    }
  }

  if (segments[0] === 'products' && segments[2] === 'duplicate' && segments.length === 3 && method === 'POST') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const productId = parsePositiveInt(segments[1]);
    if (!productId) return json({ error: 'Product not found.' }, 404);

    const existing = await db
      .prepare('SELECT * FROM products WHERE id = ?')
      .bind(productId)
      .first<Record<string, unknown>>();
    if (!existing) return json({ error: 'Product not found.' }, 404);

    const suffix = crypto.randomUUID().slice(0, 4).toUpperCase();
    const insert = await db
      .prepare(
        `INSERT INTO products (category_id, name, slug, sku, short_description, description, base_price, sale_price, status, is_featured, is_best_seller, is_limited_edition)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', 0, 0, ?)`
      )
      .bind(
        (existing.category_id as number | null) ?? null,
        `${existing.name} (Copy)`,
        `${existing.slug}-copy-${suffix.toLowerCase()}`,
        `${existing.sku}-${suffix}`,
        String(existing.short_description || ''),
        String(existing.description || ''),
        Number(existing.base_price),
        existing.sale_price !== null ? Number(existing.sale_price) : null,
        Number(existing.is_limited_edition || 0)
      )
      .run();
    const newId = Number(insert.meta.last_row_id);
    const imagesRes = await db
      .prepare('SELECT r2_object_key, alt_text, sort_order FROM product_images WHERE product_id = ?')
      .bind(productId)
      .all<{ r2_object_key: string; alt_text: string; sort_order: number }>();
    if (imagesRes.results.length > 0) {
      await db.batch(
        imagesRes.results.map((img) =>
          db
            .prepare('INSERT INTO product_images (product_id, r2_object_key, alt_text, sort_order) VALUES (?, ?, ?, ?)')
            .bind(newId, img.r2_object_key, img.alt_text, img.sort_order)
        )
      );
    }
    await logAudit(db, admin.id, 'product.duplicated', 'product', newId, { sourceId: productId });
    return json({ id: newId }, 201);
  }

  if (segments[0] === 'products' && segments.length === 2 && method === 'DELETE') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const productId = parsePositiveInt(segments[1]);
    if (!productId) return json({ error: 'Product not found.' }, 404);
    await db.prepare('DELETE FROM products WHERE id = ?').bind(productId).run();
    await logAudit(db, admin.id, 'product.deleted', 'product', productId);
    return json({ ok: true });
  }

  // --- CATEGORIES ---

  if (route === '/categories' && method === 'GET') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const res = await db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
         FROM categories c
         ORDER BY c.sort_order ASC, c.id ASC`
      )
      .all();
    return json({ categories: res.results });
  }

  if (route === '/categories' && method === 'POST') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid category data.' }, 400);
    const name = String(body.name || '').trim();
    if (name.length < 2 || name.length > 120) return json({ error: 'Category name must be 2–120 characters.' }, 400);
    const slug = slugify(String(body.slug || name));
    const description = String(body.description || '').slice(0, 400);
    const imageKey = sanitizeUrl(String(body.imageKey || '').slice(0, 500));
    const sortOrder = Math.floor(Number(body.sortOrder ?? 0));
    const isActive = body.isActive === false ? 0 : 1;

    try {
      const insert = await db
        .prepare(
          `INSERT INTO categories (name, slug, description, image_key, sort_order, is_active)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
        .bind(name, slug, description, imageKey, sortOrder, isActive)
        .run();
      await logAudit(db, admin.id, 'category.created', 'category', insert.meta.last_row_id, { name });
      return json({ id: Number(insert.meta.last_row_id), slug }, 201);
    } catch {
      return json({ error: 'Category slug already exists.' }, 409);
    }
  }

  if (segments[0] === 'categories' && segments.length === 2 && method === 'PATCH') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const id = parsePositiveInt(segments[1]);
    if (!id) return json({ error: 'Category not found.' }, 404);
    const existing = await db.prepare('SELECT * FROM categories WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existing) return json({ error: 'Category not found.' }, 404);
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid category update.' }, 400);

    await db
      .prepare(
        `UPDATE categories
         SET name = ?, slug = ?, description = ?, image_key = ?, sort_order = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        body.name !== undefined ? String(body.name).trim() : (existing.name as string),
        body.slug !== undefined ? slugify(String(body.slug)) : (existing.slug as string),
        body.description !== undefined ? String(body.description).slice(0, 400) : (existing.description as string),
        body.imageKey !== undefined ? sanitizeUrl(String(body.imageKey).slice(0, 500)) : (existing.image_key as string),
        body.sortOrder !== undefined ? Math.floor(Number(body.sortOrder)) : Number(existing.sort_order),
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.is_active),
        id
      )
      .run();
    await logAudit(db, admin.id, 'category.updated', 'category', id);
    return json({ ok: true });
  }

  if (segments[0] === 'categories' && segments.length === 2 && method === 'DELETE') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const id = parsePositiveInt(segments[1]);
    if (!id) return json({ error: 'Category not found.' }, 404);
    await db.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
    await logAudit(db, admin.id, 'category.deleted', 'category', id);
    return json({ ok: true });
  }

  // --- INVENTORY ---

  if (route === '/inventory' && method === 'GET') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const [variantsRes, movementsRes] = await Promise.all([
      db
        .prepare(
          `SELECT v.*, p.name AS product_name, p.slug AS product_slug, p.status AS product_status
           FROM product_variants v
           INNER JOIN products p ON p.id = v.product_id
           ORDER BY (v.stock_quantity - v.reserved_quantity) ASC, p.name ASC`
        )
        .all(),
      db
        .prepare(
          `SELECT m.*, v.sku, p.name AS product_name, a.name AS admin_name
           FROM inventory_movements m
           INNER JOIN product_variants v ON v.id = m.variant_id
           INNER JOIN products p ON p.id = v.product_id
           LEFT JOIN administrators a ON a.id = m.administrator_id
           ORDER BY m.created_at DESC
           LIMIT 60`
        )
        .all(),
    ]);
    return json({ variants: variantsRes.results, movements: movementsRes.results });
  }

  if (route === '/inventory/adjust' && method === 'POST') {
    const denied = checkRoles(admin, ['product_manager']);
    if (denied) return denied;
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid stock adjustment.' }, 400);
    const variantId = Number(body.variantId);
    const quantityDelta = Number(body.quantityDelta);
    const movementType = String(body.movementType || '');
    const reason = String(body.reason || '').trim().slice(0, 250);

    if (!Number.isInteger(variantId) || variantId <= 0) return json({ error: 'Invalid variant.' }, 400);
    if (!Number.isInteger(quantityDelta) || quantityDelta === 0) return json({ error: 'Adjustment cannot be zero.' }, 400);
    if (!ALLOWED_MOVEMENT_TYPES.has(movementType)) return json({ error: 'Invalid movement type.' }, 400);
    if (reason.length < 2) return json({ error: 'Please provide a reason.' }, 400);

    const variant = await db
      .prepare('SELECT id, stock_quantity, reserved_quantity, sku FROM product_variants WHERE id = ?')
      .bind(variantId)
      .first<{ id: number; stock_quantity: number; reserved_quantity: number; sku: string }>();
    if (!variant) return json({ error: 'Variant not found.' }, 404);

    const upd = await db
      .prepare(
        `UPDATE product_variants
         SET stock_quantity = stock_quantity + ?, updated_at = datetime('now')
         WHERE id = ? AND (stock_quantity + ?) >= reserved_quantity`
      )
      .bind(quantityDelta, variantId, quantityDelta)
      .run();
    if ((upd.meta?.changes ?? 0) !== 1) {
      return json({ error: 'Stock cannot drop below currently reserved quantity.' }, 400);
    }
    const nextQty = variant.stock_quantity + quantityDelta;
    await db
      .prepare(
        `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason, administrator_id)
         VALUES (?, ?, ?, 'manual', ?, ?, ?)`
      )
      .bind(variantId, movementType, quantityDelta, variant.sku, reason, admin.id)
      .run();
    await logAudit(db, admin.id, 'inventory.adjusted', 'variant', variantId, { delta: quantityDelta, reason });
    return json({ variantId, stockQuantity: nextQty });
  }

  // --- CUSTOMERS ---

  if (route === '/customers' && method === 'GET') {
    const denied = checkRoles(admin, ['order_manager']);
    if (denied) return denied;
    const search = (url.searchParams.get('search') || '').trim();
    const bindings: unknown[] = [];
    let where = '';
    if (search) {
      where = 'WHERE c.full_name LIKE ? OR c.email LIKE ?';
      bindings.push(`%${search}%`, `%${search}%`);
    }
    const res = await db
      .prepare(
        `SELECT c.*,
          COUNT(o.id) AS total_orders,
          COALESCE(SUM(CASE WHEN o.payment_status = 'paid' THEN o.total_amount ELSE 0 END), 0) AS total_spent
         FROM customers c
         LEFT JOIN orders o ON o.customer_id = c.id
         ${where}
         GROUP BY c.id
         ORDER BY c.updated_at DESC
         LIMIT 200`
      )
      .bind(...bindings)
      .all();
    return json({ customers: res.results });
  }

  if (segments[0] === 'customers' && segments.length === 2 && method === 'GET') {
    const denied = checkRoles(admin, ['order_manager']);
    if (denied) return denied;
    const id = parsePositiveInt(segments[1]);
    if (!id) return json({ error: 'Customer not found.' }, 404);
    const customer = await db.prepare('SELECT * FROM customers WHERE id = ?').bind(id).first();
    if (!customer) return json({ error: 'Customer not found.' }, 404);
    const ordersRes = await db
      .prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC')
      .bind(id)
      .all();
    return json({ customer, orders: ordersRes.results });
  }

  // --- DISCOUNTS ---

  if (route === '/discounts' && method === 'GET') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const res = await db.prepare('SELECT * FROM discount_codes ORDER BY created_at DESC').all();
    return json({ discounts: res.results });
  }

  if (route === '/discounts' && method === 'POST') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid discount code.' }, 400);
    const code = String(body.code || '').trim().toUpperCase();
    const discountType = String(body.discountType || '');
    const discountValue = Number(body.discountValue);
    const minimumOrderAmount = Math.max(0, Math.floor(Number(body.minimumOrderAmount ?? 0)));
    const maximumDiscount = body.maximumDiscount === null || body.maximumDiscount === undefined ? null : Math.max(0, Math.floor(Number(body.maximumDiscount)));
    const usageLimit = body.usageLimit === null || body.usageLimit === undefined ? null : Math.floor(Number(body.usageLimit));
    const expiresAt = body.expiresAt ? String(body.expiresAt) : null;
    const isActive = body.isActive === false ? 0 : 1;

    if (code.length < 3 || code.length > 40) return json({ error: 'Code must be 3–40 characters.' }, 400);
    if (!ALLOWED_DISCOUNT_TYPES.has(discountType)) return json({ error: 'Invalid discount type.' }, 400);
    if (!Number.isInteger(discountValue) || discountValue < 0) return json({ error: 'Invalid discount value.' }, 400);
    if (usageLimit !== null && usageLimit <= 0) return json({ error: 'Usage limit must be positive.' }, 400);

    try {
      const insert = await db
        .prepare(
          `INSERT INTO discount_codes (code, discount_type, discount_value, minimum_order_amount, maximum_discount, usage_limit, expires_at, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(code, discountType, discountValue, minimumOrderAmount, maximumDiscount, usageLimit, expiresAt, isActive)
        .run();
      await logAudit(db, admin.id, 'discount.created', 'discount', insert.meta.last_row_id, { code });
      return json({ id: Number(insert.meta.last_row_id), code }, 201);
    } catch {
      return json({ error: 'Discount code already exists.' }, 409);
    }
  }

  if (segments[0] === 'discounts' && segments.length === 2 && method === 'PATCH') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const id = parsePositiveInt(segments[1]);
    if (!id) return json({ error: 'Discount code not found.' }, 404);
    const body = await readJson(request);
    const isActive = body?.isActive ? 1 : 0;
    await db.prepare('UPDATE discount_codes SET is_active = ? WHERE id = ?').bind(isActive, id).run();
    await logAudit(db, admin.id, 'discount.toggled', 'discount', id, { isActive });
    return json({ ok: true });
  }

  // --- SETTINGS & SHIPPING ZONES ---

  if (route === '/settings' && method === 'GET') {
    const [settingsRes, zonesRes, txRes, msgRes, subRes] = await Promise.all([
      db.prepare('SELECT setting_key, setting_value FROM store_settings').all<{ setting_key: string; setting_value: string }>(),
      db.prepare('SELECT * FROM shipping_zones ORDER BY id ASC').all(),
      db
        .prepare(
          `SELECT p.id, p.provider, p.provider_purchase_id, p.payment_reference, p.amount, p.currency, p.payment_status, p.paid_at, p.created_at, o.order_number
           FROM payments p
           INNER JOIN orders o ON o.id = p.order_id
           ORDER BY p.created_at DESC
           LIMIT 50`
        )
        .all(),
      db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 50').all(),
      db.prepare('SELECT * FROM newsletter_subscribers ORDER BY created_at DESC LIMIT 100').all(),
    ]);
    const settings: Record<string, string> = {};
    for (const r of settingsRes.results) settings[r.setting_key] = r.setting_value;
    const chip = getChipConfig(env);
    return json({
      settings,
      shippingZones: zonesRes.results,
      chipStatus: {
        configured: chip.configured,
        testMode: chip.testMode,
        apiBaseUrl: chip.apiBaseUrl,
        webhookSecretConfigured: Boolean(chip.webhookSecret),
      },
      transactions: txRes.results,
      messages: msgRes.results,
      subscribers: subRes.results,
    });
  }

  if (route === '/settings' && method === 'PATCH') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const body = await readJson(request);
    const input = (body?.settings && typeof body.settings === 'object' ? body.settings : body) as Record<string, unknown> | null;
    if (!input || Array.isArray(input)) return json({ error: 'Invalid settings payload.' }, 400);

    const stmts = [];
    for (const [key, value] of Object.entries(input)) {
      if (!ALLOWED_SETTING_KEYS.has(key) || typeof value !== 'string') continue;
      const trimmed = value.slice(0, 5000);
      const cleanValue = key.endsWith('_url') ? sanitizeUrl(trimmed) : trimmed;
      stmts.push(
        db
          .prepare(
            `INSERT INTO store_settings (setting_key, setting_value, updated_at)
             VALUES (?, ?, datetime('now'))
             ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value, updated_at = datetime('now')`
          )
          .bind(key, cleanValue)
      );
    }
    if (stmts.length > 0) await db.batch(stmts);
    await logAudit(db, admin.id, 'settings.updated', 'settings', 'store_settings');
    return json({ ok: true });
  }

  if (route === '/shipping-zones' && method === 'POST') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid shipping zone.' }, 400);
    const name = String(body.name || '').trim();
    const countries = String(body.countries || 'Malaysia').trim();
    const states = String(body.states || '*').trim();
    const shippingFee = Number(body.shippingFee);
    const freeShippingThreshold =
      body.freeShippingThreshold === null || body.freeShippingThreshold === undefined
        ? null
        : Math.max(0, Math.floor(Number(body.freeShippingThreshold)));
    const deliveryNote = String(body.deliveryNote || '').slice(0, 300);
    const isActive = body.isActive === false ? 0 : 1;

    if (name.length < 2 || name.length > 120) return json({ error: 'Invalid zone name.' }, 400);
    if (!Number.isInteger(shippingFee) || shippingFee < 0) return json({ error: 'Invalid shipping fee.' }, 400);

    const insert = await db
      .prepare(
        `INSERT INTO shipping_zones (name, countries, states, shipping_fee, free_shipping_threshold, delivery_note, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(name, countries, states, shippingFee, freeShippingThreshold, deliveryNote, isActive)
      .run();
    await logAudit(db, admin.id, 'shipping_zone.created', 'shipping_zone', insert.meta.last_row_id);
    return json({ id: Number(insert.meta.last_row_id) }, 201);
  }

  if (segments[0] === 'shipping-zones' && segments.length === 2 && method === 'PATCH') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const id = parsePositiveInt(segments[1]);
    if (!id) return json({ error: 'Shipping zone not found.' }, 404);
    const existing = await db.prepare('SELECT * FROM shipping_zones WHERE id = ?').bind(id).first<Record<string, unknown>>();
    if (!existing) return json({ error: 'Shipping zone not found.' }, 404);
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid shipping zone update.' }, 400);

    await db
      .prepare(
        `UPDATE shipping_zones
         SET name = ?, states = ?, shipping_fee = ?, free_shipping_threshold = ?, delivery_note = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
      .bind(
        body.name !== undefined ? String(body.name).trim() : (existing.name as string),
        body.states !== undefined ? String(body.states).trim() : (existing.states as string),
        body.shippingFee !== undefined ? Math.max(0, Math.floor(Number(body.shippingFee))) : Number(existing.shipping_fee),
        body.freeShippingThreshold !== undefined
          ? body.freeShippingThreshold === null
            ? null
            : Math.max(0, Math.floor(Number(body.freeShippingThreshold)))
          : (existing.free_shipping_threshold as number | null),
        body.deliveryNote !== undefined ? String(body.deliveryNote).slice(0, 300) : (existing.delivery_note as string),
        body.isActive !== undefined ? (body.isActive ? 1 : 0) : Number(existing.is_active),
        id
      )
      .run();
    await logAudit(db, admin.id, 'shipping_zone.updated', 'shipping_zone', id);
    return json({ ok: true });
  }

  // --- ADMIN USERS ---

  if (route === '/users' && method === 'GET') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const res = await db
      .prepare('SELECT id, name, email, role, is_active, last_login_at, created_at FROM administrators ORDER BY id ASC')
      .all();
    return json({ users: res.results });
  }

  if (route === '/users' && method === 'POST') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const body = await readJson(request);
    if (!body) return json({ error: 'Invalid administrator input.' }, 400);
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const role = String(body.role || '') as AdminRole;

    if (name.length < 2 || name.length > 120) return json({ error: 'Invalid name.' }, 400);
    if (!isValidEmail(email)) return json({ error: 'Invalid email address.' }, 400);
    if (password.length < 10 || password.length > 128) return json({ error: 'Password must be at least 10 characters.' }, 400);
    if (!ALLOWED_ADMIN_ROLES.has(role)) return json({ error: 'Invalid role.' }, 400);

    try {
      const insert = await db
        .prepare(
          `INSERT INTO administrators (name, email, password_hash, role, is_active)
           VALUES (?, ?, ?, ?, 1)`
        )
        .bind(name, email, hashPassword(password), role)
        .run();
      await logAudit(db, admin.id, 'admin_user.created', 'administrator', insert.meta.last_row_id, { email, role });
      return json({ id: Number(insert.meta.last_row_id) }, 201);
    } catch {
      return json({ error: 'An administrator with that email already exists.' }, 409);
    }
  }

  if (segments[0] === 'users' && segments.length === 2 && method === 'PATCH') {
    const denied = checkRoles(admin, ['super_admin']);
    if (denied) return denied;
    const id = parsePositiveInt(segments[1]);
    if (!id) return json({ error: 'Administrator not found.' }, 404);
    const body = await readJson(request);
    if (id === admin.id && body?.isActive === false) {
      return json({ error: 'You cannot deactivate your own active account.' }, 400);
    }
    const isActive = body?.isActive ? 1 : 0;
    const stmts = [
      db.prepare("UPDATE administrators SET is_active = ?, updated_at = datetime('now') WHERE id = ?").bind(isActive, id),
    ];
    if (!isActive) {
      stmts.push(db.prepare('DELETE FROM admin_sessions WHERE administrator_id = ?').bind(id));
    }
    await db.batch(stmts);
    await logAudit(db, admin.id, 'admin_user.updated', 'administrator', id, { isActive });
    return json({ ok: true });
  }

  return json({ error: 'Admin API endpoint not found.' }, 404);
}
