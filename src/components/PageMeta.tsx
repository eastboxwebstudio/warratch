import { useEffect } from 'react';

interface PageMetaProps {
  title: string;
  description?: string;
  jsonLd?: Record<string, unknown>;
}

export function PageMeta({ title, description, jsonLd }: PageMetaProps) {
  useEffect(() => {
    document.title = title;

    const setMeta = (selector: string, content: string, attr: 'name' | 'property' = 'name', key = '') => {
      let el = document.querySelector<HTMLMetaElement>(selector);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.content = content;
    };

    if (description) {
      setMeta('meta[name="description"]', description, 'name', 'description');
      setMeta('meta[property="og:description"]', description, 'property', 'og:description');
      setMeta('meta[name="twitter:description"]', description, 'name', 'twitter:description');
    }
    setMeta('meta[property="og:title"]', title, 'property', 'og:title');
    setMeta('meta[name="twitter:title"]', title, 'name', 'twitter:title');

    let canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    canonical.href = `${window.location.origin}${window.location.pathname}`;

    const scriptId = 'warrathmc-dynamic-jsonld';
    const existingScript = document.getElementById(scriptId);
    if (existingScript) existingScript.remove();
    if (jsonLd) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify(jsonLd);
      document.head.appendChild(script);
    }

    return () => {
      const s = document.getElementById(scriptId);
      if (s) s.remove();
    };
  }, [title, description, jsonLd]);

  return null;
}
