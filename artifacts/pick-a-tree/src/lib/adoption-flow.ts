import type { AdoptionCheckout, AdoptionOffer } from '@workspace/api-client-react';

/** A one-use, in-memory intent created only by the explicit final Pay action.
 * Never accept URL flags: reloading a receipt must not reopen payment.
 */
let paymentIntent: { orderId: string; expiresAt: number } | null = null;
export function requestAdoptionPayment(orderId: string) {
  paymentIntent = { orderId, expiresAt: Date.now() + 60_000 };
}
export function consumeAdoptionPayment(orderId: string) {
  if (!paymentIntent || paymentIntent.orderId !== orderId) return false;
  const current = paymentIntent;
  paymentIntent = null;
  return current.expiresAt > Date.now();
}

const RESERVATION_KEYS = 'pmt-reserve-keys';
function storedReservationKeys(): Record<string, string> {
  const parsed: unknown = JSON.parse(sessionStorage.getItem(RESERVATION_KEYS) || '{}');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  // Discard legacy raw JSON fingerprints, which contained customer details.
  return Object.fromEntries(Object.entries(parsed).filter(([key, value]) =>
    /^[a-f0-9]{64}$/.test(key) && typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value)));
}
export async function prepareAdoptionRequest(fingerprint: string) {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprint));
    const storageKey = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const keys = storedReservationKeys();
    const idempotencyKey = keys[storageKey] ?? crypto.randomUUID();
    keys[storageKey] = idempotencyKey;
    sessionStorage.setItem(RESERVATION_KEYS, JSON.stringify(keys));
    return { storageKey, idempotencyKey };
  } catch {
    // Do not submit a reservation if its safe-retry key could not be retained.
    throw new Error('Your browser could not keep the checkout session. Allow session storage, then try again.');
  }
}
export function clearAdoptionRequest(storageKey: string) {
  try {
    const keys = storedReservationKeys();
    delete keys[storageKey];
    sessionStorage.setItem(RESERVATION_KEYS, JSON.stringify(keys));
  } catch { /* The server-owned reservation already exists; never report it as failed. */ }
}

export function resolveAdoptionOffer(offers: AdoptionOffer[], selectedId: string | null | undefined) {
  return offers.find(offer => offer.id === selectedId || offer.schemeId === selectedId);
}

export function adoptionEstimate(
  plan: Pick<AdoptionOffer, 'feePaise' | 'taxBps' | 'deliveryFeePaise' | 'fulfilmentMethods'>,
  method: string,
) {
  if (!plan.fulfilmentMethods.includes(method)) return null;
  const taxPaise = Math.round(plan.feePaise * plan.taxBps / 10_000);
  const deliveryFeePaise = method === 'delivery' ? plan.deliveryFeePaise : 0;
  return { feePaise: plan.feePaise, taxPaise, deliveryFeePaise, totalPaise: plan.feePaise + taxPaise + deliveryFeePaise };
}

export function deliveryAddressError(address: string) {
  const value = address.trim();
  if (value.length < 10 || value.length > 2000 || !/(?:^|\D)[1-9]\d{5}(?:\D|$)/.test(value))
    return 'Enter your full delivery address with street/town and 6-digit PIN code — for example: No 44, Main Street, Dindigul – 624001.';
  return null;
}

export function adoptionDetailsError(method: string, name: string, address: string) {
  if (!['pickup', 'delivery', 'sale-settlement'].includes(method)) return 'Choose how to receive your harvest.';
  if (name.trim().length < 2 || name.trim().length > 120) return 'Enter your name using 2–120 characters.';
  if (method === 'delivery') return deliveryAddressError(address);
  return null;
}

export function canReserveAdoption(
  data: AdoptionCheckout, offerId: string, method: string, name: string, address: string, accepted: boolean,
) {
  const offer = data.offers.find(candidate => candidate.id === offerId);
  return !!offer && data.tree.adoptionEligible === true && data.payment.acceptingPayments === true &&
    data.blockers.length === 0 && offer.fulfilmentMethods.includes(method) &&
    adoptionDetailsError(method, name, address) === null && accepted === true;
}

export function canStartTestPayment(
  data: AdoptionCheckout, offerId: string, method: string, name: string, address: string, accepted: boolean,
) {
  const offer = data.testOffers?.find(candidate => candidate.id === offerId);
  return data.payment.mode === 'test' && data.payment.acceptingPayments === true && !!offer &&
    offer.fulfilmentMethods.includes(method) && adoptionDetailsError(method, name, address) === null && accepted === true;
}
