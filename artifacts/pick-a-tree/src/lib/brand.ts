import { useEffect } from 'react';
import { translatePublicCopy, useSiteLanguage } from '@/components/site/language';
import heroOrchard from '@assets/generated_images/hero-orchard.jpg';
import mango from '@assets/generated_images/mango.jpg';
import guava from '@assets/generated_images/guava.jpg';
import coconut from '@assets/generated_images/coconut.jpg';
import farmLandscape from '@assets/generated_images/farm-landscape.jpg';
import harvestHands from '@assets/generated_images/harvest-hands.jpg';

export const IMAGES = { heroOrchard, mango, guava, coconut, farmLandscape, harvestHands };

export const ILLUSTRATIVE_LABEL = 'Species & orchard imagery';

export const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');

export function useSeo(title: string, description: string) {
  const { locale } = useSiteLanguage();
  const localizedTitle = translatePublicCopy(title, locale);
  const localizedDescription = translatePublicCopy(description, locale);
  useEffect(() => {
    const pageTitle = localizedTitle.includes('Pick My Tree')
      ? localizedTitle
      : `${localizedTitle} · Pick My Tree`;
    document.title = pageTitle;

    const setMeta = (selector: string, attribute: 'name' | 'property', key: string, content: string) => {
      let meta = document.querySelector<HTMLMetaElement>(selector);
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute(attribute, key);
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', 'name', 'description', localizedDescription);
    setMeta('meta[property="og:title"]', 'property', 'og:title', pageTitle);
    setMeta('meta[property="og:description"]', 'property', 'og:description', localizedDescription);
    setMeta('meta[property="og:locale"]', 'property', 'og:locale', locale === 'ta' ? 'ta_IN' : 'en_IN');
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', pageTitle);
    setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', localizedDescription);
  }, [localizedTitle, localizedDescription, locale]);
}

export function formatPaise(paise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(paise / 100);
}

export function formatDate(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function humanize(value: string) {
  return value.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function errorMessage(err: unknown): string {
  if (!err) return 'Something went wrong.';
  const anyErr = err as { data?: { error?: string }; message?: string; status?: number };
  return anyErr.data?.error || anyErr.message || 'Something went wrong.';
}

export function errorStatus(err: unknown): number | undefined {
  return (err as { status?: number } | null)?.status;
}

export const SPECIES = [
  { key: 'Mango', tamil: 'மா', image: mango, line: 'The crown of the Madurai–Dindigul belt. Long-lived, generous in a good season, honest about a poor one.', season: 'Typical season: April to June' },
  { key: 'Guava', tamil: 'கொய்யா', image: guava, line: 'Quick to fruit, often twice a year. A tree that rewards attention with a steady rhythm of harvests.', season: 'Often two flushes a year' },
  { key: 'Coconut', tamil: 'தென்னை', image: coconut, line: 'The patient palm. Bunches mature through the year, counted nut by nut rather than kilogram by kilogram.', season: 'Harvests through the year' },
] as const;
