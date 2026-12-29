import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import { formatMYR, formatDateTime, humanizeStatus, statusColorClasses } from '../../lib/format';
import { PageMeta } from '../../components/PageMeta';

export function AdminOverviewPage() {
  const { token } = useAdminAuth();
  const [days, setDays] = useState(30);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-dashboard', days],
    queryFn: () =>
      apiRequest<{
        summary: {
          verifiedRevenue: number;
          totalOrders: number;
          pendingPayments: number;
          paidOrders: number;
          processingOrders: number;
          shippedOrders: number;
          completedOrders: number;
        };
        lowStock: Array<{
          id: number;
          sku: string;
          size: string;
          colour: string;
          stock_quantity: number;
          reserved_quantity: number;
          product_name: string;
        }>;
        recentOrders: Array<{
          id: number;
          order_number: string;
          customer_name: string;
          total_amount: number;
          order_status: string;
          payment_status: string;
          created_at: string;
        }>;
        salesByDay: Array<{ day: string; revenue: number; orders: number }>;
        chipStatus: {
          configured: boolean;
          testMode: boolean;
          webhookSecretConfigured: boolean;
        };
      }>(`/api/admin/dashboard?days=${days}`, { token }),
  });

  const summary = data?.summary;
  const chartData = (data?.salesByDay || []).map((d) => ({
    day: d.day.slice(5),
    revenueRM: Number((d.revenue / 100).toFixed(2)),
    orders: d.orders,
  }));

  return (
    <>
      <PageMeta title="Admin Overview — WARRATHMC" />
      <div className="space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#1F1F24]">
          <div className="space-y-1">
            <h1 className="font-display text-3xl font-bold text-white">Dashboard Overview</h1>
            <p className="text-xs text-zinc-400">
              Revenue counts verified paid orders only · CHIP Environment:{' '}
              <span className={data?.chipStatus.testMode ? 'text-amber-400 font-medium' : 'text-emerald-400 font-medium'}>
                {data?.chipStatus.testMode ? 'Sandbox' : 'Production'}
              </span>
              {data && !data.chipStatus.configured && (
                <span className="text-zinc-500"> (Credentials pending configuration)</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#141416] border border-[#27272C] self-start sm:self-auto">
            {[7, 30, 90, 365].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                  days === d ? 'bg-white text-[#0A0A0B]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>

        {/* KPI Row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Verified Revenue', value: formatMYR(summary?.verifiedRevenue ?? 0), accent: true },
            { label: 'Total Orders', value: String(summary?.totalOrders ?? 0) },
            { label: 'Pending Payments', value: String(summary?.pendingPayments ?? 0) },
            { label: 'Paid Orders', value: String(summary?.paidOrders ?? 0) },
            { label: 'Processing / Packed', value: String(summary?.processingOrders ?? 0) },
            { label: 'Shipped', value: String(summary?.shippedOrders ?? 0) },
            { label: 'Completed', value: String(summary?.completedOrders ?? 0) },
            { label: 'Low Stock Variants', value: String(data?.lowStock?.length ?? 0) },
          ].map((kpi) => (
            <div key={kpi.label} className="border border-[#222227] bg-[#111113] p-5 space-y-1.5">
              <p className="text-xs text-zinc-400">{kpi.label}</p>
              <p className={`text-2xl font-mono font-semibold tabular-nums ${kpi.accent ? 'text-white' : 'text-zinc-100'}`}>
                {isLoading ? '—' : kpi.value}
              </p>
            </div>
          ))}
        </div>

        {/* Sales Chart + Low Stock */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 border border-[#222227] bg-[#111113] p-6 space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-white">Verified Revenue (MYR)</h2>
              <span className="text-xs text-zinc-500">Last {days} days</span>
            </div>
            {chartData.length === 0 ? (
              <div className="h-60 flex items-center justify-center text-xs text-zinc-500 border border-dashed border-[#27272C]">
                No verified paid transactions in the selected period.
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#222227" />
                    <XAxis dataKey="day" stroke="#71717A" fontSize={11} />
                    <YAxis stroke="#71717A" fontSize={11} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#111113', borderColor: '#27272C', fontSize: 12 }}
                      labelStyle={{ color: '#F4F4F5' }}
                    />
                    <Bar dataKey="revenueRM" name="Revenue (RM)" fill="#C81E1E" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 border border-[#222227] bg-[#111113] p-6 space-y-4">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-white">Low Stock Alerts</h2>
              <Link to="/admin/inventory" className="text-xs text-[#C81E1E] hover:underline">
                Manage Inventory
              </Link>
            </div>
            {!data?.lowStock?.length ? (
              <p className="text-xs text-zinc-500 py-8 text-center">All active variants are above threshold (5 units).</p>
            ) : (
              <div className="divide-y divide-[#1E1E22]">
                {data.lowStock.map((v) => {
                  const avail = v.stock_quantity - v.reserved_quantity;
                  return (
                    <div key={v.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="text-zinc-100 font-medium truncate">{v.product_name}</p>
                        <p className="text-zinc-500 font-mono truncate">
                          {v.colour} / {v.size} · {v.sku}
                        </p>
                      </div>
                      <span className={`font-mono tabular-nums font-semibold shrink-0 ${avail <= 0 ? 'text-red-400' : 'text-amber-400'}`}>
                        {avail} left
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Recent Orders */}
        <div className="border border-[#222227] bg-[#111113] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#1F1F24] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white">Recent Orders</h2>
            <Link to="/admin/orders" className="text-xs text-[#C81E1E] hover:underline">
              View All Orders
            </Link>
          </div>
          {!data?.recentOrders?.length ? (
            <p className="text-xs text-zinc-500 py-10 text-center">
              No orders placed yet. Orders will appear here once customers check out.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1F1F24] text-zinc-400">
                  <tr>
                    <th className="py-3 px-6 font-medium">Order</th>
                    <th className="py-3 px-4 font-medium">Customer</th>
                    <th className="py-3 px-4 font-medium">Order Status</th>
                    <th className="py-3 px-4 font-medium">Payment</th>
                    <th className="py-3 px-4 font-medium text-right">Total</th>
                    <th className="py-3 px-6 font-medium text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1A1E]">
                  {data.recentOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#161619]">
                      <td className="py-3 px-6 font-mono text-white">{o.order_number}</td>
                      <td className="py-3 px-4 text-zinc-300">{o.customer_name}</td>
                      <td className={`py-3 px-4 font-medium ${statusColorClasses(o.order_status)}`}>
                        {humanizeStatus(o.order_status)}
                      </td>
                      <td className={`py-3 px-4 font-medium ${statusColorClasses(o.payment_status)}`}>
                        {humanizeStatus(o.payment_status)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-white">
                        {formatMYR(o.total_amount)}
                      </td>
                      <td className="py-3 px-6 text-right font-mono text-zinc-500 whitespace-nowrap">
                        {formatDateTime(o.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
