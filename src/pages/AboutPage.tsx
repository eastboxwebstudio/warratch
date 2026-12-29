import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { apiRequest } from '../lib/api';
import { PageMeta } from '../components/PageMeta';
import type { PublicSettingsResponse } from '../types/store';

export function AboutPage() {
  const { data } = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => apiRequest<PublicSettingsResponse>('/api/settings/public'),
  });
  const settings = data?.settings || {};

  return (
    <>
      <PageMeta
        title="About — WARRATHMC Official Store"
        description="Official brand information for WARRATH Motorcycle Club Malaysia."
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <div className="lg:col-span-5 border border-[#27272C] bg-[#0A0A0B] p-6 flex items-center justify-center">
          <img
            src="/assets/aistudio/images_92782a4f.jpeg"
            alt="WARRATHMC Malaysia official club emblem"
            className="max-h-[420px] w-auto object-contain"
            referrerPolicy="no-referrer"
          />
        </div>
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-medium text-[#C81E1E]">
            {settings.store_full_name || 'WARRATH Motorcycle Club'} · Malaysia
          </p>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-white leading-tight">
            {settings.about_title || 'WARRATHMC Official Merchandise'}
          </h1>
          <div className="text-base text-zinc-300 leading-relaxed whitespace-pre-line">
            {settings.about_body ||
              'This page is fully editable from the Admin Dashboard under Content Management. Update this section with verified club information, official merchandise policies, and sizing guidance.'}
          </div>
          <div className="pt-4 flex flex-wrap gap-3">
            <Link
              to="/shop"
              className="h-11 px-6 bg-[#C81E1E] text-white text-sm font-medium inline-flex items-center hover:bg-[#A61616]"
            >
              Shop Collection
            </Link>
            <Link
              to="/contact"
              className="h-11 px-6 border border-[#2E2E35] text-zinc-200 text-sm font-medium inline-flex items-center hover:border-white"
            >
              Contact Us
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
