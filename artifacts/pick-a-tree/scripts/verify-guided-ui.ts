import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

// Isolated DOM component checks only. All HTTP is intercepted; no database,
// Auth0 account, reservation or Razorpay session is created.
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://unit.invalid/', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'Element', 'Node', 'SVGElement', 'Event', 'MouseEvent', 'MutationObserver'] as const) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? win : win[key], configurable: true });
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: win.sessionStorage, configurable: true });
Object.defineProperty(globalThis, 'requestAnimationFrame', { value: win.requestAnimationFrame.bind(win), configurable: true });
Object.defineProperty(globalThis, 'cancelAnimationFrame', { value: win.cancelAnimationFrame.bind(win), configurable: true });
win.matchMedia = (media: string) => ({ matches: true, media, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } });
win.HTMLElement.prototype.scrollIntoView = () => {};

const { createElement: h, act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { QueryClient, QueryClientProvider } = await import('@tanstack/react-query');
const { Router, Route } = await import('wouter');
const { memoryLocation } = await import('wouter/memory-location');
const api = await import('@workspace/api-client-react');
const appRoot = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  configFile: false, root: appRoot, appType: 'custom',
  resolve: { alias: { '@': path.join(appRoot, 'src'), '@assets': path.resolve(appRoot, '../../attached_assets') }, dedupe: ['react', 'react-dom'] },
  esbuild: { jsx: 'automatic' }, server: { middlewareMode: true, hmr: false },
  ssr: { noExternal: ['@workspace/api-client-react'] },
});

const treeId = '00000000-0000-4000-8000-000000000001';
const orderId = '00000000-0000-4000-8000-000000000099';
const tree = { id: treeId, name: 'Mango tree', treeCode: 'UNIT-MANGO', farmName: 'Orchard', species: 'Mango', variety: 'Neelum', zone: 'A', status: 'available', description: 'A tree profile', images: [], adoptionEligible: true };
const offer = {
  id: '00000000-0000-4000-8000-000000000011', schemeId: '00000000-0000-4000-8000-000000000021',
  name: 'Mango harvest', version: 1, feePaise: 10000, taxBps: 1800, deliveryFeePaise: 500, durationMonths: 12,
  benefit: '10 kg entitlement', fulfilmentMethods: ['pickup', 'delivery'], deliveryRegions: 'Configured district',
  fulfilmentPolicy: 'Choose pickup or delivery', risks: 'Actual yield varies', shortfallPolicy: 'Recorded shortfalls',
  cancellationPolicy: 'Plan-specific cancellation policy', terms: 'Immutable plan terms', agreementVersion: 'one', inclusions: '', exclusions: '',
};
const plan = {
  ...offer, id: offer.schemeId, entitlement: offer.benefit, description: 'Harvest choice', species: 'Mango',
  allocationType: 'fixed-quantity', disclosures: 'Read the plan terms', trees: [{ id: treeId, name: tree.name, treeCode: tree.treeCode, species: 'Mango', variety: 'Neelum', farmName: 'Orchard' }],
};
const plans = [plan, { ...plan, id: '00000000-0000-4000-8000-000000000022', name: 'Full mango', trees: [{ ...plan.trees[0], id: '00000000-0000-4000-8000-000000000002', name: 'Another mango' }] },
  { ...plan, id: '00000000-0000-4000-8000-000000000023', name: 'Full coconut', species: 'Coconut', trees: [{ ...plan.trees[0], id: '00000000-0000-4000-8000-000000000003', name: 'Coconut tree', species: 'Coconut' }] }];
const checkout = { tree, offers: [offer], payment: { configured: true, acceptingPayments: true, mode: 'test' }, blockers: [] };
const order = { id: orderId, treeId, treeName: tree.name, treeCode: tree.treeCode, schemeName: offer.name, schemeVersion: 1, status: 'reserved', feePaise: 10000, taxPaise: 1800, deliveryFeePaise: 0, totalPaise: 11800, fulfilment: 'pickup', expiresAt: new Date(Date.now() + 600000).toISOString(), createdAt: new Date().toISOString(), paymentMode: 'test', agreement: offer, message: '' };
const requests: { url: string; body: Record<string, unknown> }[] = [];
globalThis.fetch = async (input, init) => {
  const url = String(input);
  assert.ok(url.endsWith('/v1/adoption-orders') && init?.method === 'POST', `Unexpected network request: ${url}`);
  requests.push({ url, body: JSON.parse(String(init.body)) });
  return new Response(JSON.stringify(order), { status: 201, headers: { 'Content-Type': 'application/json' } });
};

async function click(element: Element | null) {
  assert.ok(element, 'Expected a clickable control.');
  await act(() => { (element as HTMLElement).click(); });
  // Let exit animation commit, then let the following step mount.
  await settle(); await settle();
}
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 240)); }); }

try {
  const { GuidedCheckout } = await vite.ssrLoadModule('/src/components/adoption/guided-checkout.tsx');
  const { TreeDetailPage } = await vite.ssrLoadModule('/src/components/adoption/tree-plans-page.tsx');
  const flow = await vite.ssrLoadModule('/src/lib/adoption-flow.ts');
  async function mount(component: unknown, props: Record<string, unknown>, signedIn: boolean, route = false) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    qc.setQueryData(api.getGetMeQueryKey(), signedIn ? { displayName: 'Flow Adopter', profile: { displayName: 'Flow Adopter', address: '12 Orchard Road, District, PIN' } } : null);
    qc.setQueryData(api.getGetPublicTreeQueryKey(treeId), { tree, schemes: [plan] });
    qc.setQueryData(api.getGetAdoptionCheckoutQueryKey(treeId), checkout);
    qc.setQueryData(api.getListPublicPlansQueryKey(), plans);
    const memory = memoryLocation({ path: `/adopt/${treeId}`, record: true });
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    await act(async () => { root.render(h(QueryClientProvider, { client: qc }, h(Router, { hook: memory.hook },
      route ? h(Route, { path: '/adopt/:id', component: component as never }) : h(component as never, props)))); });
    await settle();
    return { host, memory, async close() { await act(() => root.unmount()); qc.clear(); host.remove(); } };
  }
  const props = { data: checkout, plans, schemes: [plan], preferred: offer.schemeId, plansFailed: false, retryPlans() {} };
  const comparison = await mount(TreeDetailPage, {}, false, true);
  assert.equal(comparison.host.querySelectorAll('[data-testid^="card-scheme-"]').length, 3);
  assert.ok(comparison.host.textContent?.includes('Full coconut'));
  assert.ok(comparison.host.querySelector(`a[href="/checkout/${plans[2].trees[0].id}?offer=${plans[2].id}"]`));
  await comparison.close();
  console.log('PASS all published plans show full comparison cards and explicitly switch to the assigned tree');

  const ui = await mount(GuidedCheckout, props, true);
  assert.equal((ui.host.querySelector('[data-testid="button-next"]') as HTMLButtonElement).disabled, false);
  await click(ui.host.querySelector('[data-testid="button-next"]'));
  await click(ui.host.querySelector('[data-testid="option-fulfilment-pickup"]'));
  await click(ui.host.querySelector('[data-testid="button-next"]'));
  assert.equal((ui.host.querySelector('[data-testid="button-reserve"]') as HTMLButtonElement).disabled, true);
  await click(ui.host.querySelector('[data-testid="checkbox-accept-terms"]'));
  assert.equal((ui.host.querySelector('[data-testid="button-reserve"]') as HTMLButtonElement).disabled, false);
  await click(ui.host.querySelector('[data-testid="button-back"]'));
  await click(ui.host.querySelector('[data-testid="option-fulfilment-delivery"]'));
  const address = ui.host.querySelector('[data-testid="input-delivery-address"]') as HTMLTextAreaElement;
  assert.ok(address);
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')!.set!.call(address, 'short');
    address.dispatchEvent(new win.Event('input', { bubbles: true }));
  });
  assert.equal((ui.host.querySelector('[data-testid="button-next"]') as HTMLButtonElement).disabled, true);
  await click(ui.host.querySelector('[data-testid="option-fulfilment-pickup"]'));
  await click(ui.host.querySelector('[data-testid="button-next"]'));
  assert.equal((ui.host.querySelector('[data-testid="checkbox-accept-terms"]') as HTMLInputElement).checked, false);
  await click(ui.host.querySelector('[data-testid="checkbox-accept-terms"]'));
  const pay = ui.host.querySelector('[data-testid="button-reserve"]') as HTMLButtonElement;
  assert.ok(pay.textContent?.includes('118.00'));
  await act(async () => { pay.click(); pay.click(); await new Promise(resolve => setTimeout(resolve, 250)); });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].body.offerId, offer.id);
  assert.equal(requests[0].body.fulfilment, 'pickup');
  assert.equal(requests[0].body.deliveryAddress, undefined);
  assert.equal(requests[0].body.acceptedTerms, true);
  assert.equal(requests[0].body.amount, undefined);
  assert.ok(ui.memory.history.includes(`/adoption-orders/${orderId}`));
  assert.equal(flow.consumeAdoptionPayment(orderId), true);
  assert.equal(flow.consumeAdoptionPayment(orderId), false);
  await ui.close();
  console.log('PASS Next/Back, delivery validation, consent reset, exact totals, duplicate-click protection and payment handoff');

  sessionStorage.clear();
  const guest = await mount(GuidedCheckout, props, false);
  await click(guest.host.querySelector('[data-testid="button-next"]'));
  await click(guest.host.querySelector('[data-testid="option-fulfilment-delivery"]'));
  assert.ok(guest.host.querySelector('[data-testid="panel-signin-first"]'));
  assert.equal(guest.host.querySelector('[data-testid="input-adopter-name"]'), null);
  const signin = guest.host.querySelector('[data-testid="link-signin-continue"]') as HTMLAnchorElement;
  assert.ok(decodeURIComponent(signin.getAttribute('href')!).includes(`?offer=${offer.id}`));
  const draft = sessionStorage.getItem(`pmt-checkout-draft:${treeId}`)!;
  assert.deepEqual(Object.keys(JSON.parse(draft)).sort(), ['at', 'method', 'scheme', 'step']);
  await guest.close();
  const restored = await mount(GuidedCheckout, props, false);
  assert.ok(restored.host.querySelector('[data-testid="panel-signin-first"]'));
  assert.equal(restored.host.querySelector('[data-testid="option-fulfilment-delivery"]')?.getAttribute('aria-checked'), 'true');
  await restored.close();
  console.log('PASS mobile sign-in precedes personal fields and reload restores only non-sensitive choices');

  sessionStorage.clear();
  const unavailable = await mount(GuidedCheckout, { ...props, data: { ...checkout, tree: { ...tree, adoptionEligible: false }, offers: [], blockers: ['Internal reason'] } }, false);
  await click(unavailable.host.querySelector('[data-testid="button-next"]'));
  await click(unavailable.host.querySelector('[data-testid="option-fulfilment-pickup"]'));
  await click(unavailable.host.querySelector('[data-testid="button-next"]'));
  assert.ok(unavailable.host.querySelector('[data-testid="link-enquire-plan"]'));
  assert.equal(unavailable.host.querySelector('[data-testid="button-reserve"]'), null);
  assert.equal(unavailable.host.querySelector('[data-testid="checkbox-accept-terms"]'), null);
  assert.equal(unavailable.host.textContent?.includes('Internal reason'), false);
  assert.equal(requests.length, 1);
  await unavailable.close();
  console.log('PASS unavailable plans remain explorable but cannot accept a contract or create a payment');
} finally {
  await Promise.race([vite.close(), new Promise(resolve => setTimeout(resolve, 1500))]);
  win.close();
}
// React Query's successful mutation cache may retain a five-minute GC timer.
// Every assertion and cleanup above has completed; do not hold a CLI run open.
process.exit(0);
