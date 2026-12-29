import { useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { formatDateTime, formatMYR, humanizeStatus, statusColorClasses } from '../lib/format';
import { PageMeta } from '../components/PageMeta';

interface TrackResponse {
  order: {
    order_number: string;
    customer_name: string;
    subtotal: number;
    shipping_fee: number;
    discount_amount: number;
    total_amount: number;
    order_status: string;
    payment_status: string;
    tracking_number: string;
    courier_name: string;
    created_at: string;
  };
  items: Array<{
    product_name_snapshot: string;
    variant_snapshot: string;
    quantity: number;
    line_total: number;
  }>;
  history: Array<{
    new_status: string;
    notes: string;
    created_at: string;
  }>;
}

export function TrackOrderPage() {
  const [orderNumber, setOrderNumber] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<TrackResponse | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setResult(null);
    setLoading(true);
    try {
      const res = await apiRequest<TrackResponse>(
        `/api/orders/track?orderNumber=${encodeURIComponent(orderNumber.trim())}&email=${encodeURIComponent(email.trim())}`
      );
      setResult(res);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <PageMeta
        title="Track Order — WARRATHMC Official Store"
        description="Check the live fulfilment and delivery status of your WARRATHMC merchandise order."
      />

      <div className="max-w-3xl mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-10">
        <div className="space-y-2 border-b border-[#222227] pb-6">
          <p className="text-xs text-zinc-400">Customer Support</p>
          <h1 className="font-display text-4xl font-bold text-white">Track Your Order</h1>
          <p className="text-sm text-zinc-400">
            Enter your order number and the email address used during checkout.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-4">
          <div className="sm:col-span-5">
            <label htmlFor="track-number" className="block text-xs text-zinc-300 mb-1.5">Order Number</label>
            <input
              id="track-number"
              type="text"
              required
              value={orderNumber}
              onChange={(e) => setOrderNumber(e.target.value)}
              placeholder="WMC-20261229-XXXXXX"
              className="w-full h-11 px-3.5 bg-[#141416] border border-[#2A2A30] text-sm font-mono text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-5">
            <label htmlFor="track-email" className="block text-xs text-zinc-300 mb-1.5">Email Address</label>
            <input
              id="track-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full h-11 px-3.5 bg-[#141416] border border-[#2A2A30] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full h-11 bg-[#C81E1E] text-white text-sm font-semibold hover:bg-[#A61616] disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Checking...' : 'Track'}
            </button>
          </div>
        </form>

        {error && (
          <div className="p-4 border border-red-800 bg-red-950/40 text-sm text-red-200">
            {error}
          </div>
        )}

        {result && (
          <div className="border border-[#27272C] bg-[#111113] p-6 sm:p-8 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-[#222227] text-xs">
              <div>
                <span className="text-zinc-500 block">Order Number</span>
                <span className="font-mono text-white font-semibold">{result.order.order_number}</span>
              </div>
              <div>
                <span className="text-zinc-500 block">Fulfilment Status</span>
                <span className={`font-semibold ${statusColorClasses(result.order.order_status)}`}>
                  {humanizeStatus(result.order.order_status)}
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block">Payment Status</span>
                <span className={`font-semibold ${statusColorClasses(result.order.payment_status)}`}>
                  {humanizeStatus(result.order.payment_status)}
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block">Total</span>
                <span className="font-mono tabular-nums text-white">{formatMYR(result.order.total_amount)}</span>
              </div>
            </div>

            {result.order.tracking_number && (
              <div className="p-4 bg-[#18181B] border border-[#27272C] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm">
                <span className="text-zinc-400">
                  Courier: <span className="text-white font-medium">{result.order.courier_name || 'Assigned'}</span>
                </span>
                <span className="font-mono text-white">Tracking: {result.order.tracking_number}</span>
              </div>
            )}

            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-white">Items</h2>
              <div className="divide-y divide-[#222227]">
                {result.items.map((item, idx) => (
                  <div key={idx} className="py-2.5 flex justify-between text-sm">
                    <span className="text-zinc-300">
                      {item.product_name_snapshot} · {item.variant_snapshot} × {item.quantity}
                    </span>
                    <span className="font-mono tabular-nums text-white">{formatMYR(item.line_total)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 pt-4 border-t border-[#222227]">
              <h2 className="text-sm font-semibold text-white">Status Timeline</h2>
              <ol className="space-y-3">
                {result.history.map((h, i) => (
                  <li key={i} className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 text-xs">
                    <div>
                      <span className="text-zinc-100 font-medium">{humanizeStatus(h.new_status)}</span>
                      {h.notes && <span className="text-zinc-400 ml-2">{h.notes}</span>}
                    </div>
                    <span className="font-mono text-zinc-500 shrink-0">{formatDateTime(h.created_at)}</span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
