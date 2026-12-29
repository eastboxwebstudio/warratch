import { useState, type FormEvent, type ChangeEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Copy, Trash2, Upload, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import { formatMYR, humanizeStatus, statusColorClasses } from '../../lib/format';
import { PageMeta } from '../../components/PageMeta';
import { SafeImage } from '../../components/SafeImage';
import type { Category, Product } from '../../types/store';

interface VariantFormRow {
  id?: number;
  sku: string;
  size: string;
  colour: string;
  priceOverrideRM: string;
  stockQuantity: string;
  isActive: boolean;
}

interface ImageFormRow {
  objectKey: string;
  altText: string;
}

export function AdminProductsPage() {
  const { token } = useAdminAuth();
  const queryClient = useQueryClient();

  const [editingId, setEditingId] = useState<number | 'new' | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState<string>('');
  const [shortDescription, setShortDescription] = useState('');
  const [description, setDescription] = useState('');
  const [basePriceRM, setBasePriceRM] = useState('99.00');
  const [salePriceRM, setSalePriceRM] = useState('');
  const [status, setStatus] = useState<'draft' | 'active' | 'archived'>('draft');
  const [isFeatured, setIsFeatured] = useState(false);
  const [isBestSeller, setIsBestSeller] = useState(false);
  const [isLimitedEdition, setIsLimitedEdition] = useState(false);
  const [images, setImages] = useState<ImageFormRow[]>([]);
  const [variants, setVariants] = useState<VariantFormRow[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const { data: prodData, isLoading } = useQuery({
    queryKey: ['admin-products'],
    queryFn: () => apiRequest<{ products: Product[] }>('/api/admin/products', { token }),
  });

  const { data: catData } = useQuery({
    queryKey: ['admin-categories'],
    queryFn: () => apiRequest<{ categories: Category[] }>('/api/admin/categories', { token }),
  });

  const openNew = () => {
    setEditingId('new');
    setName('');
    setSku('');
    setCategoryId(catData?.categories?.[0]?.id ? String(catData.categories[0].id) : '');
    setShortDescription('');
    setDescription('');
    setBasePriceRM('99.00');
    setSalePriceRM('');
    setStatus('draft');
    setIsFeatured(false);
    setIsBestSeller(false);
    setIsLimitedEdition(false);
    setImages([]);
    setVariants([{ sku: '', size: 'One Size', colour: 'Black', priceOverrideRM: '', stockQuantity: '0', isActive: true }]);
    setError('');
  };

  const openEdit = async (id: number) => {
    setError('');
    const detail = await apiRequest<{
      product: Product;
      images: Array<{ r2_object_key: string; alt_text: string }>;
      variants: Array<{
        id: number;
        sku: string;
        size: string;
        colour: string;
        price_override: number | null;
        stock_quantity: number;
        is_active: number;
      }>;
    }>(`/api/admin/products/${id}`, { token });
    setEditingId(id);
    setName(detail.product.name);
    setSku(detail.product.sku);
    setCategoryId(detail.product.category_id ? String(detail.product.category_id) : '');
    setShortDescription(detail.product.short_description);
    setDescription(detail.product.description || '');
    setBasePriceRM((detail.product.base_price / 100).toFixed(2));
    setSalePriceRM(detail.product.sale_price !== null ? (detail.product.sale_price / 100).toFixed(2) : '');
    setStatus((detail.product.status as 'draft' | 'active' | 'archived') || 'draft');
    setIsFeatured(detail.product.is_featured === 1);
    setIsBestSeller(detail.product.is_best_seller === 1);
    setIsLimitedEdition(detail.product.is_limited_edition === 1);
    setImages(detail.images.map((i) => ({ objectKey: i.r2_object_key, altText: i.alt_text })));
    setVariants(
      detail.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        size: v.size,
        colour: v.colour,
        priceOverrideRM: v.price_override !== null ? (v.price_override / 100).toFixed(2) : '',
        stockQuantity: String(v.stock_quantity),
        isActive: v.is_active === 1,
      }))
    );
  };

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiRequest<{ objectKey: string }>('/api/admin/media/upload', {
        method: 'POST',
        token,
        body: formData,
      });
      setImages((prev) => [...prev, { objectKey: res.objectKey, altText: name || file.name }]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        name,
        sku,
        categoryId: categoryId ? Number(categoryId) : null,
        shortDescription,
        description,
        basePrice: Math.round(Number(basePriceRM) * 100),
        salePrice: salePriceRM.trim() ? Math.round(Number(salePriceRM) * 100) : null,
        status,
        isFeatured,
        isBestSeller,
        isLimitedEdition,
        images,
        variants: variants.map((v) => ({
          id: v.id,
          sku: v.sku.trim() || `${sku}-${v.colour.slice(0, 3).toUpperCase()}-${v.size.toUpperCase()}`,
          size: v.size,
          colour: v.colour,
          priceOverride: v.priceOverrideRM.trim() ? Math.round(Number(v.priceOverrideRM) * 100) : null,
          stockQuantity: Math.max(0, Number(v.stockQuantity) || 0),
          isActive: v.isActive,
        })),
      };

      if (editingId === 'new') {
        await apiRequest('/api/admin/products', { method: 'POST', token, body: JSON.stringify(payload) });
      } else {
        await apiRequest(`/api/admin/products/${editingId}`, { method: 'PATCH', token, body: JSON.stringify(payload) });
      }

      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ['admin-products'] });
      await queryClient.invalidateQueries({ queryKey: ['shop-products'] });
      await queryClient.invalidateQueries({ queryKey: ['featured-products'] });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleDuplicate = async (id: number) => {
    await apiRequest(`/api/admin/products/${id}/duplicate`, { method: 'POST', token });
    await queryClient.invalidateQueries({ queryKey: ['admin-products'] });
  };

  const handleDelete = async (id: number) => {
    await apiRequest(`/api/admin/products/${id}`, { method: 'DELETE', token });
    await queryClient.invalidateQueries({ queryKey: ['admin-products'] });
  };

  const inputClass =
    'w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none';

  return (
    <>
      <PageMeta title="Products — WARRATHMC Admin" />
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#1F1F24]">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">Products</h1>
            <p className="text-xs text-zinc-400">Manage catalog items, pricing (MYR), R2 media uploads, and variants.</p>
          </div>
          <button
            type="button"
            onClick={openNew}
            className="h-10 px-4 bg-[#C81E1E] text-white text-xs font-semibold inline-flex items-center gap-2 hover:bg-[#A61616] cursor-pointer self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" />
            Add Product
          </button>
        </div>

        <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F1F24] text-zinc-400">
              <tr>
                <th className="py-3 px-5 font-medium">Product</th>
                <th className="py-3 px-4 font-medium">SKU</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium text-right">Price</th>
                <th className="py-3 px-4 font-medium text-right">Stock</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1E]">
              {isLoading ? (
                <tr><td colSpan={7} className="py-10 text-center text-zinc-500">Loading products...</td></tr>
              ) : !prodData?.products?.length ? (
                <tr><td colSpan={7} className="py-10 text-center text-zinc-500">No products yet.</td></tr>
              ) : (
                prodData.products.map((p) => (
                  <tr key={p.id} className="hover:bg-[#161619]">
                    <td className="py-3 px-5 flex items-center gap-3">
                      <div className="w-12 h-9 shrink-0 bg-[#18181B] border border-[#27272C] overflow-hidden">
                        <SafeImage src={p.primary_image} alt={p.name} />
                      </div>
                      <span className="font-medium text-zinc-100">{p.name}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-400">{p.sku}</td>
                    <td className="py-3 px-4 text-zinc-400">{p.category_name || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-white">
                      {formatMYR(p.sale_price ?? p.base_price)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">
                      {p.available_stock ?? 0}
                    </td>
                    <td className={`py-3 px-4 font-medium ${statusColorClasses(p.status || 'draft')}`}>
                      {humanizeStatus(p.status || 'draft')}
                    </td>
                    <td className="py-3 px-5 text-right whitespace-nowrap space-x-3">
                      <button type="button" onClick={() => openEdit(p.id)} className="text-[#C81E1E] font-medium hover:underline cursor-pointer">
                        Edit
                      </button>
                      <button type="button" onClick={() => handleDuplicate(p.id)} title="Duplicate" className="text-zinc-400 hover:text-white cursor-pointer">
                        <Copy className="w-3.5 h-3.5 inline" />
                      </button>
                      <button type="button" onClick={() => handleDelete(p.id)} title="Delete" className="text-zinc-500 hover:text-red-400 cursor-pointer">
                        <Trash2 className="w-3.5 h-3.5 inline" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Product Editor Drawer */}
      {editingId !== null && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/75">
          <form onSubmit={handleSave} className="w-full max-w-2xl bg-[#0E0E10] border-l border-[#27272C] h-full overflow-y-auto p-6 space-y-6">
            <div className="flex items-center justify-between border-b border-[#222227] pb-4">
              <h2 className="font-display text-2xl font-semibold text-white">
                {editingId === 'new' ? 'Create Product' : 'Edit Product'}
              </h2>
              <button type="button" onClick={() => setEditingId(null)} className="text-zinc-400 hover:text-white p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="text-[11px] text-zinc-400 block mb-1">Product Name *</label>
                <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Base SKU *</label>
                <input required type="text" value={sku} onChange={(e) => setSku(e.target.value)} className={`${inputClass} font-mono`} />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Category</label>
                <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className={inputClass}>
                  <option value="">Uncategorised</option>
                  {catData?.categories?.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Base Price (RM) *</label>
                <input required type="number" step="0.01" min="0" value={basePriceRM} onChange={(e) => setBasePriceRM(e.target.value)} className={`${inputClass} font-mono`} />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Sale Price (RM, optional)</label>
                <input type="number" step="0.01" min="0" value={salePriceRM} onChange={(e) => setSalePriceRM(e.target.value)} className={`${inputClass} font-mono`} />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Status</label>
                <select value={status} onChange={(e) => setStatus(e.target.value as 'draft' | 'active' | 'archived')} className={inputClass}>
                  <option value="draft">Draft</option>
                  <option value="active">Active (Published)</option>
                  <option value="archived">Archived</option>
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-4 text-xs text-zinc-300">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} className="accent-[#C81E1E]" /> Featured
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={isBestSeller} onChange={(e) => setIsBestSeller(e.target.checked)} className="accent-[#C81E1E]" /> Best Seller
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={isLimitedEdition} onChange={(e) => setIsLimitedEdition(e.target.checked)} className="accent-[#C81E1E]" /> Limited
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] text-zinc-400 block mb-1">Short Description</label>
                <input type="text" value={shortDescription} onChange={(e) => setShortDescription(e.target.value)} className={inputClass} />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[11px] text-zinc-400 block mb-1">Full Description</label>
                <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full p-3 bg-[#141416] border border-[#2A2A30] text-xs text-white" />
              </div>
            </div>

            {/* R2 Image Upload */}
            <div className="space-y-3 pt-4 border-t border-[#222227]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">Product Images (JPEG / PNG / WebP, max 5MB)</h3>
                <label className="h-8 px-3 border border-[#2E2E35] text-xs text-zinc-200 inline-flex items-center gap-1.5 hover:border-white cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {uploading ? 'Uploading...' : 'Upload Image'}
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} className="hidden" disabled={uploading} />
                </label>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {images.map((img, i) => (
                  <div key={i} className="relative border border-[#27272C] bg-[#141416]">
                    <div className="aspect-[4/3]">
                      <SafeImage src={img.objectKey} alt={img.altText} />
                    </div>
                    <button
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))}
                      className="absolute top-1 right-1 w-6 h-6 bg-black/80 text-white inline-flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Variants */}
            <div className="space-y-3 pt-4 border-t border-[#222227]">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-white">Variants</h3>
                <button
                  type="button"
                  onClick={() =>
                    setVariants((prev) => [...prev, { sku: '', size: 'M', colour: 'Black', priceOverrideRM: '', stockQuantity: '0', isActive: true }])
                  }
                  className="text-xs text-[#C81E1E] hover:underline cursor-pointer"
                >
                  + Add Variant
                </button>
              </div>
              <div className="space-y-2">
                {variants.map((v, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      placeholder="SKU"
                      value={v.sku}
                      onChange={(e) => setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, sku: e.target.value } : r)))}
                      className={`${inputClass} col-span-3 font-mono`}
                    />
                    <input
                      placeholder="Colour"
                      value={v.colour}
                      onChange={(e) => setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, colour: e.target.value } : r)))}
                      className={`${inputClass} col-span-3`}
                    />
                    <input
                      placeholder="Size"
                      value={v.size}
                      onChange={(e) => setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, size: e.target.value } : r)))}
                      className={`${inputClass} col-span-2`}
                    />
                    <input
                      placeholder="RM"
                      type="number"
                      step="0.01"
                      value={v.priceOverrideRM}
                      onChange={(e) => setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, priceOverrideRM: e.target.value } : r)))}
                      className={`${inputClass} col-span-2 font-mono`}
                    />
                    <input
                      placeholder="Qty"
                      type="number"
                      min="0"
                      value={v.stockQuantity}
                      onChange={(e) => setVariants((prev) => prev.map((r, i) => (i === idx ? { ...r, stockQuantity: e.target.value } : r)))}
                      className={`${inputClass} col-span-2 font-mono`}
                    />
                  </div>
                ))}
              </div>
            </div>

            {error && <p className="text-xs text-red-400">{error}</p>}

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#222227]">
              <button type="button" onClick={() => setEditingId(null)} className="h-10 px-5 border border-[#2E2E35] text-xs text-zinc-300 cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="h-10 px-6 bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61616] disabled:opacity-50 cursor-pointer">
                {saving ? 'Saving...' : 'Save Product'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
