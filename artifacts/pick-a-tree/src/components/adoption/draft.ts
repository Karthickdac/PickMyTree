/** Non-sensitive checkout draft: plan, harvest method and step only. Never name, address or consent. */
const TTL = 30 * 60_000;
const keyFor = (treeId: string) => `pmt-checkout-draft:${treeId}`;
export type CheckoutDraft = { scheme: string; method: string; step: number };

export function readDraft(treeId: string): CheckoutDraft | null {
  try {
    const raw = sessionStorage.getItem(keyFor(treeId));
    if (!raw) return null;
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (!d || typeof d !== 'object' || typeof d.at !== 'number' || !Number.isFinite(d.at) || d.at > Date.now() || Date.now() - d.at > TTL) {
      sessionStorage.removeItem(keyFor(treeId));
      return null;
    }
    return {
      scheme: typeof d.scheme === 'string' ? d.scheme : '',
      method: typeof d.method === 'string' ? d.method : '',
      step: d.step === 1 || d.step === 2 ? d.step : 0,
    };
  } catch { return null; }
}
export function writeDraft(treeId: string, d: CheckoutDraft) {
  try { sessionStorage.setItem(keyFor(treeId), JSON.stringify({ scheme: d.scheme, method: d.method, step: d.step, at: Date.now() })); } catch { /* storage unavailable */ }
}
export function clearDraft(treeId: string) {
  try { sessionStorage.removeItem(keyFor(treeId)); } catch { /* ignore */ }
}
