import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '../lib/api';
import { PageMeta } from '../components/PageMeta';
import type { PublicSettingsResponse } from '../types/store';

export function ContactPage() {
  const { data } = useQuery({
    queryKey: ['public-settings'],
    queryFn: () => apiRequest<PublicSettingsResponse>('/api/settings/public'),
  });
  const settings = data?.settings || {};

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok?: boolean; text?: string }>({});

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback({});
    try {
      const res = await apiRequest<{ message: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify({ name, email, subject, message }),
      });
      setFeedback({ ok: true, text: res.message });
      setName('');
      setEmail('');
      setSubject('');
      setMessage('');
    } catch (err) {
      setFeedback({ ok: false, text: (err as Error).message });
    } finally {
      setSubmitting(false);
    }
  };

  const hasConfiguredInfo = Boolean(
    settings.contact_email || settings.contact_phone || settings.contact_address || settings.instagram_url
  );

  const inputClass =
    'w-full h-11 px-3.5 bg-[#141416] border border-[#2A2A30] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none';

  return (
    <>
      <PageMeta
        title="Contact — WARRATHMC Official Store"
        description="Get in touch with WARRATHMC Official Merchandise Store for order enquiries and general questions."
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-16 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
        <div className="lg:col-span-5 space-y-6">
          <div className="space-y-2">
            <p className="text-xs text-[#C81E1E] font-medium">General Enquiries</p>
            <h1 className="font-display text-4xl font-bold text-white">Contact</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Send us an enquiry regarding merchandise sizing, orders, or shipping.
            </p>
          </div>

          <div className="space-y-4 pt-4 border-t border-[#222227] text-sm">
            {settings.contact_email && (
              <div>
                <span className="text-xs text-zinc-500 block">Email</span>
                <a href={`mailto:${settings.contact_email}`} className="text-zinc-100 hover:text-[#C81E1E]">
                  {settings.contact_email}
                </a>
              </div>
            )}
            {settings.contact_phone && (
              <div>
                <span className="text-xs text-zinc-500 block">Phone</span>
                <span className="text-zinc-100 font-mono">{settings.contact_phone}</span>
              </div>
            )}
            {settings.contact_address && (
              <div>
                <span className="text-xs text-zinc-500 block">Address</span>
                <span className="text-zinc-100 whitespace-pre-line">{settings.contact_address}</span>
              </div>
            )}
            {settings.instagram_url && (
              <div>
                <span className="text-xs text-zinc-500 block">Instagram</span>
                <a href={settings.instagram_url} target="_blank" rel="noreferrer" className="text-zinc-100 hover:text-[#C81E1E]">
                  {settings.instagram_url}
                </a>
              </div>
            )}
            {!hasConfiguredInfo && (
              <p className="text-xs text-zinc-500">
                Direct contact details and social media links can be configured in Admin Dashboard &gt; Content &amp; Settings.
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="lg:col-span-7 border border-[#27272C] bg-[#111113] p-6 sm:p-8 space-y-4">
          <h2 className="font-display text-xl font-semibold text-white">Send a Message</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="c-name" className="block text-xs text-zinc-300 mb-1.5">Name *</label>
              <input id="c-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
            </div>
            <div>
              <label htmlFor="c-email" className="block text-xs text-zinc-300 mb-1.5">Email *</label>
              <input id="c-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            </div>
          </div>
          <div>
            <label htmlFor="c-subject" className="block text-xs text-zinc-300 mb-1.5">Subject *</label>
            <input id="c-subject" type="text" required value={subject} onChange={(e) => setSubject(e.target.value)} className={inputClass} />
          </div>
          <div>
            <label htmlFor="c-msg" className="block text-xs text-zinc-300 mb-1.5">Message *</label>
            <textarea
              id="c-msg"
              rows={5}
              required
              minLength={10}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full p-3.5 bg-[#141416] border border-[#2A2A30] text-sm text-white placeholder:text-zinc-500 focus:border-[#C81E1E] focus:outline-none"
            />
          </div>
          {feedback.text && (
            <p className={`text-xs ${feedback.ok ? 'text-emerald-400' : 'text-red-400'}`}>{feedback.text}</p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="h-11 px-7 bg-[#C81E1E] text-white text-sm font-semibold hover:bg-[#A61616] disabled:opacity-50 cursor-pointer"
          >
            {submitting ? 'Sending...' : 'Send Enquiry'}
          </button>
        </form>
      </div>
    </>
  );
}
