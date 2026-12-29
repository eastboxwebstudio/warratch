import type { Env } from '../types';

export interface ChipConfig {
  apiBaseUrl: string;
  apiKey: string;
  brandId: string;
  testMode: boolean;
  webhookSecret: string;
  configured: boolean;
}

export function getChipConfig(env: Env): ChipConfig {
  const apiBaseUrl = (env.CHIP_API_BASE_URL || 'https://gate.chip-in.asia/api/v1/').replace(/\/+$/, '') + '/';
  const apiKey = (env.CHIP_API_KEY || '').trim();
  const brandId = (env.CHIP_BRAND_ID || '').trim();
  const webhookSecret = (env.CHIP_WEBHOOK_SECRET || '').trim();
  const testMode = (env.CHIP_TEST_MODE ?? 'true').toLowerCase() !== 'false';

  return {
    apiBaseUrl,
    apiKey,
    brandId,
    testMode,
    webhookSecret,
    configured: Boolean(apiKey && brandId),
  };
}

export interface CreateChipPurchaseInput {
  orderNumber: string;
  customerEmail: string;
  customerName: string;
  customerPhone: string;
  amountSen: number;
  currency: string;
  items: Array<{ name: string; quantity: number; unitPriceSen: number }>;
  successRedirectUrl: string;
  failureRedirectUrl: string;
  callbackUrl: string;
}

export interface ChipPurchaseResult {
  id: string;
  checkoutUrl: string;
  status: string;
}

export async function createChipPurchase(env: Env, input: CreateChipPurchaseInput): Promise<ChipPurchaseResult> {
  const cfg = getChipConfig(env);
  if (!cfg.configured) {
    throw new Error('CHIP Collect credentials are not configured in environment variables.');
  }

  const payload = {
    brand_id: cfg.brandId,
    send_receipt: true,
    reference: input.orderNumber,
    client: {
      email: input.customerEmail,
      full_name: input.customerName,
      phone: input.customerPhone,
    },
    purchase: {
      currency: input.currency,
      products: input.items.map((item) => ({
        name: item.name.slice(0, 250),
        quantity: item.quantity,
        price: item.unitPriceSen,
      })),
    },
    success_redirect: input.successRedirectUrl,
    failure_redirect: input.failureRedirectUrl,
    success_callback: input.callbackUrl,
  };

  const response = await fetch(`${cfg.apiBaseUrl}purchases/`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`CHIP purchase creation failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  const data = (await response.json()) as {
    id: string;
    checkout_url: string;
    status: string;
  };

  return {
    id: data.id,
    checkoutUrl: data.checkout_url,
    status: data.status,
  };
}

export async function verifyChipPurchaseStatus(
  env: Env,
  purchaseId: string
): Promise<{
  id: string;
  status: string;
  amountSen: number;
  currency: string;
  reference: string;
}> {
  const cfg = getChipConfig(env);
  if (!cfg.configured) {
    throw new Error('CHIP Collect credentials are not configured.');
  }

  const response = await fetch(`${cfg.apiBaseUrl}purchases/${encodeURIComponent(purchaseId)}/`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
    },
  });

  if (!response.ok) {
    throw new Error(`CHIP purchase verification failed (${response.status})`);
  }

  const data = (await response.json()) as {
    id: string;
    status: string;
    reference?: string;
    purchase?: { total?: number; currency?: string };
  };

  return {
    id: data.id,
    status: data.status,
    amountSen: Number(data.purchase?.total ?? 0),
    currency: String(data.purchase?.currency ?? 'MYR'),
    reference: String(data.reference ?? ''),
  };
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyHmacSha256(rawBody: string, signatureHeader: string, secret: string): Promise<boolean> {
  if (!secret || !signatureHeader) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  const computed = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  const provided = signatureHeader.trim().replace(/^sha256=/i, '').toLowerCase();
  if (computed.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.length; i++) {
    diff |= computed.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}
