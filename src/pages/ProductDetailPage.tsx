import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Minus, Plus, ChevronRight, Check } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMYR, getDisplayPrice } from '../lib/format';
import { PageMeta } from '../components/PageMeta';
import { SafeImage } from '../components/SafeImage';
import { ProductCard } from '../components/ProductCard';
import { useCart } from '../context/CartContext';
import type { Product, ProductImage, ProductVariant } from '../types/store';

export function ProductDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const { addItem } = useCart();

  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [selectedColour, setSelectedColour] = useState<string>('');
  const [selectedSize, setSelectedSize] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [addedFeedback, setAddedFeedback] = useState(false);

  const { data, isLoading, error } = useQuery({
    queryKey: ['product-detail', slug],
    queryFn: () =>
      apiRequest<{
        product: Product;
        images: ProductImage[];
        variants: ProductVariant[];
        related: Product[];
      }>(`/api/products/${slug}`),
    enabled: Boolean(slug),
  });

  useEffect(() => {
    setSelectedImageIdx(0);
    setQuantity(1);
    if (data?.variants?.length) {
      const firstAvail =
        data.variants.find((v) => Number(v.available_stock ?? 0) > 0) || data.variants[0];
      setSelectedColour(firstAvail.colour);
      setSelectedSize(firstAvail.size);
    }
  }, [data]);

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-16 grid grid-cols-1 lg:grid-cols-12 gap-12">
        <div className="lg:col-span-7 aspect-[4/3] bg-[#141416] animate-pulse" />
        <div className="lg:col-span-5 space-y-4">
          <div className="h-4 w-32 bg-[#1D1D21] animate-pulse" />
          <div className="h-10 w-3/4 bg-[#1D1D21] animate-pulse" />
          <div className="h-6 w-28 bg-[#1D1D21] animate-pulse" />
          <div className="h-24 w-full bg-[#1D1D21] animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-24 text-center space-y-4">
        <h1 className="font-display text-3xl font-semibold text-white">Product Not Found</h1>
        <p className="text-sm text-zinc-400">
          This product may have been archived or is no longer available.
        </p>
        <Link
          to="/shop"
          className="inline-flex h-11 px-6 items-center bg-[#C81E1E] text-white text-sm font-medium hover:bg-[#A61616]"
        >
          Back to Catalogue
        </Link>
      </div>
    );
  }

  const { product, images, variants, related } = data;
  const colours = Array.from(new Set(variants.map((v) => v.colour)));
  const sizesForColour = variants.filter((v) => v.colour === selectedColour);
  const activeVariant =
    variants.find((v) => v.colour === selectedColour && v.size === selectedSize) ||
    sizesForColour[0] ||
    variants[0] ||
    null;

  const available = Number(activeVariant?.available_stock ?? 0);
  const price = getDisplayPrice(product.base_price, product.sale_price, activeVariant?.price_override);

  const handleColourChange = (colour: string) => {
    setSelectedColour(colour);
    const matching = variants.filter((v) => v.colour === colour);
    const keepSize = matching.find((v) => v.size === selectedSize);
    setSelectedSize(keepSize ? keepSize.size : matching[0]?.size || '');
    setQuantity(1);
  };

  const commitToCart = (openDrawer: boolean) => {
    if (!activeVariant || available <= 0) return false;
    addItem(
      {
        variantId: activeVariant.id,
        productId: product.id,
        productSlug: product.slug,
        productName: product.name,
        variantLabel: `${activeVariant.colour} / ${activeVariant.size}`,
        sku: activeVariant.sku,
        unitPrice: price.current,
        quantity: Math.min(available, quantity),
        imageUrl: images[0]?.r2_object_key || '',
        maxStock: available,
      },
      openDrawer
    );
    return true;
  };

  const handleAddToBag = () => {
    if (commitToCart(true)) {
      setAddedFeedback(true);
      setTimeout(() => setAddedFeedback(false), 1800);
    }
  };

  const handleBuyNow = () => {
    if (commitToCart(false)) {
      navigate('/checkout');
    }
  };

  return (
    <>
      <PageMeta
        title={`${product.name} — WARRATHMC Official Store`}
        description={product.short_description || product.description}
        jsonLd={{
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: product.name,
          sku: activeVariant?.sku || product.sku,
          description: product.short_description,
          offers: {
            '@type': 'Offer',
            price: (price.current / 100).toFixed(2),
            priceCurrency: 'MYR',
            availability: available > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
          },
        }}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-10 sm:py-14">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-xs text-zinc-400 mb-8 flex-wrap">
          <Link to="/" className="hover:text-white transition-colors">Home</Link>
          <ChevronRight className="w-3.5 h-3.5" />
          <Link to="/shop" className="hover:text-white transition-colors">Shop</Link>
          {product.category_slug && (
            <>
              <ChevronRight className="w-3.5 h-3.5" />
              <Link to={`/category/${product.category_slug}`} className="hover:text-white transition-colors">
                {product.category_name}
              </Link>
            </>
          )}
          <ChevronRight className="w-3.5 h-3.5" />
          <span className="text-zinc-200">{product.name}</span>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
          {/* Gallery Column */}
          <div className="lg:col-span-7 space-y-4">
            <div className="aspect-[4/3] w-full bg-[#111113] border border-[#222227] overflow-hidden">
              <SafeImage
                src={images[selectedImageIdx]?.r2_object_key}
                alt={images[selectedImageIdx]?.alt_text || product.name}
                className="w-full h-full object-cover"
                loading="eager"
              />
            </div>

            {images.length > 1 && (
              <div className="grid grid-cols-4 sm:grid-cols-5 gap-3">
                {images.map((img, idx) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    className={`aspect-[4/3] border overflow-hidden cursor-pointer ${
                      idx === selectedImageIdx ? 'border-[#C81E1E]' : 'border-[#27272C] opacity-70 hover:opacity-100'
                    }`}
                  >
                    <SafeImage src={img.r2_object_key} alt={img.alt_text || product.name} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Contiguous Purchase Module */}
          <div className="lg:col-span-5 lg:sticky lg:top-28 space-y-6">
            <div className="space-y-2 pb-5 border-b border-[#222227]">
              <div className="flex items-center gap-2 text-xs text-zinc-400">
                <span>{product.category_name || 'Merchandise'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{activeVariant?.sku || product.sku}</span>
              </div>
              <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
                {product.name}
              </h1>
              <div className="flex items-baseline gap-3 pt-1 font-mono tabular-nums">
                <span className="text-2xl font-semibold text-white">{formatMYR(price.current)}</span>
                {price.onSale && price.original !== null && (
                  <span className="text-base line-through text-zinc-500">{formatMYR(price.original)}</span>
                )}
              </div>
            </div>

            <p className="text-sm text-zinc-300 leading-relaxed">{product.short_description}</p>

            {/* Colour Selector */}
            {colours.length > 0 && (
              <div className="space-y-2.5">
                <p className="text-xs text-zinc-400">
                  Colour: <span className="text-zinc-100 font-medium">{selectedColour}</span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {colours.map((colour) => (
                    <button
                      key={colour}
                      type="button"
                      onClick={() => handleColourChange(colour)}
                      className={`h-10 px-4 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                        selectedColour === colour
                          ? 'bg-white text-[#0A0A0B] border-white'
                          : 'border-[#2E2E35] text-zinc-300 hover:border-zinc-400'
                      }`}
                    >
                      {colour}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Size Selector */}
            {sizesForColour.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs text-zinc-400">
                  <span>
                    Size: <span className="text-zinc-100 font-medium">{selectedSize}</span>
                  </span>
                  <span className={available > 0 ? 'text-emerald-400' : 'text-red-400'}>
                    {available > 0 ? `${available} available` : 'Out of stock'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {sizesForColour.map((v) => {
                    const out = Number(v.available_stock ?? 0) <= 0;
                    const active = v.size === selectedSize;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          setSelectedSize(v.size);
                          setQuantity(1);
                        }}
                        className={`h-10 min-w-[3.25rem] px-3.5 text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#0A0A0B] border-white'
                            : out
                              ? 'border-[#222227] text-zinc-600 line-through'
                              : 'border-[#2E2E35] text-zinc-300 hover:border-zinc-400'
                        }`}
                      >
                        {v.size}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quantity & Actions */}
            <div className="space-y-3 pt-2">
              <div className="flex items-center gap-3">
                <div className="inline-flex items-center border border-[#2E2E35] bg-[#141416] h-12">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    aria-label="Decrease quantity"
                    className="w-11 h-full inline-flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <span className="w-10 text-center text-sm font-mono tabular-nums text-white">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(Math.max(1, available), q + 1))}
                    disabled={quantity >= available}
                    aria-label="Increase quantity"
                    className="w-11 h-full inline-flex items-center justify-center text-zinc-300 hover:text-white disabled:opacity-30 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  disabled={available <= 0}
                  onClick={handleAddToBag}
                  className="flex-1 h-12 bg-[#C81E1E] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:bg-[#A61616] disabled:bg-zinc-800 disabled:text-zinc-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {addedFeedback ? (
                    <>
                      <Check className="w-4 h-4" />
                      Added to Bag
                    </>
                  ) : available > 0 ? (
                    'Add to Bag'
                  ) : (
                    'Out of Stock'
                  )}
                </button>
              </div>

              <button
                type="button"
                disabled={available <= 0}
                onClick={handleBuyNow}
                className="w-full h-11 border border-zinc-400 text-zinc-100 text-sm font-medium hover:bg-white hover:text-[#0A0A0B] disabled:opacity-30 transition-colors cursor-pointer"
              >
                Buy Now
              </button>
            </div>

            {/* Full Description */}
            <div className="pt-6 border-t border-[#222227] space-y-2">
              <h2 className="text-sm font-semibold text-white">Details & Care</h2>
              <p className="text-sm text-zinc-400 leading-relaxed whitespace-pre-line">
                {product.description || product.short_description}
              </p>
            </div>
          </div>
        </div>

        {/* Related Products */}
        {related.length > 0 && (
          <section className="mt-24 pt-12 border-t border-[#222227]">
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-white mb-8">
              You May Also Like
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {related.map((item) => (
                <ProductCard key={item.id} product={item} />
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
