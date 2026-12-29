import type { PagesContext } from '../types';
import { createChipPurchase, getChipConfig } from '../_lib/chip';
import { generateOrderNumber, isValidEmail, validateCartItems } from '../_lib/commerce';

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  let raw: Record<string, unknown>;
  try {
    raw = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'Invalid checkout payload.' }, { status: 400 });
  }

  const customerName = String(raw.customerName || '').trim();
  const customerEmail = String(raw.customerEmail || '').trim().toLowerCase();
  const customerPhone = String(raw.customerPhone || '').trim();
  const addressLine1 = String(raw.addressLine1 || '').trim();
  const addressLine2 = String(raw.addressLine2 || '').trim().slice(0, 250);
  const city = String(raw.city || '').trim();
  const state = String(raw.state || '').trim();
  const postcode = String(raw.postcode || '').trim();
  const country = String(raw.country || 'Malaysia').trim().slice(0, 80) || 'Malaysia';
  const customerNote = String(raw.customerNote || '').trim().slice(0, 600);
  const discountCode = String(raw.discountCode || '').trim().slice(0, 50);

  if (customerName.length < 2 || customerName.length > 160) {
    return Response.json({ error: 'Please enter a valid full name.' }, { status: 400 });
  }
  if (!isValidEmail(customerEmail) || customerEmail.length > 180) {
    return Response.json({ error: 'Please enter a valid email address.' }, { status: 400 });
  }
  if (customerPhone.length < 7 || customerPhone.length > 40) {
    return Response.json({ error: 'Please enter a valid phone number.' }, { status: 400 });
  }
  if (addressLine1.length < 4 || addressLine1.length > 250 || city.length < 2 || state.length < 2 || postcode.length < 4) {
    return Response.json({ error: 'Please complete all required shipping address fields.' }, { status: 400 });
  }
  if (!Array.isArray(raw.items) || raw.items.length < 1 || raw.items.length > 50) {
    return Response.json({ error: 'Your cart is empty or invalid.' }, { status: 400 });
  }

  const items: Array<{ variantId: number; quantity: number }> = [];
  for (const entry of raw.items) {
    const it = entry as { variantId?: unknown; quantity?: unknown };
    const variantId = Number(it.variantId);
    const quantity = Number(it.quantity);
    if (!Number.isInteger(variantId) || variantId <= 0 || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      return Response.json({ error: 'Invalid cart item.' }, { status: 400 });
    }
    items.push({ variantId, quantity });
  }

  const validation = await validateCartItems(env.DB, items, state, discountCode);
  if (validation.lines.length === 0 || validation.errors.length > 0) {
    return Response.json(
      { error: validation.errors[0] || 'One or more cart items are unavailable.', details: validation.errors },
      { status: 400 }
    );
  }
  if (discountCode && !validation.discount.valid) {
    return Response.json({ error: validation.discount.message }, { status: 400 });
  }

  // Reserve stock atomically per variant; rollback previous reservations on conflict
  const reserved: Array<{ variantId: number; quantity: number }> = [];
  for (const line of validation.lines) {
    const res = await env.DB.prepare(
      `UPDATE product_variants
       SET reserved_quantity = reserved_quantity + ?, updated_at = datetime('now')
       WHERE id = ? AND is_active = 1 AND (stock_quantity - reserved_quantity) >= ?`
    )
      .bind(line.quantity, line.variantId, line.quantity)
      .run();

    if ((res.meta?.changes ?? 0) !== 1) {
      if (reserved.length > 0) {
        await env.DB.batch(
          reserved.map((r) =>
            env.DB.prepare(
              `UPDATE product_variants SET reserved_quantity = MAX(0, reserved_quantity - ?), updated_at = datetime('now') WHERE id = ?`
            ).bind(r.quantity, r.variantId)
          )
        );
      }
      return Response.json(
        { error: `Insufficient stock for ${line.productName} (${line.variantLabel}).` },
        { status: 409 }
      );
    }
    reserved.push({ variantId: line.variantId, quantity: line.quantity });
  }

  const orderNumber = generateOrderNumber();
  const shippingJson = JSON.stringify({
    addressLine1,
    addressLine2,
    city,
    state,
    postcode,
    country,
  });

  let orderId: number;
  try {
    let customer = await env.DB.prepare('SELECT id FROM customers WHERE email = ?')
      .bind(customerEmail)
      .first<{ id: number }>();

    if (!customer) {
      const cInsert = await env.DB.prepare('INSERT INTO customers (full_name, email, phone) VALUES (?, ?, ?)')
        .bind(customerName, customerEmail, customerPhone)
        .run();
      customer = { id: Number(cInsert.meta.last_row_id) };
    } else {
      await env.DB.prepare("UPDATE customers SET full_name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?")
        .bind(customerName, customerPhone, customer.id)
        .run();
    }

    await env.DB.prepare(
      `INSERT INTO addresses (customer_id, address_line_1, address_line_2, city, state, postcode, country)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(customer.id, addressLine1, addressLine2, city, state, postcode, country)
      .run();

    const oInsert = await env.DB.prepare(
      `INSERT INTO orders (order_number, customer_id, customer_name, customer_email, customer_phone,
                           shipping_address_json, subtotal, shipping_fee, discount_amount, discount_code,
                           total_amount, currency, order_status, payment_status, customer_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MYR', 'pending_payment', 'pending', ?)`
    )
      .bind(
        orderNumber,
        customer.id,
        customerName,
        customerEmail,
        customerPhone,
        shippingJson,
        validation.subtotal,
        validation.shippingFee,
        validation.discount.discountAmount,
        validation.discount.code,
        validation.totalAmount,
        customerNote
      )
      .run();
    orderId = Number(oInsert.meta.last_row_id);

    const stmts = [
      env.DB.prepare(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, notes)
         VALUES (?, NULL, 'pending_payment', 'Order created awaiting CHIP payment verification.')`
      ).bind(orderId),
    ];

    for (const line of validation.lines) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO order_items (order_id, product_id, variant_id, product_name_snapshot, sku_snapshot, variant_snapshot, unit_price, quantity, line_total)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(orderId, line.productId, line.variantId, line.productName, line.sku, line.variantLabel, line.unitPrice, line.quantity, line.lineTotal),
        env.DB.prepare(
          `INSERT INTO inventory_movements (variant_id, movement_type, quantity, reference_type, reference_id, reason)
           VALUES (?, 'reservation', ?, 'order', ?, 'Stock reserved at checkout')`
        ).bind(line.variantId, -line.quantity, orderNumber)
      );
    }

    if (validation.discount.code) {
      stmts.push(
        env.DB.prepare('UPDATE discount_codes SET usage_count = usage_count + 1 WHERE UPPER(code) = ?').bind(
          validation.discount.code.toUpperCase()
        )
      );
    }

    await env.DB.batch(stmts);
  } catch {
    if (reserved.length > 0) {
      await env.DB.batch(
        reserved.map((r) =>
          env.DB.prepare(
            `UPDATE product_variants SET reserved_quantity = MAX(0, reserved_quantity - ?), updated_at = datetime('now') WHERE id = ?`
          ).bind(r.quantity, r.variantId)
        )
      );
    }
    return Response.json({ error: 'Unable to create order.' }, { status: 500 });
  }

  const chip = getChipConfig(env);
  const origin = new URL(request.url).origin;
  const baseUrl = (env.APP_URL || origin).replace(/\/+$/, '');
  const successUrl = `${baseUrl}/order/success?order=${encodeURIComponent(orderNumber)}`;
  const failureUrl = `${baseUrl}/order/success?order=${encodeURIComponent(orderNumber)}&failed=1`;
  const callbackUrl = `${baseUrl}/api/webhooks/chip`;

  let purchaseId = `pending_${crypto.randomUUID()}`;
  let checkoutUrl = '';
  let chipConfigured = false;
  let paymentMessage = 'Order created in pending payment state. Configure CHIP_API_KEY and CHIP_BRAND_ID to redirect to live CHIP hosted checkout.';

  if (chip.configured) {
    chipConfigured = true;
    try {
      const chipItems = validation.lines.map((l) => ({
        name: `${l.productName} (${l.variantLabel})`,
        quantity: l.quantity,
        unitPriceSen: l.unitPrice,
      }));
      if (validation.shippingFee > 0) {
        chipItems.push({ name: 'Shipping', quantity: 1, unitPriceSen: validation.shippingFee });
      }
      if (validation.discount.discountAmount > 0) {
        chipItems.push({
          name: `Discount (${validation.discount.code})`,
          quantity: 1,
          unitPriceSen: -validation.discount.discountAmount,
        });
      }

      const purchase = await createChipPurchase(env, {
        orderNumber,
        customerEmail,
        customerName,
        customerPhone,
        amountSen: validation.totalAmount,
        currency: 'MYR',
        items: chipItems,
        successRedirectUrl: successUrl,
        failureRedirectUrl: failureUrl,
        callbackUrl,
      });
      purchaseId = purchase.id;
      checkoutUrl = purchase.checkoutUrl;
      paymentMessage = 'Redirecting to CHIP Collect hosted checkout.';
    } catch (err) {
      paymentMessage = (err as Error).message;
    }
  }

  await env.DB.prepare(
    `INSERT INTO payments (order_id, provider, provider_purchase_id, payment_reference, amount, currency, payment_status, checkout_url)
     VALUES (?, 'chip', ?, ?, ?, 'MYR', 'pending', ?)`
  )
    .bind(orderId, purchaseId, orderNumber, validation.totalAmount, checkoutUrl)
    .run();

  return Response.json(
    {
      orderNumber,
      totalAmount: validation.totalAmount,
      currency: 'MYR',
      paymentStatus: 'pending',
      orderStatus: 'pending_payment',
      chipConfigured,
      testMode: chip.testMode,
      checkoutUrl,
      successUrl,
      message: paymentMessage,
    },
    { status: 201 }
  );
}
