import crypto from 'crypto';

export interface ChipConfig {
  apiBaseUrl: string;
  apiKey: string;
  brandId: string;
  testMode: boolean;
  webhookSecret: string;
  configured: boolean;
}

export function getChipConfig(): ChipConfig {
  const apiBaseUrl = (process.env.CHIP_API_BASE_URL || 'https://gate.chip-in.asia/api/v1/').replace(/\/+$/, '') + '/';
  const apiKey = (process.env.CHIP_API_KEY || '').trim();
  const brandId = (process.env.CHIP_BRAND_ID || '').trim();
  const webhookSecret = (process.env.CHIP_WEBHOOK_SECRET || '').trim();
  const testMode = (process.env.CHIP_TEST_MODE ?? 'true').toLowerCase() !== 'false';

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
  isLiveRequest: boolean;
}

export async function createChipPurchase(input: CreateChipPurchaseInput): Promise<ChipPurchaseResult> {
  const cfg = getChipConfig();
  if (!cfg.configured) {
    throw new Error('CHIP Collect credentials are not configured in server environment variables.');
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
    isLiveRequest: true,
  };
}

export async function verifyChipPurchaseStatus(purchaseId: string): Promise<{
  id: string;
  status: string;
  amountSen: number;
  currency: string;
  reference: string;
}> {
  const cfg = getChipConfig();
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

export function verifyChipWebhookSignature(rawBody: string, signatureHeader: string | undefined, secret: string): boolean {
  if (!secret || !signatureHeader) return false;
  const computed = crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const provided = signatureHeader.trim().replace(/^sha256=/i, '');
  const bufA = Buffer.from(computed.toLowerCase(), 'utf8');
  const bufB = Buffer.from(provided.toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signChipWebhookPayload(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}
