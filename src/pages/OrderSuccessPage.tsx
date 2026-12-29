import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Clock, AlertCircle } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMYR, humanizeStatus, parseShippingAddress } from '../lib/format';
import { PageMeta } from '../components/PageMeta';

export function OrderSuccessPage() {
  const [searchParams] = useSearchParams();
  const orderNumber = searchParams.get('order') || '';

  const { data, isLoading, error } = useQuery({
    queryKey: ['order-status', orderNumber],
    queryFn: () =>
      apiRequest<{
        order: {
          order_number: string;
          customer_name: string;
          customer_email: string;
          shipping_address_json: string;
          subtotal: number;
          shipping_fee: number;
          discount_amount: number;
          total_amount: number;
          currency: string;
          order_status: string;
          payment_status: string;
          created_at: string;
        };
        items: Array<{
          product_name_snapshot: string;
          sku_snapshot: string;
          variant_snapshot: string;
          unit_price: number;
          quantity: number;
          line_total: number;
        }>;
        chipConfigured: boolean;
        testMode: boolean;
      }>(`/api/payments/chip/status/${encodeURIComponent(orderNumber)}`),
    enabled: Boolean(orderNumber),
    refetchInterval: (query) => {
      const status = query.state.data?.order?.payment_status;
      return status === 'pending' ? 5000 : false;
    },
  });

  if (!orderNumber) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-24 text-center space-y-4">
        <PageMeta title="Order Confirmation — WARRATHMC" />
        <h1 className="font-display text-3xl font-bold text-white">Missing Order Reference</h1>
        <Link to="/track-order" className="inline-flex h-11 px-6 items-center bg-[#C81E1E] text-white text-sm font-medium">
          Track an Order
        </Link>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-24 text-center text-sm text-zinc-400">
        Verifying order status with server...
      </div>
    );
  }

  if (error || !data?.order) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-24 text-center space-y-4">
        <AlertCircle className="w-8 h-8 text-red-400 mx-auto" />
        <h1 className="font-display text-3xl font-bold text-white">Order Not Found</h1>
        <p className="text-sm text-zinc-400">We could not verify order {orderNumber}.</p>
        <Link to="/shop" className="inline-flex h-11 px-6 items-center border border-zinc-500 text-white text-sm">
          Return to Shop
        </Link>
      </div>
    );
  }

  const { order, items, chipConfigured, testMode } = data;
  const address = parseShippingAddress(order.shipping_address_json);
  const isPaid = order.payment_status === 'paid';
  const isFailed = order.payment_status === 'failed';

  return (
    <>
      <PageMeta title={`Order ${order.order_number} — WARRATHMC`} />
      <div className="max-w-3xl mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-8">
        <div className="border border-[#27272C] bg-[#111113] p-6 sm:p-8 space-y-4">
          <div className="flex items-start gap-4">
            {isPaid ? (
              <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0 mt-1" />
            ) : isFailed ? (
              <AlertCircle className="w-7 h-7 text-red-400 shrink-0 mt-1" />
            ) : (
              <Clock className="w-7 h-7 text-amber-400 shrink-0 mt-1" />
            )}
            <div className="space-y-1.5">
              <p className="text-xs font-mono text-zinc-400">Order {order.order_number}</p>
              <h1 className="font-display text-3xl font-bold text-white">
                {isPaid
                  ? 'Payment Confirmed'
                  : isFailed
                    ? 'Payment Not Completed'
                    : 'Order Received — Awaiting Payment Verification'}
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                {isPaid
                  ? 'Your payment has been verified on the server and your order is queued for fulfilment.'
                  : isFailed
                    ? 'Payment failed or expired. Reserved inventory has been released.'
                    : chipConfigured
                      ? `We have not yet received verified payment confirmation from CHIP Collect${testMode ? ' (Sandbox)' : ''}. This page updates automatically once verified.`
                      : 'CHIP Collect credentials are not yet configured in environment variables. Orders remain Pending Payment until verified by a signed CHIP webhook.'}
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[#222227] grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-zinc-500 block">Payment Status</span>
              <span className={`font-semibold ${isPaid ? 'text-emerald-400' : isFailed ? 'text-red-400' : 'text-amber-400'}`}>
                {humanizeStatus(order.payment_status)}
              </span>
            </div>
            <div>
              <span className="text-zinc-500 block">Order Status</span>
              <span className="text-zinc-100 font-semibold">{humanizeStatus(order.order_status)}</span>
            </div>
            <div>
              <span className="text-zinc-500 block">Customer</span>
              <span className="text-zinc-100">{order.customer_name}</span>
            </div>
            <div>
              <span className="text-zinc-500 block">Total (MYR)</span>
              <span className="text-zinc-100 font-mono tabular-nums">{formatMYR(order.total_amount)}</span>
            </div>
          </div>
        </div>

        <div className="border border-[#27272C] bg-[#111113] p-6 sm:p-8 space-y-6">
          <h2 className="font-display text-xl font-semibold text-white">Order Summary</h2>
          <div className="divide-y divide-[#222227]">
            {items.map((item, idx) => (
              <div key={idx} className="py-3 flex items-baseline justify-between gap-4 text-sm">
                <div>
                  <p className="text-zinc-100 font-medium">{item.product_name_snapshot}</p>
                  <p className="text-xs text-zinc-400">
                    {item.variant_snapshot} · Qty {item.quantity} · <span className="font-mono">{item.sku_snapshot}</span>
                  </p>
                </div>
                <span className="font-mono tabular-nums text-zinc-200">{formatMYR(item.line_total)}</span>
              </div>
            ))}
          </div>

          <div className="pt-4 border-t border-[#222227] space-y-1.5 text-sm font-mono tabular-nums">
            <div className="flex justify-between text-zinc-400 font-sans">
              <span>Subtotal</span>
              <span className="font-mono">{formatMYR(order.subtotal)}</span>
            </div>
            <div className="flex justify-between text-zinc-400 font-sans">
              <span>Shipping</span>
              <span className="font-mono">{formatMYR(order.shipping_fee)}</span>
            </div>
            {order.discount_amount > 0 && (
              <div className="flex justify-between text-emerald-400 font-sans">
                <span>Discount</span>
                <span className="font-mono">-{formatMYR(order.discount_amount)}</span>
              </div>
            )}
            <div className="flex justify-between text-white font-semibold pt-2 border-t border-[#222227]">
              <span className="font-sans">Total</span>
              <span>{formatMYR(order.total_amount)}</span>
            </div>
          </div>

          <div className="pt-4 border-t border-[#222227] text-xs text-zinc-400 space-y-1">
            <p className="font-semibold text-zinc-200">Shipping Address</p>
            <p>{address.addressLine1}{address.addressLine2 ? `, ${address.addressLine2}` : ''}</p>
            <p>{address.postcode} {address.city}, {address.state}, {address.country}</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link
            to="/track-order"
            className="h-11 px-6 bg-white text-[#0A0A0B] text-sm font-medium inline-flex items-center hover:bg-zinc-200"
          >
            Track Order
          </Link>
          <Link
            to="/shop"
            className="h-11 px-6 border border-[#2E2E35] text-zinc-200 text-sm font-medium inline-flex items-center hover:border-white"
          >
            Continue Shopping
          </Link>
        </div>
      </div>
    </>
  );
}
