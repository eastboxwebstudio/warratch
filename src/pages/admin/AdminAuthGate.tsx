import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { useAdminAuth } from '../../context/AuthContext';
import type { AdminUser } from '../../types/store';

export function AdminAuthGate() {
  const { setSession } = useAdminAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { data: status, isLoading } = useQuery({
    queryKey: ['admin-auth-status'],
    queryFn: () =>
      apiRequest<{
        setupRequired: boolean;
        envOverrideConfigured: boolean;
        hasAdmins: boolean;
      }>('/api/admin/auth/status'),
  });

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; admin: AdminUser }>('/api/admin/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ name, email, password }),
      });
      setSession(res.token, res.admin);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; admin: AdminUser }>('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setSession(res.token, res.admin);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full h-11 px-3.5 bg-[#141416] border border-[#2A2A30] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none';

  return (
    <div className="min-h-screen bg-[#0A0A0B] text-zinc-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md border border-[#27272C] bg-[#111113] p-8 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Link to="/" className="font-display text-2xl font-bold tracking-[0.06em] text-white">
              WARRATHMC
            </Link>
            <Lock className="w-4 h-4 text-zinc-500" />
          </div>
          {isLoading ? (
            <p className="text-sm text-zinc-400">Checking administrator configuration...</p>
          ) : status?.setupRequired ? (
            <>
              <h1 className="font-display text-2xl font-semibold text-white pt-2">
                Initial Admin Setup
              </h1>
              <p className="text-xs text-zinc-400 leading-relaxed">
                No administrator account exists yet. Claim the first Super Admin account below. This one-time setup locks automatically once created.
              </p>
            </>
          ) : (
            <>
              <h1 className="font-display text-2xl font-semibold text-white pt-2">
                Admin Sign In
              </h1>
              <p className="text-xs text-zinc-400">
                Sign in with your administrator credentials to manage orders, inventory, and store settings.
              </p>
            </>
          )}
        </div>

        {!isLoading && status?.setupRequired ? (
          <form onSubmit={handleBootstrap} className="space-y-4">
            <div>
              <label htmlFor="setup-name" className="block text-xs text-zinc-300 mb-1.5">Full Name</label>
              <input id="setup-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="setup-email" className="block text-xs text-zinc-300 mb-1.5">Email Address</label>
              <input id="setup-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="setup-pass" className="block text-xs text-zinc-300 mb-1.5">Password (min 10 characters)</label>
              <input id="setup-pass" type="password" required minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="setup-confirm" className="block text-xs text-zinc-300 mb-1.5">Confirm Password</label>
              <input id="setup-confirm" type="password" required minLength={10} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputClass} />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 bg-[#C81E1E] text-white text-sm font-semibold hover:bg-[#A61616] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Creating Account...' : 'Create Super Admin'}
            </button>
          </form>
        ) : !isLoading ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="login-email" className="block text-xs text-zinc-300 mb-1.5">Email Address</label>
              <input id="login-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="login-pass" className="block text-xs text-zinc-300 mb-1.5">Password</label>
              <input id="login-pass" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            </div>
            {error && <p className="text-xs text-red-400">{error}</p>}
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 bg-[#C81E1E] text-white text-sm font-semibold hover:bg-[#A61616] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        ) : null}

        <div className="pt-4 border-t border-[#222227] flex items-center justify-between text-xs text-zinc-500">
          <Link to="/" className="hover:text-zinc-200 transition-colors">
            ← Return to Storefront
          </Link>
          <span>Role-Based Access</span>
        </div>
      </div>
    </div>
  );
}
