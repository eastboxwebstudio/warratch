import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ShoppingBag,
  Package,
  Boxes,
  FolderTree,
  Users,
  Tag,
  Settings,
  LogOut,
  Menu,
  X,
  ExternalLink,
} from 'lucide-react';
import { useAdminAuth } from '../context/AuthContext';
import { humanizeStatus } from '../lib/format';
import { AdminAuthGate } from '../pages/admin/AdminAuthGate';

export function AdminLayout({ children }: { children: ReactNode }) {
  const { token, admin, logout } = useAdminAuth();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!token || !admin) {
    return <AdminAuthGate />;
  }

  const navItems = [
    { label: 'Overview', to: '/admin', icon: LayoutDashboard, roles: ['super_admin', 'order_manager', 'product_manager'] },
    { label: 'Orders', to: '/admin/orders', icon: ShoppingBag, roles: ['super_admin', 'order_manager'] },
    { label: 'Products', to: '/admin/products', icon: Package, roles: ['super_admin', 'product_manager'] },
    { label: 'Inventory', to: '/admin/inventory', icon: Boxes, roles: ['super_admin', 'product_manager'] },
    { label: 'Categories', to: '/admin/categories', icon: FolderTree, roles: ['super_admin', 'product_manager'] },
    { label: 'Customers', to: '/admin/customers', icon: Users, roles: ['super_admin', 'order_manager'] },
    { label: 'Discounts', to: '/admin/discounts', icon: Tag, roles: ['super_admin'] },
    { label: 'Content & Settings', to: '/admin/settings', icon: Settings, roles: ['super_admin'] },
  ].filter((item) => item.roles.includes(admin.role));

  const currentNav = navItems.find((i) => i.to === location.pathname) || navItems[0];

  return (
    <div className="min-h-screen bg-[#0A0A0B] text-zinc-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-60 shrink-0 border-r border-[#1F1F24] bg-[#0D0D0F] no-print">
        <div className="h-16 px-5 flex items-center border-b border-[#1F1F24]">
          <Link to="/admin" className="font-display text-xl font-bold tracking-[0.06em] text-white">
            WARRATHMC
          </Link>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1A1A1E] text-white border-r-2 border-[#C81E1E]'
                    : 'text-zinc-400 hover:text-white hover:bg-[#141416]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" strokeWidth={1.75} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1F1F24] space-y-3">
          <div className="text-xs space-y-0.5">
            <p className="text-zinc-100 font-medium truncate">{admin.name}</p>
            <p className="text-zinc-500">{humanizeStatus(admin.role)}</p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/"
              className="flex-1 h-9 px-2.5 border border-[#27272C] text-xs text-zinc-300 inline-flex items-center justify-center gap-1.5 hover:border-zinc-400 hover:text-white whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Store
            </Link>
            <button
              type="button"
              onClick={logout}
              className="h-9 px-3 border border-[#27272C] text-xs text-zinc-300 inline-flex items-center gap-1.5 hover:border-red-500 hover:text-red-400 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/70" onClick={() => setSidebarOpen(false)} />
          <aside className="relative z-10 w-64 bg-[#0D0D0F] border-r border-[#1F1F24] h-full flex flex-col">
            <div className="h-16 px-5 flex items-center justify-between border-b border-[#1F1F24]">
              <span className="font-display text-xl font-bold text-white">WARRATHMC</span>
              <button type="button" onClick={() => setSidebarOpen(false)} className="text-zinc-400 p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setSidebarOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 text-sm font-medium ${
                      active ? 'bg-[#1A1A1E] text-white' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#1F1F24] flex gap-2">
              <Link to="/" className="flex-1 h-9 border border-[#27272C] text-xs inline-flex items-center justify-center text-zinc-300">
                Store
              </Link>
              <button type="button" onClick={logout} className="h-9 px-3 border border-[#27272C] text-xs text-red-400">
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-8 border-b border-[#1F1F24] bg-[#0A0A0B] flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="lg:hidden w-9 h-9 inline-flex items-center justify-center border border-[#27272C] text-zinc-300"
            >
              <Menu className="w-4 h-4" />
            </button>
            <p className="text-sm text-zinc-400 truncate">
              Admin <span className="mx-1.5" aria-hidden="true">/</span>
              <span className="text-white font-medium">{currentNav?.label || 'Overview'}</span>
            </p>
          </div>
          <p className="text-xs text-zinc-400 hidden sm:block whitespace-nowrap shrink-0">
            {admin.email} · {humanizeStatus(admin.role)}
          </p>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
