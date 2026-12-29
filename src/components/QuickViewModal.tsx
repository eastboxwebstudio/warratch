import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMYR, getDisplayPrice } from '../lib/format';
import { SafeImage } from './SafeImage';
import { useCart } from '../context/CartContext';
import type { Product, ProductImage, ProductVariant } from '../types/store';

interface QuickViewModalProps {
  slug: string | null;
  onClose: () => void;
}

export function QuickViewModal({ slug, onClose }: QuickViewModalProps) {
  const { addItem } = useCart();
  const [selectedVariantId, setSelectedVariantId] = useState<number | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['product', slug],
    queryFn: () =>
      apiRequest<{
        product: Product;
        images: ProductImage[];
        variants: ProductVariant[];
      }>(`/api/products/${slug}`),
    enabled: Boolean(slug),
  });

  useEffect(() => {
    if (data?.variants?.length) {
      const firstAvailable =
        data.variants.find((v) => Number(v.available_stock ?? 0) > 0) || data.variants[0];
      setSelectedVariantId(firstAvailable.id);
    }
  }, [data]);

  if (!slug) return null;

  const selectedVariant = data?.variants.find((v) => v.id === selectedVariantId) || null;
  const price = data?.product
    ? getDisplayPrice(data.product.base_price, data.product.sale_price, selectedVariant?.price_override)
    : null;
  const available = Number(selectedVariant?.available_stock ?? 0);

  const handleAdd = () => {
    if (!data?.product || !selectedVariant || !price || available <= 0) return;
    addItem({
      variantId: selectedVariant.id,
      productId: data.product.id,
      productSlug: data.product.slug,
      productName: data.product.name,
      variantLabel: `${selectedVariant.colour} / ${selectedVariant.size}`,
      sku: selectedVariant.sku,
      unitPrice: price.current,
      quantity: 1,
      imageUrl: data.images[0]?.r2_object_key || '',
      maxStock: available,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-label="Product Quick View"
    >
      <div className="relative w-full max-w-3xl bg-[#0F0F12] border border-[#27272C] grid grid-cols-1 md:grid-cols-2 overflow-hidden">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close preview"
          className="absolute top-3 right-3 z-10 w-9 h-9 inline-flex items-center justify-center bg-[#0A0A0B]/80 text-zinc-300 hover:text-white cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="aspect-[4/3] md:aspect-auto md:h-full bg-[#141416]">
          {isLoading ? (
            <div className="w-full h-full animate-pulse bg-[#1A1A1E]" />
          ) : (
            <SafeImage
              src={data?.images[0]?.r2_object_key}
              alt={data?.product.name || 'Product'}
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="p-6 flex flex-col gap-4">
          {isLoading || !data ? (
            <div className="space-y-3 py-8">
              <div className="h-4 w-24 bg-[#1D1D21] animate-pulse" />
              <div className="h-7 w-48 bg-[#1D1D21] animate-pulse" />
              <div className="h-5 w-28 bg-[#1D1D21] animate-pulse" />
            </div>
          ) : (
            <>
              <div className="text-xs text-zinc-400">
                {data.product.category_name || 'Merchandise'}
                <span className="mx-2" aria-hidden="true">·</span>
                <span className="font-mono">{selectedVariant?.sku || data.product.sku}</span>
              </div>
              <h3 className="font-display text-2xl font-semibold text-white leading-tight">
                {data.product.name}
              </h3>
              {price && (
                <div className="flex items-baseline gap-2.5 font-mono tabular-nums">
                  <span className="text-lg font-medium text-white">{formatMYR(price.current)}</span>
                  {price.onSale && price.original !== null && (
                    <span className="text-sm line-through text-zinc-500">{formatMYR(price.original)}</span>
                  )}
                </div>
              )}
              <p className="text-sm text-zinc-400 leading-relaxed">{data.product.short_description}</p>

              <div className="space-y-2 pt-1">
                <span className="text-xs text-zinc-400 block">
                  Variant · {available > 0 ? `${available} in stock` : 'Out of stock'}
                </span>
                <div className="flex flex-wrap gap-2">
                  {data.variants.map((v) => {
                    const out = Number(v.available_stock ?? 0) <= 0;
                    const active = v.id === selectedVariantId;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => setSelectedVariantId(v.id)}
                        className={`px-3 py-2 text-xs border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#0A0A0B] border-white font-semibold'
                            : out
                              ? 'border-[#27272C] text-zinc-600 line-through'
                              : 'border-[#2E2E35] text-zinc-300 hover:border-zinc-400'
                        }`}
                      >
                        {v.colour} / {v.size}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-auto pt-4 flex flex-col gap-2.5">
                <button
                  type="button"
                  disabled={available <= 0}
                  onClick={handleAdd}
                  className="h-11 w-full bg-[#C81E1E] text-white text-sm font-medium hover:bg-[#A61616] disabled:bg-zinc-800 disabled:text-zinc-500 transition-colors cursor-pointer"
                >
                  {available > 0 ? 'Add to Bag' : 'Out of Stock'}
                </button>
                <Link
                  to={`/product/${data.product.slug}`}
                  onClick={onClose}
                  className="h-10 w-full inline-flex items-center justify-center border border-[#2E2E35] text-xs font-medium text-zinc-300 hover:border-white hover:text-white transition-colors"
                >
                  View Full Details
                </Link>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
