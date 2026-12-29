import { useState, useEffect } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, SlidersHorizontal } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { PageMeta } from '../components/PageMeta';
import { ProductCard } from '../components/ProductCard';
import { QuickViewModal } from '../components/QuickViewModal';
import type { Category, Product } from '../types/store';

export function ShopPage() {
  const { slug: categorySlug } = useParams<{ slug?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [sort, setSort] = useState(searchParams.get('sort') || 'featured');
  const [inStockOnly, setInStockOnly] = useState(searchParams.get('availability') === 'in_stock');
  const [maxPrice, setMaxPrice] = useState(searchParams.get('maxPrice') || '');
  const [page, setPage] = useState(1);
  const [quickViewSlug, setQuickViewSlug] = useState<string | null>(null);

  const activeCategory = categorySlug || searchParams.get('category') || '';

  useEffect(() => {
    setPage(1);
  }, [activeCategory, sort, inStockOnly, maxPrice, searchInput]);

  const { data: catData } = useQuery({
    queryKey: ['public-categories'],
    queryFn: () => apiRequest<{ categories: Category[] }>('/api/categories'),
  });

  const queryStr = new URLSearchParams();
  if (searchInput.trim()) queryStr.set('search', searchInput.trim());
  if (activeCategory) queryStr.set('category', activeCategory);
  if (sort) queryStr.set('sort', sort);
  if (inStockOnly) queryStr.set('availability', 'in_stock');
  if (maxPrice && Number(maxPrice) > 0) queryStr.set('maxPrice', maxPrice);
  queryStr.set('page', String(page));
  queryStr.set('limit', '12');

  const { data, isLoading } = useQuery({
    queryKey: ['shop-products', queryStr.toString()],
    queryFn: () =>
      apiRequest<{
        products: Product[];
        pagination: { page: number; limit: number; total: number; totalPages: number };
      }>(`/api/products?${queryStr.toString()}`),
  });

  const categories = catData?.categories || [];
  const currentCategory = categories.find((c) => c.slug === activeCategory);
  const products = data?.products || [];
  const pagination = data?.pagination;

  const setCategoryFilter = (nextSlug: string) => {
    const next = new URLSearchParams(searchParams);
    if (nextSlug) next.set('category', nextSlug);
    else next.delete('category');
    setSearchParams(next);
  };

  return (
    <>
      <PageMeta
        title={`${currentCategory ? currentCategory.name : 'Shop All'} — WARRATHMC Official Store`}
        description={
          currentCategory?.description ||
          'Browse official WARRATHMC Malaysia merchandise. Filter by category, price, and availability.'
        }
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-16">
        <div className="pb-8 border-b border-[#222227] flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2">
            <p className="text-xs text-zinc-400">
              Store <span className="mx-1.5" aria-hidden="true">/</span>
              {currentCategory ? currentCategory.name : 'All Merchandise'}
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold text-white tracking-tight">
              {currentCategory ? currentCategory.name : 'Official Catalogue'}
            </h1>
            {currentCategory?.description && (
              <p className="text-sm text-zinc-400 max-w-xl">{currentCategory.description}</p>
            )}
          </div>
          <p className="text-xs font-mono tabular-nums text-zinc-400">
            {pagination?.total ?? 0} {pagination?.total === 1 ? 'product' : 'products'}
          </p>
        </div>

        {/* Interactive Filter Bar */}
        <div className="py-6 border-b border-[#1E1E22] space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCategoryFilter('')}
              className={`px-3.5 py-2 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                !activeCategory
                  ? 'bg-white text-[#0A0A0B] border-white'
                  : 'border-[#27272C] text-zinc-300 hover:border-zinc-500'
              }`}
            >
              All
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.slug)}
                className={`px-3.5 py-2 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                  activeCategory === cat.slug
                    ? 'bg-white text-[#0A0A0B] border-white'
                    : 'border-[#27272C] text-zinc-300 hover:border-zinc-500'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="flex flex-col md:flex-row items-stretch md:items-center gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search by product name or SKU..."
                className="w-full h-10 pl-10 pr-4 bg-[#141416] border border-[#27272C] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 text-xs text-zinc-400">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <label htmlFor="max-price" className="sr-only">Max price MYR</label>
                <input
                  id="max-price"
                  type="number"
                  min={0}
                  step={10}
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  placeholder="Max RM"
                  className="w-24 h-10 px-3 bg-[#141416] border border-[#27272C] text-xs font-mono text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 h-10 px-3 border border-[#27272C] bg-[#141416] cursor-pointer select-none whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                  className="accent-[#C81E1E]"
                />
                In stock only
              </label>

              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort products"
                className="h-10 px-3 bg-[#141416] border border-[#27272C] text-xs text-zinc-200 focus:border-[#C81E1E] focus:outline-none cursor-pointer"
              >
                <option value="featured">Sort: Featured</option>
                <option value="latest">Sort: Latest</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="best_selling">Best Selling</option>
              </select>
            </div>
          </div>
        </div>

        {/* Product Grid */}
        <div className="pt-10">
          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {[0, 1, 2, 3, 4, 5].map((i) => (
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
          ) : products.length === 0 ? (
            <div className="py-20 text-center border border-[#222227] bg-[#111113]">
              <p className="text-zinc-200 font-medium mb-1">No products matched your filters</p>
              <p className="text-sm text-zinc-400 mb-6">
                Try clearing your search term, price limit, or category filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  setMaxPrice('');
                  setInStockOnly(false);
                  setCategoryFilter('');
                }}
                className="h-10 px-5 border border-zinc-500 text-xs font-medium text-white hover:border-white cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
              {products.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  onQuickView={setQuickViewSlug}
                />
              ))}
            </div>
          )}
        </div>

        {/* Pagination */}
        {pagination && pagination.totalPages > 1 && (
          <div className="mt-12 flex items-center justify-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="h-10 px-4 border border-[#27272C] text-xs text-zinc-300 disabled:opacity-30 hover:border-white cursor-pointer"
            >
              Previous
            </button>
            <span className="px-4 text-xs font-mono tabular-nums text-zinc-400">
              Page {pagination.page} of {pagination.totalPages}
            </span>
            <button
              type="button"
              disabled={page >= pagination.totalPages}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="h-10 px-4 border border-[#27272C] text-xs text-zinc-300 disabled:opacity-30 hover:border-white cursor-pointer"
            >
              Next
            </button>
          </div>
        )}
      </div>

      <QuickViewModal slug={quickViewSlug} onClose={() => setQuickViewSlug(null)} />
    </>
  );
}
