import type { AdoptionOffer } from '@workspace/api-client-react';

export const ADMIN_ROLES = ['administrator', 'super-administrator'];
export const PRINT_BATCH = 25;
const CODE_KEY = 'pmt-gift-redeem-code';

/** Reads `#code=` from the URL fragment (never sent to servers). */
export function readFragmentCode(): string {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return '';
  return (new URLSearchParams(hash).get('code') ?? '').trim();
}
/** Removes the fragment from the address bar and history entry. */
export function stripFragment() {
  if (!window.location.hash) return;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
}
export function storeRedeemCode(code: string) {
  try { sessionStorage.setItem(CODE_KEY, code); } catch { /* storage blocked; code stays in memory */ }
}
export function loadRedeemCode(): string {
  try { return sessionStorage.getItem(CODE_KEY) ?? ''; } catch { return ''; }
}
export function clearRedeemCode() {
  try { sessionStorage.removeItem(CODE_KEY); } catch { /* ignore */ }
}
export const validCode = (c: string) => c.trim().length >= 20 && c.trim().length <= 250;

/** Only pickup, or delivery that the scheme configures at zero fee. Never sale-settlement. */
export function giftFulfilments(offer: Pick<AdoptionOffer, 'fulfilmentMethods' | 'deliveryFeePaise'>): ('pickup' | 'delivery')[] {
  const out: ('pickup' | 'delivery')[] = [];
  if (offer.fulfilmentMethods.includes('pickup')) out.push('pickup');
  if (offer.fulfilmentMethods.includes('delivery') && offer.deliveryFeePaise === 0) out.push('delivery');
  return out;
}

export function batches(total: number) {
  const out: { from: number; count: number }[] = [];
  for (let from = 1; from <= total; from += PRINT_BATCH) out.push({ from, count: Math.min(PRINT_BATCH, total - from + 1) });
  return out;
}
export function loadPrinted(orderId: string): number[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(`pmt-gift-printed-${orderId}`) || '[]');
    return Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number') : [];
  } catch { return []; }
}
export function savePrinted(orderId: string, list: number[]) {
  try { localStorage.setItem(`pmt-gift-printed-${orderId}`, JSON.stringify(list)); } catch { /* ignore */ }
}

/** Saves a PDF only after confirming the server actually returned one. */
export function savePdf(blob: unknown, filename: string) {
  if (!(blob instanceof Blob) || !blob.type.toLowerCase().startsWith('application/pdf') || blob.size === 0) {
    throw new Error('The server did not return a PDF. Nothing was saved; please try again.');
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export const MODE_LABEL: Record<string, string> = { 'yield-pool': 'Harvest yield share', 'shared-tree': 'Shared-tree group' };
export const MODE_LINE: Record<string, string> = {
  'yield-pool': 'Each recipient receives an entitlement to scheme yield drawn from the orchard pool. No individual tree is assigned.',
  'shared-tree': 'Recipients join one shared tree as a group, each holding an equal share of its scheme benefit. No recipient owns or adopts the tree.',
};
