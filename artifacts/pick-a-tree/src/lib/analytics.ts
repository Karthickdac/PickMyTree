type AnalyticsData = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: {
      track(name: string, data?: AnalyticsData): void;
    };
  }
}

export function trackEvent(name: string, data?: AnalyticsData): boolean {
  if (typeof window === "undefined" || !window.umami) return false;

  try {
    window.umami.track(name, data);
    return true;
  } catch {
    // Analytics must never break the app.
    return false;
  }
}

export function trackEventOncePerSession(key: string, name: string, data?: AnalyticsData): void {
  if (typeof window === "undefined") return;
  try {
    const storageKey = `analytics:event:${key}`;
    if (window.sessionStorage.getItem(storageKey)) return;
    if (trackEvent(name, data)) window.sessionStorage.setItem(storageKey, "sent");
  } catch {
    // Analytics and browser storage failures must not affect the customer flow.
  }
}

const agentOrderKey = (orderId: string) => `analytics:agent-order:${orderId}`;
const reversalEntryKey = (entryId: string) => `analytics:commission-reversal:${entryId}`;

export function markAgentAssistedOrder(orderId: string): void {
  try {
    window.sessionStorage.setItem(agentOrderKey(orderId), "pending");
  } catch {
    // Session storage can be unavailable in restricted browser contexts.
  }
}

export function trackAgentAssistedAdoption(orderId: string): void {
  try {
    const key = agentOrderKey(orderId);
    if (window.sessionStorage.getItem(key) !== "pending") return;
    if (trackEvent("agent_assisted_adoption_confirmed", { payment_mode: "live", outcome: "confirmed" })) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Storage and analytics failures must not affect checkout.
  }
}

export function trackCommissionReversal(entryId: string): void {
  try {
    const key = reversalEntryKey(entryId);
    if (window.sessionStorage.getItem(key)) return;
    if (trackEvent("sales_commission_reversal", { payment_mode: "live", outcome: "reversed" })) {
      window.sessionStorage.setItem(key, "sent");
    }
  } catch {
    // Storage and analytics failures must not affect the sales workspace.
  }
}
