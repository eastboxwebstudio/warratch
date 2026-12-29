import { Link } from 'react-router-dom';
import { Minus, Plus, Trash2, ShoppingBag } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { PageMeta } from '../components/PageMeta';
import { SafeImage } from '../components/SafeImage';
import { formatMYR } from '../lib/format';

export function CartPage() {
  const { items, subtotal, updateQuantity, removeItem } = useCart();

  return (
    <>
      <PageMeta
        title="Shopping Bag — WARRATHMC Official Store"
        description="Review your selected WARRATHMC merchandise items before proceeding to checkout."
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <div className="pb-6 border-b border-[#222227] flex items-baseline justify-between">
          <h1 className="font-display text-4xl font-bold text-white">Shopping Bag</h1>
          <span className="text-xs font-mono tabular-nums text-zinc-400">
            {items.reduce((sum, i) => sum + i.quantity, 0)} items
          </span>
        </div>

        {items.length === 0 ? (
          <div className="py-24 text-center space-y-4">
            <ShoppingBag className="w-10 h-10 text-zinc-600 mx-auto" strokeWidth={1.5} />
            <h2 className="text-lg font-medium text-white">Your bag is currently empty</h2>
            <p className="text-sm text-zinc-400 max-w-sm mx-auto">
              Browse official headwear, apparel, outerwear, and patches to get started.
            </p>
            <div className="pt-2">
              <Link
                to="/shop"
                className="inline-flex h-11 px-7 items-center bg-[#C81E1E] text-white text-sm font-medium hover:bg-[#A61616] transition-colors"
              >
                Shop Collection
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 pt-8 items-start">
            <div className="lg:col-span-8 divide-y divide-[#222227] border-b border-[#222227]">
              {items.map((item) => (
                <div key={item.variantId} className="py-6 first:pt-0 flex flex-col sm:flex-row gap-5">
                  <Link
                    to={`/product/${item.productSlug}`}
                    className="w-28 h-24 shrink-0 bg-[#141416] border border-[#27272C] overflow-hidden"
                  >
                    <SafeImage src={item.imageUrl} alt={item.productName} />
                  </Link>
                  <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-4">
                      <Link
                        to={`/product/${item.productSlug}`}
                        className="text-base font-semibold text-white hover:text-[#C81E1E] transition-colors"
                      >
                        {item.productName}
                      </Link>
                      <span className="font-mono tabular-nums text-sm font-medium text-white shrink-0">
                        {formatMYR(item.unitPrice * item.quantity)}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-400">
                      {item.variantLabel} <span className="mx-1.5">·</span>
                      <span className="font-mono">{item.sku}</span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono">{formatMYR(item.unitPrice)} each</span>
                    </p>
                    <div className="mt-auto pt-3 flex items-center justify-between">
                      <div className="inline-flex items-center border border-[#2E2E35] bg-[#141416]">
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.variantId, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="w-9 h-9 inline-flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-10 text-center text-xs font-mono tabular-nums text-white">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuantity(item.variantId, item.quantity + 1)}
                          disabled={item.maxStock > 0 && item.quantity >= item.maxStock}
                          aria-label="Increase quantity"
                          className="w-9 h-9 inline-flex items-center justify-center text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => removeItem(item.variantId)}
                        className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-red-400 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <aside className="lg:col-span-4 border border-[#27272C] bg-[#111113] p-6 space-y-5">
              <h2 className="font-display text-xl font-semibold text-white">Order Summary</h2>
              <div className="space-y-3 text-sm border-b border-[#222227] pb-4">
                <div className="flex items-center justify-between text-zinc-300">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums text-white">{formatMYR(subtotal)}</span>
                </div>
                <div className="flex items-center justify-between text-zinc-400 text-xs">
                  <span>Shipping</span>
                  <span>Calculated at checkout</span>
                </div>
              </div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                Final pricing, discount codes, stock availability, and Malaysian shipping zone fees are validated server-side before payment.
              </p>
              <Link
                to="/checkout"
                className="w-full h-12 bg-[#C81E1E] text-white text-sm font-semibold inline-flex items-center justify-center hover:bg-[#A61616] transition-colors"
              >
                Proceed to Checkout
              </Link>
              <Link
                to="/shop"
                className="w-full h-10 inline-flex items-center justify-center text-xs text-zinc-400 hover:text-white transition-colors"
              >
                Continue Shopping
              </Link>
            </aside>
          </div>
        )}
      </div>
    </>
  );
}
