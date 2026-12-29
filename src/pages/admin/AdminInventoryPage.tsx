import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import { formatDateTime } from '../../lib/format';
import { PageMeta } from '../../components/PageMeta';

export function AdminInventoryPage() {
  const { token } = useAdminAuth();
  const queryClient = useQueryClient();

  const [variantId, setVariantId] = useState<string>('');
  const [delta, setDelta] = useState('10');
  const [movementType, setMovementType] = useState<'restock' | 'adjustment' | 'return'>('restock');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-inventory'],
    queryFn: () =>
      apiRequest<{
        variants: Array<{
          id: number;
          sku: string;
          size: string;
          colour: string;
          stock_quantity: number;
          reserved_quantity: number;
          product_name: string;
        }>;
        movements: Array<{
          id: number;
          sku: string;
          product_name: string;
          movement_type: string;
          quantity: number;
          reason: string;
          admin_name: string | null;
          created_at: string;
        }>;
      }>('/api/admin/inventory', { token }),
  });

  const handleAdjust = async (e: FormEvent) => {
    e.preventDefault();
    setMsg('');
    setErr('');
    try {
      await apiRequest('/api/admin/inventory/adjust', {
        method: 'POST',
        token,
        body: JSON.stringify({
          variantId: Number(variantId),
          quantityDelta: Number(delta),
          movementType,
          reason,
        }),
      });
      setMsg('Inventory updated.');
      setReason('');
      await queryClient.invalidateQueries({ queryKey: ['admin-inventory'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    } catch (error) {
      setErr((error as Error).message);
    }
  };

  const inputClass =
    'w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white focus:border-[#C81E1E] focus:outline-none';

  return (
    <>
      <PageMeta title="Inventory — WARRATHMC Admin" />
      <div className="space-y-8">
        <div className="pb-5 border-b border-[#1F1F24]">
          <h1 className="font-display text-3xl font-bold text-white">Inventory Management</h1>
          <p className="text-xs text-zinc-400">Track stock at variant level with atomic reservations and movement audit logs.</p>
        </div>

        <form onSubmit={handleAdjust} className="border border-[#222227] bg-[#111113] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4">
            <label className="text-[11px] text-zinc-400 block mb-1">Variant</label>
            <select required value={variantId} onChange={(e) => setVariantId(e.target.value)} className={inputClass}>
              <option value="">Select variant...</option>
              {data?.variants?.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.product_name} — {v.colour}/{v.size} ({v.sku})
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="text-[11px] text-zinc-400 block mb-1">Type</label>
            <select value={movementType} onChange={(e) => setMovementType(e.target.value as 'restock' | 'adjustment' | 'return')} className={inputClass}>
              <option value="restock">Restock</option>
              <option value="adjustment">Adjustment</option>
              <option value="return">Return</option>
            </select>
          </div>
          <div className="md:col-span-1">
            <label className="text-[11px] text-zinc-400 block mb-1">Delta</label>
            <input required type="number" value={delta} onChange={(e) => setDelta(e.target.value)} className={`${inputClass} font-mono`} />
          </div>
          <div className="md:col-span-3">
            <label className="text-[11px] text-zinc-400 block mb-1">Reason</label>
            <input required type="text" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Supplier delivery" className={inputClass} />
          </div>
          <div className="md:col-span-2">
            <button type="submit" className="w-full h-10 bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61616] cursor-pointer">
              Apply
            </button>
          </div>
          {(msg || err) && (
            <p className={`md:col-span-12 text-xs ${msg ? 'text-emerald-400' : 'text-red-400'}`}>{msg || err}</p>
          )}
        </form>

        <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F1F24] text-zinc-400">
              <tr>
                <th className="py-3 px-5 font-medium">Product</th>
                <th className="py-3 px-4 font-medium">Variant</th>
                <th className="py-3 px-4 font-medium">SKU</th>
                <th className="py-3 px-4 font-medium text-right">On Hand</th>
                <th className="py-3 px-4 font-medium text-right">Reserved</th>
                <th className="py-3 px-5 font-medium text-right">Available</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1E]">
              {isLoading ? (
                <tr><td colSpan={6} className="py-8 text-center text-zinc-500">Loading inventory...</td></tr>
              ) : (
                data?.variants?.map((v) => {
                  const avail = v.stock_quantity - v.reserved_quantity;
                  return (
                    <tr key={v.id} className="hover:bg-[#161619]">
                      <td className="py-2.5 px-5 text-zinc-100">{v.product_name}</td>
                      <td className="py-2.5 px-4 text-zinc-400">{v.colour} / {v.size}</td>
                      <td className="py-2.5 px-4 font-mono text-zinc-400">{v.sku}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-200">{v.stock_quantity}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-zinc-500">{v.reserved_quantity}</td>
                      <td className={`py-2.5 px-5 text-right font-mono tabular-nums font-semibold ${avail <= 0 ? 'text-red-400' : avail <= 5 ? 'text-amber-400' : 'text-emerald-400'}`}>
                        {avail}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
          <div className="px-5 py-3.5 border-b border-[#1F1F24] text-xs font-semibold text-white">
            Inventory Movement History
          </div>
          {!data?.movements?.length ? (
            <p className="py-8 text-center text-xs text-zinc-500">No inventory movements logged yet.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#1F1F24] text-zinc-400">
                <tr>
                  <th className="py-2.5 px-5 font-medium">SKU</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium text-right">Qty</th>
                  <th className="py-2.5 px-4 font-medium">Reason</th>
                  <th className="py-2.5 px-5 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A1A1E]">
                {data.movements.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2.5 px-5 font-mono text-zinc-300">{m.sku}</td>
                    <td className="py-2.5 px-4 text-zinc-400 capitalize">{m.movement_type}</td>
                    <td className={`py-2.5 px-4 text-right font-mono tabular-nums ${m.quantity >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {m.quantity >= 0 ? `+${m.quantity}` : m.quantity}
                    </td>
                    <td className="py-2.5 px-4 text-zinc-400">{m.reason}</td>
                    <td className="py-2.5 px-5 text-right font-mono text-zinc-500">{formatDateTime(m.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
