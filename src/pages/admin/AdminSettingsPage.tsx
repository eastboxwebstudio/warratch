import { useState, useEffect, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import { formatMYR, formatDateTime, humanizeStatus, statusColorClasses } from '../../lib/format';
import { PageMeta } from '../../components/PageMeta';
import type { AdminRole, AdminUser, ShippingZone } from '../../types/store';

export function AdminSettingsPage() {
  const { token, admin } = useAdminAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'content' | 'shipping' | 'payments' | 'users' | 'enquiries'>('content');
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saveMsg, setSaveMsg] = useState('');

  // Admin user creation form
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [newUserRole, setNewUserRole] = useState<AdminRole>('order_manager');
  const [userMsg, setUserMsg] = useState('');

  // Password change
  const [currPass, setCurrPass] = useState('');
  const [nextPass, setNextPass] = useState('');
  const [passMsg, setPassMsg] = useState('');

  const { data } = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () =>
      apiRequest<{
        settings: Record<string, string>;
        shippingZones: ShippingZone[];
        chipStatus: {
          configured: boolean;
          testMode: boolean;
          apiBaseUrl: string;
          webhookSecretConfigured: boolean;
        };
        transactions: Array<{
          id: number;
          order_number: string;
          provider_purchase_id: string;
          amount: number;
          currency: string;
          payment_status: string;
          created_at: string;
        }>;
        messages: Array<{ id: number; name: string; email: string; subject: string; message: string; created_at: string }>;
        subscribers: Array<{ id: number; email: string; created_at: string }>;
      }>('/api/admin/settings', { token }),
  });

  const { data: usersData, refetch: refetchUsers } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiRequest<{ users: AdminUser[] }>('/api/admin/users', { token }),
    enabled: tab === 'users',
  });

  useEffect(() => {
    if (data?.settings) setDraft(data.settings);
  }, [data?.settings]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSaveMsg('');
    await apiRequest('/api/admin/settings', {
      method: 'PATCH',
      token,
      body: JSON.stringify({ settings: draft }),
    });
    setSaveMsg('Settings saved.');
    await queryClient.invalidateQueries({ queryKey: ['public-settings'] });
    await queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
  };

  const handleZoneUpdate = async (zoneId: number, feeRM: string, thresholdRM: string) => {
    await apiRequest(`/api/admin/shipping-zones/${zoneId}`, {
      method: 'PATCH',
      token,
      body: JSON.stringify({
        shippingFee: Math.round(Number(feeRM || 0) * 100),
        freeShippingThreshold: thresholdRM.trim() ? Math.round(Number(thresholdRM) * 100) : null,
      }),
    });
    await queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
    await queryClient.invalidateQueries({ queryKey: ['public-settings'] });
  };

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setUserMsg('');
    try {
      await apiRequest('/api/admin/users', {
        method: 'POST',
        token,
        body: JSON.stringify({ name: newUserName, email: newUserEmail, password: newUserPass, role: newUserRole }),
      });
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPass('');
      setUserMsg('Administrator created.');
      await refetchUsers();
    } catch (err) {
      setUserMsg((err as Error).message);
    }
  };

  const handlePasswordChange = async (e: FormEvent) => {
    e.preventDefault();
    setPassMsg('');
    try {
      await apiRequest('/api/admin/auth/change-password', {
        method: 'POST',
        token,
        body: JSON.stringify({ currentPassword: currPass, newPassword: nextPass }),
      });
      setCurrPass('');
      setNextPass('');
      setPassMsg('Password updated successfully.');
    } catch (err) {
      setPassMsg((err as Error).message);
    }
  };

  const inputClass = 'w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs text-white focus:border-[#C81E1E] focus:outline-none';

  return (
    <>
      <PageMeta title="Content & Settings — WARRATHMC Admin" />
      <div className="space-y-6">
        <div className="pb-5 border-b border-[#1F1F24]">
          <h1 className="font-display text-3xl font-bold text-white">Content &amp; Settings</h1>
          <p className="text-xs text-zinc-400">Configure homepage content, shipping zones, CHIP gateway status, administrators, and enquiries.</p>
        </div>

        <div className="flex flex-wrap gap-1 border-b border-[#1F1F24]">
          {[
            { id: 'content', label: 'Content & SEO' },
            { id: 'shipping', label: 'Shipping Zones' },
            { id: 'payments', label: 'CHIP Payments' },
            { id: 'users', label: 'Admin Users' },
            { id: 'enquiries', label: 'Enquiries & Subscribers' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                tab === t.id ? 'border-[#C81E1E] text-white' : 'border-transparent text-zinc-400 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'content' && (
          <form onSubmit={handleSaveSettings} className="border border-[#222227] bg-[#111113] p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {[
                { key: 'store_name', label: 'Store Wordmark' },
                { key: 'store_full_name', label: 'Full Club / Brand Name' },
                { key: 'announcement_bar', label: 'Announcement Bar Text' },
                { key: 'hero_headline', label: 'Hero Headline' },
                { key: 'hero_subheadline', label: 'Hero Supporting Copy' },
                { key: 'hero_image_url', label: 'Hero Banner Image URL' },
                { key: 'contact_email', label: 'Contact Email' },
                { key: 'contact_phone', label: 'Contact Phone' },
                { key: 'instagram_url', label: 'Instagram URL' },
                { key: 'facebook_url', label: 'Facebook URL' },
                { key: 'seo_default_title', label: 'Default SEO Title' },
                { key: 'seo_default_description', label: 'Default SEO Description' },
              ].map((f) => (
                <div key={f.key}>
                  <label className="text-[11px] text-zinc-400 block mb-1">{f.label}</label>
                  <input
                    type="text"
                    value={draft[f.key] || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    className={inputClass}
                  />
                </div>
              ))}
              <div className="md:col-span-2">
                <label className="text-[11px] text-zinc-400 block mb-1">About Page Content</label>
                <textarea
                  rows={4}
                  value={draft.about_body || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, about_body: e.target.value }))}
                  className="w-full p-3 bg-[#141416] border border-[#2A2A30] text-xs text-white"
                />
              </div>
              <div className="md:col-span-2">
                <label className="text-[11px] text-zinc-400 block mb-1">Physical Address (Optional)</label>
                <input
                  type="text"
                  value={draft.contact_address || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, contact_address: e.target.value }))}
                  className={inputClass}
                />
              </div>
            </div>
            {saveMsg && <p className="text-xs text-emerald-400">{saveMsg}</p>}
            <button type="submit" className="h-10 px-6 bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61616] cursor-pointer">
              Save Content &amp; Settings
            </button>
          </form>
        )}

        {tab === 'shipping' && (
          <div className="space-y-4">
            {data?.shippingZones?.map((z) => (
              <ShippingZoneRow key={z.id} zone={z} onSave={handleZoneUpdate} />
            ))}
          </div>
        )}

        {tab === 'payments' && (
          <div className="space-y-6">
            <div className="border border-[#222227] bg-[#111113] p-6 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs">
              <div>
                <span className="text-zinc-500 block mb-1">Environment</span>
                <span className={`font-semibold ${data?.chipStatus.testMode ? 'text-amber-400' : 'text-emerald-400'}`}>
                  {data?.chipStatus.testMode ? 'SANDBOX / TEST MODE' : 'PRODUCTION'}
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block mb-1">API Credentials</span>
                <span className={`font-semibold ${data?.chipStatus.configured ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {data?.chipStatus.configured ? 'Configured in server env' : 'Pending CHIP_API_KEY / CHIP_BRAND_ID'}
                </span>
              </div>
              <div>
                <span className="text-zinc-500 block mb-1">Webhook Signing Secret</span>
                <span className={`font-semibold ${data?.chipStatus.webhookSecretConfigured ? 'text-emerald-400' : 'text-amber-400'}`}>
                  {data?.chipStatus.webhookSecretConfigured ? 'Configured' : 'Pending CHIP_WEBHOOK_SECRET'}
                </span>
              </div>
              <p className="sm:col-span-3 text-zinc-400">
                API secrets are read strictly from server environment variables and are never exposed in the browser or admin interface.
              </p>
            </div>

            <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
              <div className="px-5 py-3.5 border-b border-[#1F1F24] text-xs font-semibold text-white">
                Payment Transactions
              </div>
              {!data?.transactions?.length ? (
                <p className="py-8 text-center text-xs text-zinc-500">No payment records yet.</p>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#1F1F24] text-zinc-400">
                    <tr>
                      <th className="py-2.5 px-5 font-medium">Order</th>
                      <th className="py-2.5 px-4 font-medium">Purchase ID</th>
                      <th className="py-2.5 px-4 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                      <th className="py-2.5 px-5 font-medium text-right">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A1A1E]">
                    {data.transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="py-2.5 px-5 font-mono text-white">{tx.order_number}</td>
                        <td className="py-2.5 px-4 font-mono text-zinc-400">{tx.provider_purchase_id}</td>
                        <td className={`py-2.5 px-4 font-medium ${statusColorClasses(tx.payment_status)}`}>
                          {humanizeStatus(tx.payment_status)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-white">{formatMYR(tx.amount)}</td>
                        <td className="py-2.5 px-5 text-right font-mono text-zinc-500">{formatDateTime(tx.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-6">
            <form onSubmit={handleCreateUser} className="border border-[#222227] bg-[#111113] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-3">
                <label className="text-[11px] text-zinc-400 block mb-1">Name</label>
                <input required value={newUserName} onChange={(e) => setNewUserName(e.target.value)} className={inputClass} />
              </div>
              <div className="md:col-span-3">
                <label className="text-[11px] text-zinc-400 block mb-1">Email</label>
                <input required type="email" value={newUserEmail} onChange={(e) => setNewUserEmail(e.target.value)} className={inputClass} />
              </div>
              <div className="md:col-span-2">
                <label className="text-[11px] text-zinc-400 block mb-1">Password (10+)</label>
                <input required type="password" minLength={10} value={newUserPass} onChange={(e) => setNewUserPass(e.target.value)} className={inputClass} />
              </div>
              <div className="md:col-span-2">
                <label className="text-[11px] text-zinc-400 block mb-1">Role</label>
                <select value={newUserRole} onChange={(e) => setNewUserRole(e.target.value as AdminRole)} className={inputClass}>
                  <option value="order_manager">Order Manager</option>
                  <option value="product_manager">Product Manager</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <button type="submit" className="w-full h-10 bg-[#C81E1E] text-white text-xs font-semibold cursor-pointer">Add Admin</button>
              </div>
              {userMsg && <p className="md:col-span-12 text-xs text-zinc-300">{userMsg}</p>}
            </form>

            <div className="border border-[#222227] bg-[#111113] overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1F1F24] text-zinc-400">
                  <tr>
                    <th className="py-3 px-5 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Email</th>
                    <th className="py-3 px-4 font-medium">Role</th>
                    <th className="py-3 px-5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A1A1E]">
                  {usersData?.users?.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 px-5 text-white">{u.name}</td>
                      <td className="py-3 px-4 text-zinc-400">{u.email}</td>
                      <td className="py-3 px-4 text-zinc-300">{humanizeStatus(u.role)}</td>
                      <td className="py-3 px-5 text-right">
                        <button
                          type="button"
                          disabled={u.id === admin?.id}
                          onClick={async () => {
                            await apiRequest(`/api/admin/users/${u.id}`, {
                              method: 'PATCH',
                              token,
                              body: JSON.stringify({ isActive: u.is_active !== 1 }),
                            });
                            await refetchUsers();
                          }}
                          className={`font-medium disabled:opacity-40 cursor-pointer ${u.is_active === 1 ? 'text-emerald-400' : 'text-zinc-500'}`}
                        >
                          {u.is_active === 1 ? 'Active' : 'Inactive'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form onSubmit={handlePasswordChange} className="border border-[#222227] bg-[#111113] p-5 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
              <div className="md:col-span-4">
                <label className="text-[11px] text-zinc-400 block mb-1">Current Password</label>
                <input required type="password" value={currPass} onChange={(e) => setCurrPass(e.target.value)} className={inputClass} />
              </div>
              <div className="md:col-span-4">
                <label className="text-[11px] text-zinc-400 block mb-1">New Password (10+)</label>
                <input required type="password" minLength={10} value={nextPass} onChange={(e) => setNextPass(e.target.value)} className={inputClass} />
              </div>
              <div className="md:col-span-4">
                <button type="submit" className="w-full h-10 border border-zinc-500 text-white text-xs font-medium hover:border-white cursor-pointer">
                  Change My Password
                </button>
              </div>
              {passMsg && <p className="md:col-span-12 text-xs text-zinc-300">{passMsg}</p>}
            </form>
          </div>
        )}

        {tab === 'enquiries' && (
          <div className="space-y-6">
            <div className="border border-[#222227] bg-[#111113] p-5 space-y-3">
              <h2 className="text-xs font-semibold text-white">Contact Messages ({data?.messages?.length ?? 0})</h2>
              {!data?.messages?.length ? (
                <p className="text-xs text-zinc-500">No contact enquiries yet.</p>
              ) : (
                <div className="divide-y divide-[#1E1E22] text-xs">
                  {data.messages.map((m) => (
                    <div key={m.id} className="py-3 space-y-1">
                      <div className="flex justify-between gap-4">
                        <span className="font-semibold text-white">{m.subject}</span>
                        <span className="font-mono text-zinc-500">{formatDateTime(m.created_at)}</span>
                      </div>
                      <p className="text-zinc-400">{m.name} · {m.email}</p>
                      <p className="text-zinc-300 pt-1">{m.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-[#222227] bg-[#111113] p-5 space-y-3">
              <h2 className="text-xs font-semibold text-white">Newsletter Subscribers ({data?.subscribers?.length ?? 0})</h2>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-zinc-300">
                {data?.subscribers?.map((s) => (
                  <span key={s.id}>{s.email}</span>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function ShippingZoneRow({
  zone,
  onSave,
}: {
  zone: ShippingZone;
  onSave: (id: number, feeRM: string, thresholdRM: string) => Promise<void>;
}) {
  const [feeRM, setFeeRM] = useState((zone.shipping_fee / 100).toFixed(2));
  const [thresholdRM, setThresholdRM] = useState(
    zone.free_shipping_threshold !== null ? (zone.free_shipping_threshold / 100).toFixed(2) : ''
  );
  const [saved, setSaved] = useState(false);

  return (
    <div className="border border-[#222227] bg-[#111113] p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
      <div className="md:col-span-5">
        <p className="text-sm font-semibold text-white">{zone.name}</p>
        <p className="text-xs text-zinc-500 truncate mt-0.5">{zone.states}</p>
      </div>
      <div className="md:col-span-2">
        <label className="text-[11px] text-zinc-400 block mb-1">Flat Rate (RM)</label>
        <input
          type="number"
          step="0.01"
          min="0"
          value={feeRM}
          onChange={(e) => setFeeRM(e.target.value)}
          className="w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs font-mono text-white"
        />
      </div>
      <div className="md:col-span-3">
        <label className="text-[11px] text-zinc-400 block mb-1">Free Shipping Over (RM)</label>
        <input
          type="number"
          step="0.01"
          min="0"
          placeholder="Optional"
          value={thresholdRM}
          onChange={(e) => setThresholdRM(e.target.value)}
          className="w-full h-10 px-3 bg-[#141416] border border-[#2A2A30] text-xs font-mono text-white"
        />
      </div>
      <div className="md:col-span-2">
        <button
          type="button"
          onClick={async () => {
            await onSave(zone.id, feeRM, thresholdRM);
            setSaved(true);
            setTimeout(() => setSaved(false), 1800);
          }}
          className="w-full h-10 bg-white text-[#0A0A0B] text-xs font-semibold hover:bg-zinc-200 cursor-pointer"
        >
          {saved ? 'Saved' : 'Update'}
        </button>
      </div>
    </div>
  );
}
