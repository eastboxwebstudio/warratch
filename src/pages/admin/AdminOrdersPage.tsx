import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Printer, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import { formatMYR, formatDateTime, humanizeStatus, statusColorClasses, parseShippingAddress } from '../../lib/format';
import { PageMeta } from '../../components/PageMeta';
import type { OrderRecord } from '../../types/store';

export function AdminOrdersPage() {
  const { token, admin } = useAdminAuth();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

  const [nextStatus, setNextStatus] = useState('');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [courierName, setCourierName] = useState('');
  const [internalNote, setInternalNote] = useState('');
  const [historyNote, setHistoryNote] = useState('');
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');

  const params = new URLSearchParams();
  if (search.trim()) params.set('search', search.trim());
  if (statusFilter) params.set('status', statusFilter);
  if (paymentFilter) params.set('paymentStatus', paymentFilter);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-orders', params.toString()],
    queryFn: () => apiRequest<{ orders: OrderRecord[] }>(`/api/admin/orders?${params.toString()}`, { token }),
  });

  const { data: detail, refetch: refetchDetail } = useQuery({
    queryKey: ['admin-order-detail', selectedOrderId],
    queryFn: async () => {
      const res = await apiRequest<{
        order: OrderRecord;
        items: Array<{
          id: number;
          product_name_snapshot: string;
          sku_snapshot: string;
          variant_snapshot: string;
          unit_price: number;
          quantity: number;
          line_total: number;
        }>;
        payments: Array<{
          id: number;
          provider_purchase_id: string;
          amount: number;
          payment_status: string;
          paid_at: string | null;
        }>;
        history: Array<{
          id: number;
          previous_status: string | null;
          new_status: string;
          admin_name: string | null;
          notes: string;
          created_at: string;
        }>;
      }>(`/api/admin/orders/${selectedOrderId}`, { token });
      setNextStatus(res.order.order_status);
      setTrackingNumber(res.order.tracking_number || '');
      setCourierName(res.order.courier_name || '');
      setInternalNote(res.order.internal_note || '');
      setHistoryNote('');
      return res;
    },
    enabled: Boolean(selectedOrderId),
  });

  const handleExportCsv = async () => {
    const res = await fetch('/api/admin/orders/export.csv', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'warrathmc-orders.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUpdateOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrderId) return;
    setActionMessage('');
    setActionError('');
    try {
      await apiRequest(`/api/admin/orders/${selectedOrderId}/status`, {
        method: 'PATCH',
        token,
        body: JSON.stringify({
          orderStatus: nextStatus,
          trackingNumber,
          courierName,
          internalNote,
          historyNote,
        }),
      });
      setActionMessage('Order updated.');
      await refetchDetail();
      await queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const handleSandboxWebhook = async (status: 'paid' | 'failed' | 'refunded') => {
    if (!selectedOrderId) return;
    setActionMessage('');
    setActionError('');
    try {
      await apiRequest(`/api/admin/orders/${selectedOrderId}/simulate-chip-webhook`, {
        method: 'POST',
        token,
        body: JSON.stringify({ status }),
      });
      setActionMessage(`Sandbox CHIP webhook (${status}) processed.`);
      await refetchDetail();
      await queryClient.invalidateQueries({ queryKey: ['admin-orders'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-dashboard'] });
    } catch (err) {
      setActionError((err as Error).message);
    }
  };

  const orders = data?.orders || [];
  const address = detail?.order ? parseShippingAddress(detail.order.shipping_address_json) : null;

  return (
    <>
      <PageMeta title="Orders — WARRATHMC Admin" />
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#1F1F24]">
          <div>
            <h1 className="font-display text-3xl font-bold text-white">Orders</h1>
            <p className="text-xs text-zinc-400">Manage fulfilment, courier tracking, and payment verification history.</p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-10 px-4 border border-[#2E2E35] text-xs font-medium text-zinc-200 inline-flex items-center gap-2 hover:border-white cursor-pointer whitespace-nowrap self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>

        <div className="flex flex-col md:flex-row gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order #, customer, or email..."
            className="flex-1 h-10 px-3.5 bg-[#141416] border border-[#27272C] text-xs text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-10 px-3 bg-[#141416] border border-[#27272C] text-xs text-zinc-200"
          >
            <option value="">All Order Statuses</option>
            <option value="pending_payment">Pending Payment</option>
            <option value="paid">Paid</option>
            <option value="processing">Processing</option>
            <option value="packed">Packed</option>
            <option value="shipped">Shipped</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="refunded">Refunded</option>
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="h-10 px-3 bg-[#141416] border border-[#27272C] text-xs text-zinc-200"
          >
            <option value="">All Payment Statuses</option>
            <option value="pending">Pending</option>
            <option value="paid">Paid</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>

        <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#1F1F24] text-zinc-400">
              <tr>
                <th className="py-3 px-5 font-medium">Order Number</th>
                <th className="py-3 px-4 font-medium">Customer</th>
                <th className="py-3 px-4 font-medium">Order Status</th>
                <th className="py-3 px-4 font-medium">Payment</th>
                <th className="py-3 px-4 font-medium text-right">Total</th>
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A1A1E]">
              {isLoading ? (
                <tr><td colSpan={7} className="py-10 text-center text-zinc-500">Loading orders...</td></tr>
              ) : orders.length === 0 ? (
                <tr><td colSpan={7} className="py-10 text-center text-zinc-500">No orders found.</td></tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} className="hover:bg-[#161619]">
                    <td className="py-3 px-5 font-mono text-white">{o.order_number}</td>
                    <td className="py-3 px-4">
                      <span className="text-zinc-200 block">{o.customer_name}</span>
                      <span className="text-zinc-500">{o.customer_email}</span>
                    </td>
                    <td className={`py-3 px-4 font-medium ${statusColorClasses(o.order_status)}`}>
                      {humanizeStatus(o.order_status)}
                    </td>
                    <td className={`py-3 px-4 font-medium ${statusColorClasses(o.payment_status)}`}>
                      {humanizeStatus(o.payment_status)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-white">{formatMYR(o.total_amount)}</td>
                    <td className="py-3 px-4 font-mono text-zinc-500 whitespace-nowrap">{formatDateTime(o.created_at)}</td>
                    <td className="py-3 px-5 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setActionMessage('');
                          setActionError('');
                          setSelectedOrderId(o.id);
                        }}
                        className="text-xs font-medium text-[#C81E1E] hover:underline cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Order Detail Drawer */}
      {selectedOrderId && detail && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/70">
          <div className="w-full max-w-2xl bg-[#0E0E10] border-l border-[#27272C] h-full overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between border-b border-[#222227] pb-4 no-print">
              <div>
                <p className="text-xs font-mono text-zinc-400">{detail.order.order_number}</p>
                <h2 className="font-display text-2xl font-semibold text-white">{detail.order.customer_name}</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="h-9 px-3 border border-[#2E2E35] text-xs text-zinc-300 inline-flex items-center gap-1.5 hover:border-white cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedOrderId(null)}
                  className="w-9 h-9 inline-flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <span className="text-zinc-500 block">Order Status</span>
                <span className={`font-semibold ${statusColorClasses(detail.order.order_status)}`}>
                  {humanizeStatus(detail.order.order_status)}
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block">Payment Status</span>
                <span className={`font-semibold ${statusColorClasses(detail.order.payment_status)}`}>
                  {humanizeStatus(detail.order.payment_status)}
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block">Total Amount</span>
                <span className="font-mono text-white font-semibold">{formatMYR(detail.order.total_amount)}</span>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <span className="text-zinc-500 block">Shipping</span>
                <span className="text-zinc-300">
                  {detail.order.customer_email} · {detail.order.customer_phone} · {address?.addressLine1}, {address?.postcode} {address?.city}, {address?.state}
                </span>
              </div>
            </div>

            {/* Line Items */}
            <div className="border-t border-[#222227] pt-4 space-y-2">
              <h3 className="text-xs font-semibold text-white">Order Items</h3>
              <div className="divide-y divide-[#1E1E22] text-xs">
                {detail.items.map((item) => (
                  <div key={item.id} className="py-2 flex justify-between gap-4">
                    <div>
                      <p className="text-zinc-200 font-medium">{item.product_name_snapshot}</p>
                      <p className="text-zinc-500 font-mono">
                        {item.variant_snapshot} · {item.sku_snapshot} × {item.quantity}
                      </p>
                    </div>
                    <span className="font-mono text-zinc-200">{formatMYR(item.line_total)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Status Update Form */}
            <form onSubmit={handleUpdateOrder} className="border-t border-[#222227] pt-4 space-y-3 no-print">
              <h3 className="text-xs font-semibold text-white">Update Fulfilment</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Order Status</label>
                  <select
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                    className="w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white"
                  >
                    {['pending_payment', 'paid', 'processing', 'packed', 'shipped', 'completed', 'cancelled', 'refunded'].map((s) => (
                      <option key={s} value={s}>{humanizeStatus(s)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Courier</label>
                  <input
                    type="text"
                    value={courierName}
                    onChange={(e) => setCourierName(e.target.value)}
                    placeholder="e.g. J&T / Pos Laju"
                    className="w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] text-zinc-400 block mb-1">Tracking Number</label>
                  <input
                    type="text"
                    value={trackingNumber}
                    onChange={(e) => setTrackingNumber(e.target.value)}
                    className="w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs font-mono text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] text-zinc-400 block mb-1">Internal Note (Admin only)</label>
                  <textarea
                    rows={2}
                    value={internalNote}
                    onChange={(e) => setInternalNote(e.target.value)}
                    className="w-full p-2.5 bg-[#141416] border border-[#2A2A30] text-xs text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] text-zinc-400 block mb-1">Status History Note (Visible in customer tracking)</label>
                  <input
                    type="text"
                    value={historyNote}
                    onChange={(e) => setHistoryNote(e.target.value)}
                    placeholder="Optional note recorded in timeline"
                    className="w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white"
                  />
                </div>
              </div>
              {actionError && <p className="text-xs text-red-400">{actionError}</p>}
              {actionMessage && <p className="text-xs text-emerald-400">{actionMessage}</p>}
              <button
                type="submit"
                className="h-10 px-5 bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61616] cursor-pointer"
              >
                Save Update
              </button>
            </form>

            {/* Sandbox Webhook Verification Test */}
            {admin?.role === 'super_admin' && (
              <div className="border-t border-[#222227] pt-4 space-y-2 no-print">
                <h3 className="text-xs font-semibold text-amber-400">CHIP Sandbox Webhook Test (Test Mode Only)</h3>
                <p className="text-[11px] text-zinc-500">
                  Dispatches an internal idempotent payment event through the CHIP webhook handler for sandbox QA testing. Automatically disabled when CHIP_TEST_MODE=false.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => handleSandboxWebhook('paid')} className="h-9 px-3 border border-emerald-700 text-xs text-emerald-400 hover:bg-emerald-950/50 cursor-pointer">
                    Simulate Paid
                  </button>
                  <button type="button" onClick={() => handleSandboxWebhook('failed')} className="h-9 px-3 border border-red-800 text-xs text-red-400 hover:bg-red-950/50 cursor-pointer">
                    Simulate Failed
                  </button>
                  <button type="button" onClick={() => handleSandboxWebhook('refunded')} className="h-9 px-3 border border-zinc-600 text-xs text-zinc-300 hover:bg-zinc-900 cursor-pointer">
                    Simulate Refund
                  </button>
                </div>
              </div>
            )}

            {/* Status History */}
            <div className="border-t border-[#222227] pt-4 space-y-2">
              <h3 className="text-xs font-semibold text-white">Status History</h3>
              <ul className="space-y-2 text-xs">
                {detail.history.map((h) => (
                  <li key={h.id} className="flex flex-col sm:flex-row sm:justify-between gap-1 text-zinc-400">
                    <span>
                      <strong className="text-zinc-200">{humanizeStatus(h.new_status)}</strong>
                      {h.admin_name && <span> · {h.admin_name}</span>}
                      {h.notes && <span> — {h.notes}</span>}
                    </span>
                    <span className="font-mono text-zinc-500">{formatDateTime(h.created_at)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
