import { Link } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { SafeImage } from './SafeImage';
import { formatMYR, getDisplayPrice } from '../lib/format';
import type { Product } from '../types/store';

interface ProductCardProps {
  product: Product;
  variant?: 'dark' | 'light';
  onQuickView?: (slug: string) => void;
}

export function ProductCard({ product, variant = 'dark', onQuickView }: ProductCardProps) {
  const price = getDisplayPrice(product.base_price, product.sale_price);
  const stock = Number(product.available_stock ?? 0);
  const isSoldOut = stock <= 0;

  let quietTag = '';
  if (isSoldOut) quietTag = 'Sold Out';
  else if (product.is_limited_edition === 1) quietTag = 'Limited Edition';
  else if (price.onSale) quietTag = 'Sale';

  const surfaceText = variant === 'light' ? 'text-[#0A0A0B]' : 'text-zinc-100';
  const mutedText = variant === 'light' ? 'text-zinc-600' : 'text-zinc-400';
  const borderClass = variant === 'light' ? 'border-zinc-200 hover:border-zinc-400' : 'border-[#222227] hover:border-zinc-500';
  const cardBg = variant === 'light' ? 'bg-white' : 'bg-[#111113]';

  return (
    <article
      className={`group flex flex-col border ${borderClass} ${cardBg} transition-transform duration-200 ease-out hover:-translate-y-0.5`}
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#141416]">
        <Link to={`/product/${product.slug}`} className="block w-full h-full">
          <SafeImage
            src={product.primary_image}
            alt={product.name}
            className={`w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03] ${
              isSoldOut ? 'opacity-60' : ''
            }`}
            fallbackLabel={product.name}
          />
        </Link>

        {onQuickView && (
          <button
            type="button"
            onClick={() => onQuickView(product.slug)}
            aria-label={`Quick view ${product.name}`}
            className="absolute bottom-3 right-3 h-9 px-3 bg-[#0A0A0B]/90 text-zinc-100 border border-zinc-700 text-xs font-medium inline-flex items-center gap-1.5 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity duration-200 hover:bg-[#C81E1E] hover:border-[#C81E1E] cursor-pointer whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" strokeWidth={1.75} />
            Quick View
          </button>
        )}
      </div>

      <div className="p-4 flex flex-col flex-1 gap-2">
        <div className={`flex items-center gap-2 text-xs ${mutedText}`}>
          <span className="truncate">{product.category_name || 'Merchandise'}</span>
          {quietTag && (
            <>
              <span aria-hidden="true">·</span>
              <span className={isSoldOut ? 'text-red-500 font-medium' : quietTag === 'Limited Edition' ? 'text-[#C81E1E] font-medium' : ''}>
                {quietTag}
              </span>
            </>
          )}
        </div>

        <Link
          to={`/product/${product.slug}`}
          className={`text-base font-semibold leading-snug ${surfaceText} hover:text-[#C81E1E] transition-colors line-clamp-2`}
        >
          {product.name}
        </Link>

        <div className="mt-auto pt-2 flex items-baseline gap-2.5 font-mono tabular-nums">
          <span className={`text-[15px] font-medium ${surfaceText}`}>{formatMYR(price.current)}</span>
          {price.onSale && price.original !== null && (
            <span className={`text-xs line-through ${mutedText}`}>{formatMYR(price.original)}</span>
          )}
        </div>
      </div>
    </article>
  );
}
