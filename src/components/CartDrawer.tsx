import { Link } from 'react-router-dom';
import { X, Minus, Plus, Trash2, ShoppingBag } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { SafeImage } from './SafeImage';
import { formatMYR } from '../lib/format';

export function CartDrawer() {
  const { items, drawerOpen, setDrawerOpen, subtotal, updateQuantity, removeItem } = useCart();

  if (!drawerOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Shopping Bag">
      <div
        className="fixed inset-0 bg-black/70 transition-opacity"
        onClick={() => setDrawerOpen(false)}
      />

      <aside className="relative z-10 w-full max-w-md bg-[#0E0E10] border-l border-[#27272C] h-full flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#27272C]">
          <h2 className="font-display text-xl font-semibold tracking-wide text-zinc-100">
            Your Bag
          </h2>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close bag"
            className="w-10 h-10 inline-flex items-center justify-center text-zinc-400 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 divide-y divide-[#222227]">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16">
              <ShoppingBag className="w-8 h-8 text-zinc-600 mb-3" strokeWidth={1.5} />
              <p className="text-zinc-200 font-medium mb-1">Your bag is empty</p>
              <p className="text-sm text-zinc-400 mb-6 max-w-xs">
                Explore the official merchandise collection to add items.
              </p>
              <Link
                to="/shop"
                onClick={() => setDrawerOpen(false)}
                className="px-6 py-3 bg-[#C81E1E] text-white text-sm font-medium hover:bg-[#A61616] transition-colors whitespace-nowrap"
              >
                Shop Collection
              </Link>
            </div>
          ) : (
            items.map((item) => (
              <div key={item.variantId} className="py-4 first:pt-0 flex gap-4">
                <Link
                  to={`/product/${item.productSlug}`}
                  onClick={() => setDrawerOpen(false)}
                  className="w-20 h-20 shrink-0 bg-[#18181B] border border-[#27272C] overflow-hidden"
                >
                  <SafeImage src={item.imageUrl} alt={item.productName} />
                </Link>
                <div className="flex-1 min-w-0 flex flex-col gap-1">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      to={`/product/${item.productSlug}`}
                      onClick={() => setDrawerOpen(false)}
                      className="text-sm font-semibold text-zinc-100 hover:text-[#C81E1E] transition-colors line-clamp-1"
                    >
                      {item.productName}
                    </Link>
                    <button
                      type="button"
                      onClick={() => removeItem(item.variantId)}
                      aria-label={`Remove ${item.productName}`}
                      className="text-zinc-500 hover:text-red-400 transition-colors p-1 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-zinc-400">
                    {item.variantLabel} · <span className="font-mono">{item.sku}</span>
                  </p>
                  <div className="mt-auto pt-2 flex items-center justify-between">
                    <div className="inline-flex items-center border border-[#2E2E34] bg-[#141416]">
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.variantId, item.quantity - 1)}
                        aria-label="Decrease quantity"
                        className="w-8 h-8 inline-flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center text-xs font-mono tabular-nums text-zinc-100">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateQuantity(item.variantId, item.quantity + 1)}
                        disabled={item.maxStock > 0 && item.quantity >= item.maxStock}
                        aria-label="Increase quantity"
                        className="w-8 h-8 inline-flex items-center justify-center text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <span className="text-sm font-mono tabular-nums text-zinc-100">
                      {formatMYR(item.unitPrice * item.quantity)}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-[#27272C] px-6 py-5 bg-[#0A0A0B] space-y-4">
            <div className="flex items-baseline justify-between">
              <span className="text-sm text-zinc-400">Subtotal</span>
              <span className="text-lg font-mono font-medium tabular-nums text-white">
                {formatMYR(subtotal)}
              </span>
            </div>
            <p className="text-xs text-zinc-500">
              Prices, stock, and shipping fees are verified on the server during checkout.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Link
                to="/cart"
                onClick={() => setDrawerOpen(false)}
                className="h-11 inline-flex items-center justify-center border border-[#34343C] text-sm font-medium text-zinc-200 hover:border-white hover:text-white transition-colors whitespace-nowrap"
              >
                View Bag
              </Link>
              <Link
                to="/checkout"
                onClick={() => setDrawerOpen(false)}
                className="h-11 inline-flex items-center justify-center bg-[#C81E1E] text-sm font-medium text-white hover:bg-[#A61616] transition-colors whitespace-nowrap"
              >
                Checkout
              </Link>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
