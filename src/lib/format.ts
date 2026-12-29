export function formatMYR(amountSen: number): string {
  const value = Number(amountSen || 0) / 100;
  return `RM ${value.toLocaleString('en-MY', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getDisplayPrice(basePrice: number, salePrice: number | null, priceOverride?: number | null): {
  current: number;
  original: number | null;
  onSale: boolean;
} {
  if (priceOverride !== null && priceOverride !== undefined && priceOverride >= 0) {
    return { current: priceOverride, original: null, onSale: false };
  }
  if (salePrice !== null && salePrice !== undefined && salePrice >= 0 && salePrice < basePrice) {
    return { current: salePrice, original: basePrice, onSale: true };
  }
  return { current: basePrice, original: null, onSale: false };
}

export function humanizeStatus(status: string): string {
  const map: Record<string, string> = {
    pending_payment: 'Pending Payment',
    paid: 'Paid',
    processing: 'Processing',
    packed: 'Packed',
    shipped: 'Shipped',
    completed: 'Completed',
    cancelled: 'Cancelled',
    refunded: 'Refunded',
    pending: 'Pending',
    failed: 'Failed',
    draft: 'Draft',
    active: 'Active',
    archived: 'Archived',
    super_admin: 'Super Admin',
    order_manager: 'Order Manager',
    product_manager: 'Product Manager',
  };
  return map[status] || status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function statusColorClasses(status: string): string {
  switch (status) {
    case 'paid':
    case 'completed':
    case 'active':
      return 'text-emerald-400';
    case 'shipped':
    case 'packed':
    case 'processing':
      return 'text-sky-400';
    case 'pending':
    case 'pending_payment':
    case 'draft':
      return 'text-amber-400';
    case 'failed':
    case 'cancelled':
    case 'refunded':
    case 'archived':
      return 'text-red-400';
    default:
      return 'text-zinc-400';
  }
}

export function parseShippingAddress(json: string): {
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  postcode?: string;
  country?: string;
} {
  try {
    return JSON.parse(json) || {};
  } catch {
    return {};
  }
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso.endsWith('Z') ? iso : `${iso.replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-MY', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
