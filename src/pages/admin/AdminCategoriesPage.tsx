import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import { PageMeta } from '../../components/PageMeta';
import type { Category } from '../../types/store';

export function AdminCategoriesPage() {
  const { token } = useAdminAuth();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState('10');
  const [err, setErr] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-categories'],
    queryFn: () => apiRequest<{ categories: Category[] }>('/api/admin/categories', { token }),
  });

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        token,
        body: JSON.stringify({ name, description, sortOrder: Number(sortOrder) || 0, isActive: true }),
      });
      setName('');
      setDescription('');
      await queryClient.invalidateQueries({ queryKey: ['admin-categories'] });
      await queryClient.invalidateQueries({ queryKey: ['public-categories'] });
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const toggleActive = async (cat: Category) => {
    await apiRequest(`/api/admin/categories/${cat.id}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ isActive: cat.is_active !== 1 }),
    });
    await queryClient.invalidateQueries({ queryKey: ['admin-categories'] });
    await queryClient.invalidateQueries({ queryKey: ['public-categories'] });
  };

  const handleDelete = async (id: number) => {
    await apiRequest(`/api/admin/categories/${id}`, { method: 'DELETE', token });
    await queryClient.invalidateQueries({ queryKey: ['admin-categories'] });
    await queryClient.invalidateQueries({ queryKey: ['public-categories'] });
  };

  const inputClass = 'w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white focus:border-[#C81E1E] focus:outline-none';

  return (
    <>
      <PageMeta title="Categories — WARRATHMC Admin" />
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#1F1F24]">
          <h1 className="font-display text-3xl font-bold text-white">Categories</h1>
          <p className="text-xs text-zinc-400">Create, reorder, activate, or remove product categories dynamically.</p>
        </div>

        <form onSubmit={handleCreate} className="border border-[#222227] bg-[#111113] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="text-[11px] text-zinc-400 block mb-1">Category Name *</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Riding Gloves" className={inputClass} />
          </div>
          <div className="md:col-span-5">
            <label className="text-[11px] text-zinc-400 block mb-1">Description</label>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
          </div>
          <div className="md:col-span-2">
            <label className="text-[11px] text-zinc-400 block mb-1">Order</label>
            <input type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div className="md:col-span-2">
            <button type="submit" className="w-full h-10 bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61616] cursor-pointer">
              Add Category
            </button>
          </div>
          {err && <p className="md:col-span-12 text-xs text-red-400">{err}</p>}
        </form>

        <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F1F24] text-zinc-400">
              <tr>
                <th className="py-3 px-5 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Slug</th>
                <th className="py-3 px-4 font-medium text-right">Order</th>
                <th className="py-3 px-4 font-medium text-right">Products</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1E]">
              {isLoading ? (
                <tr><td colSpan={6} className="py-8 text-center text-zinc-500">Loading...</td></tr>
              ) : (
                data?.categories?.map((cat) => (
                  <tr key={cat.id} className="hover:bg-[#161619]">
                    <td className="py-3 px-5 text-zinc-100 font-medium">{cat.name}</td>
                    <td className="py-3 px-4 font-mono text-zinc-400">{cat.slug}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">{cat.sort_order}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">{cat.product_count ?? 0}</td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => toggleActive(cat)}
                        className={`font-medium cursor-pointer ${cat.is_active === 1 ? 'text-emerald-400' : 'text-zinc-500'}`}
                      >
                        {cat.is_active === 1 ? 'Active' : 'Hidden'}
                      </button>
                    </td>
                    <td className="py-3 px-5 text-right">
                      <button type="button" onClick={() => handleDelete(cat.id)} className="text-zinc-500 hover:text-red-400 cursor-pointer">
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
    </>
  );
}
