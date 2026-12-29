import { useState, useEffect, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMYR } from '../lib/format';
import { PageMeta } from '../components/PageMeta';
import { SafeImage } from '../components/SafeImage';
import { useCart } from '../context/CartContext';
import { MALAYSIAN_STATES, type PublicSettingsResponse, type ValidatedCartResponse } from '../types/store';

export function CheckoutPage() {
  const navigate = useNavigate();
  const { items, clearCart } = useCart();

  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [addressLine2, setAddressLine2] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('Selangor');
  const [postcode, setPostcode] = useState('');
  const [country] = useState('Malaysia');
  const [customerNote, setCustomerNote] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [appliedDiscount, setAppliedDiscount] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const { data: settingsData } = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => apiRequest<PublicSettingsResponse>('/api/settings/public'),
  });

  const payloadItems = items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));

  const { data: validation, isFetching: validating } = useQuery({
    queryKey: ['cart-validate', JSON.stringify(payloadItems), state, appliedDiscount],
    queryFn: () =>
      apiRequest<ValidatedCartResponse>('/api/cart/validate', {
        method: 'POST',
        body: JSON.stringify({
          items: payloadItems,
          state,
          discountCode: appliedDiscount,
        }),
      }),
    enabled: items.length > 0,
  });

  useEffect(() => {
    setErrorMsg('');
  }, [items.length]);

  const handleApplyDiscount = () => {
    setAppliedDiscount(discountInput.trim().toUpperCase());
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;
    setErrorMsg('');
    setSubmitting(true);

    try {
      const res = await apiRequest<{
        orderNumber: string;
        checkoutUrl: string;
        chipConfigured: boolean;
        message: string;
      }>('/api/checkout', {
        method: 'POST',
        body: JSON.stringify({
          customerName,
          customerEmail,
          customerPhone,
          addressLine1,
          addressLine2,
          city,
          state,
          postcode,
          country,
          customerNote,
          discountCode: appliedDiscount,
          items: payloadItems,
        }),
      });

      clearCart();
      if (res.chipConfigured && res.checkoutUrl) {
        window.location.assign(res.checkoutUrl);
      } else {
        navigate(`/order/success?order=${encodeURIComponent(res.orderNumber)}`);
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  if (items.length === 0) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-24 text-center space-y-4">
        <PageMeta title="Checkout — WARRATHMC Official Store" />
        <h1 className="font-display text-3xl font-bold text-white">No Items to Checkout</h1>
        <p className="text-sm text-zinc-400">Your bag is empty. Add merchandise before proceeding to checkout.</p>
        <Link
          to="/shop"
          className="inline-flex h-11 px-6 items-center bg-[#C81E1E] text-white text-sm font-medium hover:bg-[#A61616]"
        >
          Browse Shop
        </Link>
      </div>
    );
  }

  const inputClass =
    'w-full h-11 px-3.5 bg-[#141416] border border-[#2A2A30] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none';
  const labelClass = 'block text-xs font-medium text-zinc-300 mb-1.5';

  return (
    <>
      <PageMeta
        title="Checkout — WARRATHMC Official Store"
        description="Complete your WARRATHMC merchandise order with Malaysian shipping and CHIP Collect MYR checkout."
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <div className="pb-6 border-b border-[#222227] flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <p className="text-xs text-zinc-400 mb-1">Guest Checkout · Currency MYR</p>
            <h1 className="font-display text-4xl font-bold text-white">Checkout</h1>
          </div>
          {settingsData?.payment && (
            <p className="text-xs text-zinc-400 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-zinc-300" />
              {settingsData.payment.provider}{' '}
              {settingsData.payment.testMode ? '(Sandbox Mode)' : ''}
            </p>
          )}
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-10 pt-8 items-start">
          {/* Customer & Shipping Form */}
          <div className="lg:col-span-7 space-y-8">
            <section className="space-y-4">
              <h2 className="font-display text-xl font-semibold text-white">Customer Information</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="full-name" className={labelClass}>Full Name *</label>
                  <input
                    id="full-name"
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Ahmad Razak"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="email" className={labelClass}>Email Address *</label>
                  <input
                    id="email"
                    type="email"
                    required
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="name@example.com"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="phone" className={labelClass}>Phone Number *</label>
                  <input
                    id="phone"
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="+60 12 345 6789"
                    className={inputClass}
                  />
                </div>
              </div>
            </section>

            <section className="space-y-4 pt-6 border-t border-[#222227]">
              <h2 className="font-display text-xl font-semibold text-white">Shipping Address</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="addr1" className={labelClass}>Address Line 1 *</label>
                  <input
                    id="addr1"
                    type="text"
                    required
                    value={addressLine1}
                    onChange={(e) => setAddressLine1(e.target.value)}
                    placeholder="Street address, unit number"
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="addr2" className={labelClass}>Address Line 2 (Optional)</label>
                  <input
                    id="addr2"
                    type="text"
                    value={addressLine2}
                    onChange={(e) => setAddressLine2(e.target.value)}
                    placeholder="Apartment, suite, landmark"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="city" className={labelClass}>City *</label>
                  <input
                    id="city"
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="state" className={labelClass}>State *</label>
                  <select
                    id="state"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className={inputClass}
                  >
                    {MALAYSIAN_STATES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="postcode" className={labelClass}>Postcode *</label>
                  <input
                    id="postcode"
                    type="text"
                    required
                    value={postcode}
                    onChange={(e) => setPostcode(e.target.value)}
                    placeholder="e.g. 47800"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="country" className={labelClass}>Country</label>
                  <input
                    id="country"
                    type="text"
                    value={country}
                    readOnly
                    className={`${inputClass} opacity-70`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="note" className={labelClass}>Order Note (Optional)</label>
                  <textarea
                    id="note"
                    rows={3}
                    value={customerNote}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Delivery instructions or notes"
                    className="w-full p-3.5 bg-[#141416] border border-[#2A2A30] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
                  />
                </div>
              </div>
            </section>

            <section className="space-y-2 pt-6 border-t border-[#222227]">
              <h2 className="font-display text-xl font-semibold text-white">Payment Method</h2>
              <p className="text-sm text-zinc-400">
                {settingsData?.settings?.payment_instructions ||
                  'Online payment via CHIP Collect hosted checkout (FPX, Cards, E-Wallets in MYR).'}
              </p>
              {settingsData?.payment && !settingsData.payment.configured && (
                <p className="text-xs text-amber-400 pt-1">
                  Note: CHIP Collect API credentials are not yet set in server environment variables. Placing an order will create it securely in Pending Payment status for testing.
                </p>
              )}
            </section>
          </div>

          {/* Server-Validated Order Summary */}
          <aside className="lg:col-span-5 lg:sticky lg:top-28 border border-[#27272C] bg-[#111113] p-6 space-y-5">
            <h2 className="font-display text-xl font-semibold text-white">Order Summary</h2>

            <div className="divide-y divide-[#222227] max-h-80 overflow-y-auto pr-1">
              {(validation?.lines || items.map((i) => ({
                variantId: i.variantId,
                productName: i.productName,
                variantLabel: i.variantLabel,
                quantity: i.quantity,
                lineTotal: i.unitPrice * i.quantity,
                imageUrl: i.imageUrl,
                inStock: true,
              }))).map((line) => (
                <div key={line.variantId} className="py-3 first:pt-0 flex gap-3 items-center">
                  <div className="w-14 h-12 shrink-0 bg-[#18181B] border border-[#27272C] overflow-hidden">
                    <SafeImage src={line.imageUrl} alt={line.productName} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{line.productName}</p>
                    <p className="text-[11px] text-zinc-400">
                      {line.variantLabel} · Qty {line.quantity}
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-zinc-200 shrink-0">
                    {formatMYR(line.lineTotal)}
                  </span>
                </div>
              ))}
            </div>

            {/* Discount Code */}
            <div className="pt-3 border-t border-[#222227] space-y-2">
              <label htmlFor="coupon" className="text-xs text-zinc-400 block">Discount Code</label>
              <div className="flex gap-2">
                <input
                  id="coupon"
                  type="text"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder="Enter code"
                  className="flex-1 h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs font-mono uppercase text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleApplyDiscount}
                  className="h-10 px-4 border border-zinc-500 text-xs font-medium text-white hover:border-white cursor-pointer whitespace-nowrap"
                >
                  Apply
                </button>
              </div>
              {validation?.discount?.message && (
                <p className={`text-xs ${validation.discount.valid ? 'text-emerald-400' : 'text-red-400'}`}>
                  {validation.discount.message}
                </p>
              )}
            </div>

            {/* Totals */}
            <div className="space-y-2.5 pt-3 border-t border-[#222227] text-sm font-mono tabular-nums">
              <div className="flex justify-between text-zinc-300 font-sans">
                <span>Subtotal</span>
                <span className="font-mono">{formatMYR(validation?.subtotal ?? 0)}</span>
              </div>
              <div className="flex justify-between text-zinc-300 font-sans">
                <span>Shipping ({validation?.shippingZoneName || 'Malaysia'})</span>
                <span className="font-mono">
                  {validation && validation.shippingFee === 0 ? 'RM 0.00' : formatMYR(validation?.shippingFee ?? 0)}
                </span>
              </div>
              {validation && validation.discount.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-400 font-sans">
                  <span>Discount ({validation.discount.code})</span>
                  <span className="font-mono">-{formatMYR(validation.discount.discountAmount)}</span>
                </div>
              )}
              <div className="flex justify-between pt-3 border-t border-[#222227] text-base font-semibold text-white">
                <span className="font-sans">Total (MYR)</span>
                <span>{validating ? 'Calculating...' : formatMYR(validation?.totalAmount ?? 0)}</span>
              </div>
            </div>

            {validation?.errors?.length ? (
              <div className="p-3 bg-red-950/50 border border-red-800 text-xs text-red-200 space-y-1">
                {validation.errors.map((err, i) => (
                  <p key={i}>{err}</p>
                ))}
              </div>
            ) : null}

            {errorMsg && (
              <div className="p-3 bg-red-950/50 border border-red-800 text-xs text-red-200">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || validating || Boolean(validation?.errors?.length)}
              className="w-full h-12 bg-[#C81E1E] text-white text-sm font-semibold hover:bg-[#A61616] disabled:bg-zinc-800 disabled:text-zinc-500 transition-colors cursor-pointer"
            >
              {submitting ? 'Creating Order...' : 'Place Order'}
            </button>
          </aside>
        </form>
      </div>
    </>
  );
}
