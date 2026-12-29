import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import { formatMYR, formatDateTime } from '../../lib/format';
import { PageMeta } from '../../components/PageMeta';

export function AdminCustomersPage() {
  const { token } = useAdminAuth();
  const [search, setSearch] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-customers', search],
    queryFn: () =>
      apiRequest<{
        customers: Array<{
          id: number;
          full_name: string;
          email: string;
          phone: string;
          total_orders: number;
          total_spent: number;
          created_at: string;
        }>;
      }>(`/api/admin/customers?search=${encodeURIComponent(search)}`, { token }),
  });

  return (
    <>
      <PageMeta title="Customers — WARRATHMC Admin" />
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#1F1F24]">
          <h1 className="font-display text-3xl font-bold text-white">Customers</h1>
          <p className="text-xs text-zinc-400">Private customer directory with verified spending totals.</p>
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer name or email..."
          className="w-full max-w-md h-10 px-3.5 bg-[#141416] border border-[#27272C] text-xs text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
        />

        <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F1F24] text-zinc-400">
              <tr>
                <th className="py-3 px-5 font-medium">Customer</th>
                <th className="py-3 px-4 font-medium">Email</th>
                <th className="py-3 px-4 font-medium">Phone</th>
                <th className="py-3 px-4 font-medium text-right">Orders</th>
                <th className="py-3 px-4 font-medium text-right">Verified Spent</th>
                <th className="py-3 px-5 font-medium text-right">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1E]">
              {isLoading ? (
                <tr><td colSpan={6} className="py-8 text-center text-zinc-500">Loading...</td></tr>
              ) : !data?.customers?.length ? (
                <tr><td colSpan={6} className="py-8 text-center text-zinc-500">No customers yet.</td></tr>
              ) : (
                data.customers.map((c) => (
                  <tr key={c.id} className="hover:bg-[#161619]">
                    <td className="py-3 px-5 text-zinc-100 font-medium">{c.full_name}</td>
                    <td className="py-3 px-4 text-zinc-400">{c.email}</td>
                    <td className="py-3 px-4 font-mono text-zinc-400">{c.phone}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-zinc-300">{c.total_orders}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-white">{formatMYR(c.total_spent)}</td>
                    <td className="py-3 px-5 text-right font-mono text-zinc-500">{formatDateTime(c.created_at)}</td>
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

export function AdminDiscountsPage() {
  const { token } = useAdminAuth();
  const queryClient = useQueryClient();

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed' | 'free_shipping'>('percentage');
  const [value, setValue] = useState('10');
  const [minRM, setMinRM] = useState('0');
  const [err, setErr] = useState('');

  const { data } = useQuery({
    queryKey: ['admin-discounts'],
    queryFn: () =>
      apiRequest<{
        discounts: Array<{
          id: number;
          code: string;
          discount_type: string;
          discount_value: number;
          minimum_order_amount: number;
          usage_count: number;
          usage_limit: number | null;
          is_active: number;
        }>;
      }>('/api/admin/discounts', { token }),
  });

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const discountValue =
        discountType === 'fixed' ? Math.round(Number(value) * 100) : Math.round(Number(value));
      await apiRequest('/api/admin/discounts', {
        method: 'POST',
        token,
        body: JSON.stringify({
          code,
          discountType,
          discountValue: discountType === 'free_shipping' ? 0 : discountValue,
          minimumOrderAmount: Math.round(Number(minRM) * 100),
          isActive: true,
        }),
      });
      setCode('');
      await queryClient.invalidateQueries({ queryKey: ['admin-discounts'] });
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const toggleActive = async (id: number, isActive: boolean) => {
    await apiRequest(`/api/admin/discounts/${id}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({ isActive }),
    });
    await queryClient.invalidateQueries({ queryKey: ['admin-discounts'] });
  };

  const inputClass = 'w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white focus:border-[#C81E1E] focus:outline-none';

  return (
    <>
      <PageMeta title="Discounts — WARRATHMC Admin" />
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#1F1F24]">
          <h1 className="font-display text-3xl font-bold text-white">Discount Codes</h1>
          <p className="text-xs text-zinc-400">Promotions are strictly validated server-side during checkout.</p>
        </div>

        <form onSubmit={handleCreate} className="border border-[#222227] bg-[#111113] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label className="text-[11px] text-zinc-400 block mb-1">Code *</label>
            <input required value={code} onChange={(e) => setCode(e.target.value)} placeholder="RIDE15" className={`${inputClass} font-mono uppercase`} />
          </div>
          <div className="md:col-span-3">
            <label className="text-[11px] text-zinc-400 block mb-1">Type</label>
            <select value={discountType} onChange={(e) => setDiscountType(e.target.value as 'percentage' | 'fixed' | 'free_shipping')} className={inputClass}>
              <option value="percentage">Percentage (%)</option>
              <option value="fixed">Fixed Amount (RM)</option>
              <option value="free_shipping">Free Shipping</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="text-[11px] text-zinc-400 block mb-1">Value</label>
            <input type="number" step="0.01" min="0" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputClass} font-mono`} disabled={discountType === 'free_shipping'} />
          </div>
          <div className="md:col-span-2">
            <label className="text-[11px] text-zinc-400 block mb-1">Min Order (RM)</label>
            <input type="number" step="0.01" min="0" value={minRM} onChange={(e) => setMinRM(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div className="md:col-span-2">
            <button type="submit" className="w-full h-10 bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61616] cursor-pointer">
              Create Code
            </button>
          </div>
          {err && <p className="md:col-span-12 text-xs text-red-400">{err}</p>}
        </form>

        <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F1F24] text-zinc-400">
              <tr>
                <th className="py-3 px-5 font-medium">Code</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium text-right">Value</th>
                <th className="py-3 px-4 font-medium text-right">Minimum</th>
                <th className="py-3 px-4 font-medium text-right">Used</th>
                <th className="py-3 px-5 font-medium text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1E]">
              {data?.discounts?.map((d) => (
                <tr key={d.id}>
                  <td className="py-3 px-5 font-mono text-white font-semibold">{d.code}</td>
                  <td className="py-3 px-4 text-zinc-400 capitalize">{d.discount_type.replace('_', ' ')}</td>
                  <td className="py-3 px-4 text-right font-mono text-zinc-200">
                    {d.discount_type === 'percentage' ? `${d.discount_value}%` : d.discount_type === 'fixed' ? formatMYR(d.discount_value) : 'Free Shipping'}
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-zinc-400">{formatMYR(d.minimum_order_amount)}</td>
                  <td className="py-3 px-4 text-right font-mono text-zinc-400">{d.usage_count}{d.usage_limit ? ` / ${d.usage_limit}` : ''}</td>
                  <td className="py-3 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => toggleActive(d.id, d.is_active !== 1)}
                      className={`font-medium cursor-pointer ${d.is_active === 1 ? 'text-emerald-400' : 'text-zinc-500'}`}
                    >
                      {d.is_active === 1 ? 'Active' : 'Inactive'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
