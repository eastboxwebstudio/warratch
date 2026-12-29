import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { PageMeta } from '../components/PageMeta';
import { ProductCard } from '../components/ProductCard';
import { QuickViewModal } from '../components/QuickViewModal';
import { SafeImage } from '../components/SafeImage';
import type { Category, Product, PublicSettingsResponse } from '../types/store';

export function HomePage() {
  const [quickViewSlug, setQuickViewSlug] = useState<string | null>(null);

  const { data: settingsData } = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => apiRequest<PublicSettingsResponse>('/api/settings/public'),
  });

  const { data: featuredData, isLoading: loadingProducts } = useQuery({
    queryKey: ['featured-products'],
    queryFn: () =>
      apiRequest<{
        featured: Product[];
        bestSellers: Product[];
        limitedEdition: Product[];
        newArrivals: Product[];
      }>('/api/featured-products'),
  });

  const { data: catData } = useQuery({
    queryKey: ['public-categories'],
    queryFn: () => apiRequest<{ categories: Category[] }>('/api/categories'),
  });

  const settings = settingsData?.settings || {};
  const heroImage =
    settings.hero_image_url || '/src/assets/images/hero_rider_campaign_1798555815135.jpg';
  const heroHeadline = settings.hero_headline || 'Built on Brotherhood. Defined by the Ride.';
  const heroSubheadline =
    settings.hero_subheadline ||
    'Discover official WARRATHMC merchandise. Wear the identity. Represent the brotherhood.';

  const featured = (featuredData?.featured || []).slice(0, 3);
  const limited = (featuredData?.limitedEdition || []).slice(0, 2);
  const bestSellers = (featuredData?.bestSellers || []).slice(0, 3);
  const categories = (catData?.categories || []).slice(0, 6);

  return (
    <>
      <PageMeta
        title={settings.seo_default_title || 'WARRATHMC — Official Merchandise Store Malaysia'}
        description={
          settings.seo_default_description ||
          'Shop official WARRATHMC Malaysia merchandise including headwear, heavy cotton apparel, outerwear, patches, and limited edition gear.'
        }
      />

      {/* Section 1: Campaign Hero */}
      <section className="relative min-h-[78vh] max-h-[820px] flex items-end bg-[#0A0A0B] overflow-hidden border-b border-[#1E1E22]">
        <img
          src={heroImage}
          alt="Custom matte black touring motorcycle parked under concrete architecture at dusk"
          className="absolute inset-0 w-full h-full object-cover object-center"
          referrerPolicy="no-referrer"
        />
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0A0A0B] via-[#0A0A0B]/60 to-[#0A0A0B]/25"
          aria-hidden="true"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#0A0A0B]/90 via-[#0A0A0B]/45 to-transparent"
          aria-hidden="true"
        />

        <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-8 pb-16 sm:pb-24 pt-28">
          <div className="max-w-2xl space-y-5">
            <p className="text-xs sm:text-sm font-medium tracking-wide text-zinc-300">
              {settings.store_full_name || 'WARRATH Motorcycle Club'} · Malaysia
            </p>
            <h1 className="font-display text-[clamp(2.5rem,5vw,4.25rem)] font-bold leading-[1.03] tracking-tight text-white">
              {heroHeadline}
            </h1>
            <p className="text-base sm:text-lg text-zinc-300 leading-relaxed max-w-xl">
              {heroSubheadline}
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                to="/shop"
                className="h-12 px-7 bg-[#C81E1E] text-white text-sm font-semibold inline-flex items-center gap-2 hover:bg-[#A61616] transition-colors whitespace-nowrap"
              >
                {settings.hero_primary_cta || 'Shop Collection'}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/category/limited-edition"
                className="h-12 px-7 bg-[#0A0A0B]/70 border border-zinc-500 text-zinc-100 text-sm font-medium inline-flex items-center hover:border-white hover:text-white transition-colors whitespace-nowrap"
              >
                {settings.hero_secondary_cta || 'Explore Merchandise'}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Featured Merchandise (Dark Surface) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-8 py-20 sm:py-24">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10 pb-5 border-b border-[#222227]">
          <div className="space-y-1.5">
            <p className="text-xs text-zinc-400">Official Storefront</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
              Featured Merchandise
            </h2>
          </div>
          <Link
            to="/shop"
            className="text-sm font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            View All Products
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        {loadingProducts ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {[0, 1, 2].map((i) => (
              <div key={i} className="border border-[#222227] bg-[#111113]">
                <div className="aspect-[4/3] bg-[#18181B] animate-pulse" />
                <div className="p-4 space-y-2">
                  <div className="h-3 w-20 bg-[#1D1D21] animate-pulse" />
                  <div className="h-5 w-44 bg-[#1D1D21] animate-pulse" />
                  <div className="h-4 w-24 bg-[#1D1D21] animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {featured.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                variant="dark"
                onQuickView={setQuickViewSlug}
              />
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Brand Identity & Categories (Clean White Editorial Contrast) */}
      <section className="bg-[#F5F5F4] text-[#0A0A0B] border-y border-zinc-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-20 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-stretch">
          {/* Official Emblem — preserved at natural unmodified proportions */}
          <div className="lg:col-span-5 bg-[#0A0A0B] border border-zinc-300 flex items-center justify-center p-6 sm:p-8">
            <img
              src="/assets/aistudio/images_92782a4f.jpeg"
              alt="Official WARRATHMC Malaysia club emblem"
              className="max-h-[420px] w-auto object-contain"
              referrerPolicy="no-referrer"
            />
          </div>

          <div className="lg:col-span-7 flex flex-col justify-center space-y-8">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#C81E1E]">Brand Identity</p>
              <h2 className="font-display text-3xl sm:text-5xl font-bold text-[#0A0A0B] leading-[1.08] tracking-tight">
                {settings.about_title || 'WARRATHMC Official Merchandise'}
              </h2>
              <p className="text-base text-zinc-700 leading-relaxed max-w-2xl">
                {settings.about_body ||
                  'Representing WARRATH Motorcycle Club Malaysia. Every piece listed in this store—from heavyweight cotton tees and structured caps to embroidered patches—is managed centrally with verified inventory and MYR checkout.'}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-5 pt-4 border-t border-zinc-300">
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  to={`/category/${cat.slug}`}
                  className="group flex flex-col gap-1 py-1"
                >
                  <span className="text-sm font-semibold text-[#0A0A0B] group-hover:text-[#C81E1E] transition-colors">
                    {cat.name}
                  </span>
                  <span className="text-xs text-zinc-500 font-mono tabular-nums">
                    {cat.product_count ?? 0} {Number(cat.product_count) === 1 ? 'item' : 'items'}
                  </span>
                </Link>
              ))}
            </div>

            <div className="pt-2">
              <Link
                to="/about"
                className="h-11 px-6 bg-[#0A0A0B] text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-[#C81E1E] transition-colors whitespace-nowrap"
              >
                Read More
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Best Sellers & Limited Edition Split */}
      <section className="max-w-7xl mx-auto px-4 sm:px-8 py-20 sm:py-24 space-y-20">
        {limited.length > 0 && (
          <div>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10 pb-5 border-b border-[#222227]">
              <div className="space-y-1.5">
                <p className="text-xs text-[#C81E1E]">Small-Batch Releases</p>
                <h2 className="font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
                  Limited Edition
                </h2>
              </div>
              <Link
                to="/category/limited-edition"
                className="text-sm font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                Explore Limited
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-7 items-stretch">
              {limited.map((item) => (
                <Link
                  key={item.id}
                  to={`/product/${item.slug}`}
                  className="group relative border border-[#222227] bg-[#111113] overflow-hidden flex flex-col justify-end min-h-[360px]"
                >
                  <SafeImage
                    src={item.primary_image}
                    alt={item.name}
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent" />
                  <div className="relative z-10 p-6 sm:p-8 space-y-2">
                    <p className="text-xs text-zinc-300">{item.category_name || 'Limited Release'}</p>
                    <h3 className="font-display text-2xl sm:text-3xl font-semibold text-white">
                      {item.name}
                    </h3>
                    <p className="text-sm text-zinc-300 max-w-md line-clamp-2">
                      {item.short_description}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {bestSellers.length > 0 && (
          <div>
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10 pb-5 border-b border-[#222227]">
              <div className="space-y-1.5">
                <p className="text-xs text-zinc-400">Core Lineup</p>
                <h2 className="font-display text-3xl sm:text-4xl font-semibold text-white tracking-tight">
                  Essentials & Collectibles
                </h2>
              </div>
              <Link
                to="/shop?sort=best_selling"
                className="text-sm font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                Shop All
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {bestSellers.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  variant="dark"
                  onQuickView={setQuickViewSlug}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      <QuickViewModal slug={quickViewSlug} onClose={() => setQuickViewSlug(null)} />
    </>
  );
}
