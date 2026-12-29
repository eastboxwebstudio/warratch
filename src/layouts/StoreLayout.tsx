import { useState, type ReactNode, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Menu, X, ShoppingBag } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useCart } from '../context/CartContext';
import { CartDrawer } from '../components/CartDrawer';
import type { PublicSettingsResponse } from '../types/store';

export function StoreLayout({ children }: { children: ReactNode }) {
  const { totalQuantity, setDrawerOpen } = useCart();
  const location = useLocation();
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [newsletterEmail, setNewsletterEmail] = useState('');
  const [newsletterStatus, setNewsletterStatus] = useState<{ ok?: boolean; message?: string }>({});

  const { data: settingsData } = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => apiRequest<PublicSettingsResponse>('/api/settings/public'),
    staleTime: 60_000,
  });

  const settings = settingsData?.settings || {};
  const announcement = settings.announcement_bar || '';

  const navLinks = [
    { label: 'Shop', to: '/shop' },
    { label: 'Headwear', to: '/category/headwear' },
    { label: 'Apparel', to: '/category/apparel' },
    { label: 'Track Order', to: '/track-order' },
    { label: 'About', to: '/about' },
  ];

  const handleNewsletter = async (e: FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail.trim()) return;
    try {
      const res = await apiRequest<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail.trim() }),
      });
      setNewsletterStatus({ ok: true, message: res.message });
      setNewsletterEmail('');
    } catch (err) {
      setNewsletterStatus({ ok: false, message: (err as Error).message });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0A0A0B] text-zinc-100">
      <div className="sticky top-0 z-40">
        {announcement && !bannerDismissed && (
          <div className="h-8 bg-[#141416] border-b border-[#222227] px-4 flex items-center justify-center relative">
            <p className="text-[11px] text-zinc-300 truncate pr-8">{announcement}</p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              aria-label="Dismiss announcement"
              className="absolute right-3 w-6 h-6 inline-flex items-center justify-center text-zinc-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Strict 3-Zone Top Bar Contract */}
        <header className="h-16 bg-[#0A0A0B]/95 backdrop-blur-sm border-b border-[#1E1E22] px-4 sm:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line brand wordmark */}
          <Link
            to="/"
            className="font-display text-xl sm:text-2xl font-bold tracking-[0.06em] text-white whitespace-nowrap shrink-0"
          >
            {settings.store_name || 'WARRATHMC'}
          </Link>

          {/* Zone 2: 5 clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-400">
            {navLinks.map((link) => {
              const active = location.pathname === link.to;
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`whitespace-nowrap shrink-0 py-1 transition-colors border-b ${
                    active
                      ? 'text-white border-[#C81E1E]'
                      : 'border-transparent hover:text-white'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          {/* Zone 3: Single primary action (Bag) + mobile menu toggle */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="h-10 px-4 bg-[#C81E1E] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 hover:bg-[#A61616] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-4 h-4" strokeWidth={1.75} />
              <span>Bag</span>
              <span className="font-mono tabular-nums">({totalQuantity})</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden w-10 h-10 inline-flex items-center justify-center border border-[#27272C] text-zinc-200 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </header>

        {mobileMenuOpen && (
          <nav className="md:hidden bg-[#0E0E10] border-b border-[#27272C] px-4 py-4 flex flex-col gap-1">
            {[...navLinks, { label: 'Contact', to: '/contact' }, { label: 'Cart', to: '/cart' }].map((link) => (
              <Link
                key={link.to}
                to={link.to}
                onClick={() => setMobileMenuOpen(false)}
                className="py-3 px-2 text-sm font-medium text-zinc-200 border-b border-[#1E1E22] last:border-b-0 hover:text-white"
              >
                {link.label}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <main className="flex-1">{children}</main>

      <footer className="bg-[#0A0A0B] border-t border-[#1E1E22] text-zinc-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-16 grid grid-cols-1 md:grid-cols-12 gap-12">
          <div className="md:col-span-4 space-y-4">
            <Link to="/" className="font-display text-2xl font-bold tracking-[0.06em] text-white block">
              {settings.store_name || 'WARRATHMC'}
            </Link>
            <p className="text-sm text-zinc-400 leading-relaxed max-w-sm">
              {settings.footer_note ||
                'Official online merchandise store for WARRATH Motorcycle Club Malaysia. All prices listed in MYR.'}
            </p>
            <div className="flex items-center gap-4 text-xs text-zinc-400 pt-1">
              {settings.instagram_url && (
                <a href={settings.instagram_url} target="_blank" rel="noreferrer" className="hover:text-white transition-colors">
                  Instagram
                </a>
              )}
              {settings.facebook_url && (
                <a href={settings.facebook_url} target="_blank" rel="noreferrer" className="hover:text-white transition-colors">
                  Facebook
                </a>
              )}
            </div>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="text-sm font-semibold text-white">Store</h3>
            <ul className="space-y-2.5 text-sm">
              <li><Link to="/shop" className="hover:text-white transition-colors">All Merchandise</Link></li>
              <li><Link to="/category/headwear" className="hover:text-white transition-colors">Headwear</Link></li>
              <li><Link to="/category/apparel" className="hover:text-white transition-colors">Apparel</Link></li>
              <li><Link to="/category/outerwear" className="hover:text-white transition-colors">Outerwear</Link></li>
              <li><Link to="/category/limited-edition" className="hover:text-white transition-colors">Limited Edition</Link></li>
            </ul>
          </div>

          <div className="md:col-span-2 space-y-3">
            <h3 className="text-sm font-semibold text-white">Support</h3>
            <ul className="space-y-2.5 text-sm">
              <li><Link to="/track-order" className="hover:text-white transition-colors">Track Order</Link></li>
              <li><Link to="/about" className="hover:text-white transition-colors">About</Link></li>
              <li><Link to="/contact" className="hover:text-white transition-colors">Contact</Link></li>
              <li><Link to="/cart" className="hover:text-white transition-colors">Shopping Bag</Link></li>
              <li><Link to="/admin" className="hover:text-white transition-colors">Admin Portal</Link></li>
            </ul>
          </div>

          <div className="md:col-span-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Release Updates</h3>
            <p className="text-sm text-zinc-400">
              Subscribe for notifications when new merchandise drops open.
            </p>
            <form onSubmit={handleNewsletter} className="flex gap-2 pt-1">
              <input
                type="email"
                required
                value={newsletterEmail}
                onChange={(e) => setNewsletterEmail(e.target.value)}
                placeholder="Enter your email"
                className="flex-1 min-w-0 h-11 px-3.5 bg-[#141416] border border-[#2A2A30] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
              />
              <button
                type="submit"
                className="h-11 px-5 bg-white text-[#0A0A0B] text-sm font-medium hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Join
              </button>
            </form>
            {newsletterStatus.message && (
              <p className={`text-xs ${newsletterStatus.ok ? 'text-emerald-400' : 'text-red-400'}`}>
                {newsletterStatus.message}
              </p>
            )}
          </div>
        </div>

        <div className="border-t border-[#1A1A1E] px-4 sm:px-8 py-5 max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-zinc-500">
          <span>© {new Date().getFullYear()} {settings.store_full_name || 'WARRATH Motorcycle Club'}. All rights reserved.</span>
          <span>Malaysia · Currency MYR</span>
        </div>
      </footer>

      <CartDrawer />
    </div>
  );
}
