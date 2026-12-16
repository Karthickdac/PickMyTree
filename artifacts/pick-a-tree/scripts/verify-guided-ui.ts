import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

// Isolated DOM component checks only. All HTTP is intercepted; no database,
// Auth0 account, reservation or Razorpay session is created.
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://unit.invalid/', pretendToBeVisual: true });
const win = dom.window;
for (const key of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'HTMLSelectElement', 'HTMLTextAreaElement', 'HTMLFormElement', 'DocumentFragment', 'Element', 'Node', 'NodeFilter', 'SVGElement', 'Event', 'CustomEvent', 'MouseEvent', 'MutationObserver'] as const) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? win : win[key], configurable: true });
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });
Object.defineProperty(globalThis, 'getComputedStyle', { value: win.getComputedStyle.bind(win), configurable: true });
Object.defineProperty(globalThis, 'sessionStorage', { value: win.sessionStorage, configurable: true });
Object.defineProperty(globalThis, 'requestAnimationFrame', { value: win.requestAnimationFrame.bind(win), configurable: true });
Object.defineProperty(globalThis, 'cancelAnimationFrame', { value: win.cancelAnimationFrame.bind(win), configurable: true });
win.matchMedia = (media: string) => ({ matches: true, media, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } });
win.HTMLElement.prototype.scrollIntoView = () => {};
const offlinePhotoRows = new Map<string, Record<string, any>>();
let offlinePhotoStoreCreated = false;
const completeFakeTx = (tx: Record<string, any>) => setTimeout(() => tx.oncomplete?.({ type: 'complete' }), 0);
const makeFakeStore = (tx: Record<string, any>) => ({
  createIndex() {},
  index() { return { getAll: (range?: { value?: unknown }) => {
    const request: Record<string, any> = {};
    setTimeout(() => {
      const key = JSON.stringify(range?.value);
      request.result = [...offlinePhotoRows.values()].filter(row => JSON.stringify([row.userId, row.taskId]) === key);
      request.onsuccess?.({ target: request });
      completeFakeTx(tx);
    }, 0);
    return request;
  } }; },
  getAll() {
    const request: Record<string, any> = {};
    setTimeout(() => { request.result = [...offlinePhotoRows.values()]; request.onsuccess?.({ target: request }); completeFakeTx(tx); }, 0);
    return request;
  },
  get(id: string) {
    const request: Record<string, any> = {};
    setTimeout(() => { request.result = offlinePhotoRows.get(id); request.onsuccess?.({ target: request }); completeFakeTx(tx); }, 0);
    return request;
  },
  add(value: Record<string, any>) { offlinePhotoRows.set(value.id, value); completeFakeTx(tx); },
  put(value: Record<string, any>) { offlinePhotoRows.set(value.id, value); completeFakeTx(tx); },
  delete(id: string) { offlinePhotoRows.delete(id); completeFakeTx(tx); },
});
const fakeDatabase = {
  objectStoreNames: { contains: () => offlinePhotoStoreCreated },
  close() {},
  createObjectStore() { offlinePhotoStoreCreated = true; return makeFakeStore({}); },
  transaction() {
    const tx: Record<string, any> = {};
    tx.objectStore = () => makeFakeStore(tx);
    return tx;
  },
};
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: {
  open() {
    const request: Record<string, any> = {};
    setTimeout(() => {
      request.result = fakeDatabase;
      request.onupgradeneeded?.({ target: request });
      request.onsuccess?.({ target: request });
    }, 0);
    return request;
  },
} });
Object.defineProperty(globalThis, 'IDBKeyRange', { configurable: true, value: { only: (value: unknown) => ({ value }) } });
Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async () => ({ width: 4, height: 4, close() {} }) });
win.HTMLCanvasElement.prototype.getContext = (() => ({ drawImage() {} })) as never;
win.HTMLCanvasElement.prototype.toBlob = (callback => callback(new Blob(['sanitized-webp'], { type: 'image/webp' }))) as never;

const { createElement: h, act, useState } = await import('react');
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
const evidenceTaskId = '00000000-0000-4000-8000-000000000201';
const evidenceUserId = '00000000-0000-4000-8000-000000000205';
const taskEvidenceId = '00000000-0000-4000-8000-000000000206';
const scanTreeId = '00000000-0000-4000-8000-000000000209';
const transitionTaskId = '00000000-0000-4000-8000-000000000207';
const transitionUserId = '00000000-0000-4000-8000-000000000208';
const farmAuthorityTestId = '00000000-0000-4000-8000-000000000210';
const farmAuthorityDocumentId = '00000000-0000-4000-8000-000000000211';
const taskEvidenceItems: Record<string, unknown>[] = [];
const taskStatusRequests: { url: string; body: Record<string, unknown> }[] = [];
const taskQrScans: Record<string, unknown>[] = [];
let farmAuthorityList: Record<string, any> = {
  items: [{
    id: farmAuthorityDocumentId, name: 'executed-authority.pdf', status: 'ready', sourceVersion: 2,
    byteSize: 2048, sha256: 'c'.repeat(64), reviewReason: null, reviewerName: null,
    ownedByMe: false, createdAt: '2026-12-12T10:00:00.000Z', reviewedAt: null,
    fileUrl: `/api/v1/workspace/farms/records/${farmAuthorityTestId}/authority-documents/${farmAuthorityDocumentId}/file`,
    canReview: true,
  }], canUpload: true, canReview: true,
};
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
const order = { id: orderId, treeId, treeName: tree.name, treeCode: tree.treeCode, schemeName: offer.name, schemeVersion: 1, status: 'reserved', feePaise: 10000, taxPaise: 1800, deliveryFeePaise: 0, totalPaise: 11800, fulfilment: 'pickup', expiresAt: new Date(Date.now() + 600000).toISOString(), createdAt: new Date().toISOString(), paymentMode: 'test', paymentMethod: 'razorpay', agreement: offer, message: '' };
let testOrder = { ...order, testOnly: true, activatedAt: null, endsAt: null, paymentId: null as string | null,
  message: 'No real money was collected and no adoption or tree reservation was created.' };
const requests: { url: string; body: Record<string, unknown> }[] = [];
let certificateFailure = false, pdfFailure = false;
let certificateTestMode = true;
const downloaded: { name: string; href: string }[] = [];
const metadata = () => ({
  id: `PMT-${certificateTestMode ? 'TEST-' : ''}2026-${orderId.replaceAll('-', '').toUpperCase()}`,
  orderId, testOnly: certificateTestMode, adopterName: 'Flow Adopter',
  treeName: tree.name, treeCode: tree.treeCode, farmName: 'Orchard', species: 'Mango', variety: 'Neelum',
  schemeName: offer.name, harvestBenefit: offer.benefit, durationMonths: 12,
  issuedAt: '2026-11-18T06:00:00.000Z', startsAt: null, endsAt: null,
});
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url.endsWith('/v1/me') || url.endsWith('/v1/workspace/modules')
    || url.includes('/v1/workspace/tasks/records') && (!init?.method || init.method === 'GET')) {
    return new Response(JSON.stringify({ error: 'Offline verification fixture' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.includes(`/v1/workspace/farms/records/${farmAuthorityTestId}/authority-documents`)) {
    if (url.endsWith(`/${farmAuthorityDocumentId}/review`) && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, any>;
      farmAuthorityList = { ...farmAuthorityList, canReview: false, items: [{
        ...farmAuthorityList.items[0], status: body.decision === 'approve' ? 'approved' : 'rejected',
        reviewReason: body.reason, reviewedAt: new Date().toISOString(), canReview: false,
      }] };
      return new Response(JSON.stringify(farmAuthorityList.items[0]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify(farmAuthorityList), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url === 'https://upload.invalid/task-photo' && init?.method === 'PUT') return new Response('ok', { status: 200 });
  if (url.includes(`/v1/workspace/tasks/${evidenceTaskId}/tree-scan`) && init?.method === 'POST') {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    taskQrScans.push(body);
    return new Response(JSON.stringify({ matched: body.scannedTreeId === scanTreeId, scannedTreeId: body.scannedTreeId, expectedTreeId: scanTreeId, taskVersion: body.taskVersion }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.includes(`/v1/workspace/tasks/records/${transitionTaskId}`) && init?.method === 'PATCH') {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    taskStatusRequests.push({ url, body });
    return new Response(JSON.stringify({ id: transitionTaskId, title: 'Irrigation task', status: body.status, version: 2 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.includes('/v1/workspace/tasks/') && url.endsWith('/evidence/uploads') && init?.method === 'POST') {
    return new Response(JSON.stringify({ id: taskEvidenceId, taskId: evidenceTaskId, name: 'field-photo.webp',
      status: 'pending', sourceVersion: 1, byteSize: 64, uploadUrl: 'https://upload.invalid/task-photo',
      expiresAt: new Date(Date.now() + 1_800_000).toISOString() }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.includes('/v1/workspace/tasks/') && url.endsWith(`/evidence/${taskEvidenceId}/complete`)) {
    taskEvidenceItems.splice(0, taskEvidenceItems.length, { id: taskEvidenceId, name: 'field-photo.webp', status: 'ready', ownedByMe: true });
    return new Response(JSON.stringify(taskEvidenceItems[0]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.includes('/v1/workspace/tasks/') && url.endsWith('/evidence') && init?.method !== 'POST') {
    return new Response(JSON.stringify({ items: taskEvidenceItems, canUpload: true, canReview: false }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.endsWith('/certificate')) {
    requests.push({ url, body: {} });
    return new Response(JSON.stringify(certificateFailure ? { error: 'Certificate temporarily unavailable' } : metadata()), { status: certificateFailure ? 503 : 200, headers: { 'Content-Type': 'application/json' } });
  }
  if (url.endsWith('/certificate.pdf')) {
    requests.push({ url, body: {} });
    return new Response(pdfFailure ? JSON.stringify({ error: 'PDF temporarily unavailable' }) : '%PDF-1.7\nPrivate component fixture', { status: pdfFailure ? 503 : 200, headers: { 'Content-Type': pdfFailure ? 'application/json' : 'application/pdf' } });
  }
  if (url.includes('/v1/payment-tests')) {
    requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : {} });
    if (url.endsWith('/payment')) return new Response(JSON.stringify({ keyId: 'rzp_test_PublicFixture', providerOrderId: 'order_PrivateVerification', amount: testOrder.totalPaise, currency: 'INR', name: 'Flow Adopter', contact: '+919000001001', order: { ...testOrder, status: 'payment-pending' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/verify')) testOrder = { ...testOrder, status: 'active', paymentId: 'pay_PrivateVerification' };
    return new Response(JSON.stringify(testOrder), { status: url.endsWith('/v1/payment-tests') ? 201 : 200, headers: { 'Content-Type': 'application/json' } });
  }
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
async function setValue(host: HTMLElement, selector: string, value: string) {
  const element = host.querySelector(selector) as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null;
  assert.ok(element, `Expected input ${selector}.`);
  await act(async () => {
    const prototype = element instanceof win.HTMLSelectElement ? win.HTMLSelectElement.prototype
      : element instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new win.Event(element instanceof win.HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
async function settle() { await act(async () => { await new Promise(resolve => setTimeout(resolve, 240)); }); }

try {
  const analytics = await vite.ssrLoadModule('/src/lib/analytics.ts');
  const trackedEvents: Array<{ name: string; data?: Record<string, string | number | boolean> }> = [];
  Object.defineProperty(win, 'umami', { configurable: true, value: {
    track: (name: string, data?: Record<string, string | number | boolean>) => trackedEvents.push({ name, data }),
  } });
  win.sessionStorage.clear();
  assert.equal(analytics.trackEvent('checkout_test', { payment_mode: 'live' }), true);
  analytics.trackEventOncePerSession('fixture:order', 'order_activated', { payment_mode: 'live' });
  analytics.trackEventOncePerSession('fixture:order', 'order_activated', { payment_mode: 'live' });
  assert.deepEqual(trackedEvents.map(event => event.name), ['checkout_test', 'order_activated']);
  Object.defineProperty(win, 'umami', { configurable: true, value: {
    track: () => { throw new Error('analytics unavailable'); },
  } });
  assert.equal(analytics.trackEvent('checkout_test_failure'), false);
  Object.defineProperty(win, 'umami', { configurable: true, value: undefined });
  console.log('PASS checkout analytics is optional, deduplicated per session and isolated from tracking failures');

  const { GuidedCheckout } = await vite.ssrLoadModule('/src/components/adoption/guided-checkout.tsx');
  const { TreeDetailPage } = await vite.ssrLoadModule('/src/components/adoption/tree-plans-page.tsx');
  const { AdoptionOrderPage } = await vite.ssrLoadModule('/src/pages/checkout.tsx');
  const { filterTreesBySpecies } = await vite.ssrLoadModule('/src/pages/office-bookings.tsx');
  const { CertificatePanel } = await vite.ssrLoadModule('/src/components/adoption/certificate-panel.tsx');
  const flow = await vite.ssrLoadModule('/src/lib/adoption-flow.ts');
  const typedTrees = [
    { id: 'mango-one', species: 'Mango' },
    { id: 'mango-two', species: 'mango ' },
    { id: 'coconut-one', species: 'Coconut' },
  ];
  assert.deepEqual(filterTreesBySpecies(typedTrees, 'MANGO').map((item: { id: string }) => item.id), ['mango-one', 'mango-two']);
  assert.deepEqual(filterTreesBySpecies(typedTrees, 'Coconut').map((item: { id: string }) => item.id), ['coconut-one']);
  assert.deepEqual(filterTreesBySpecies(typedTrees, '').map((item: { id: string }) => item.id), []);
  console.log('PASS office tree selector filters by selected species and blocks untyped tree lists');
  const { TaskEvidencePanel } = await vite.ssrLoadModule('/src/components/field-tasks/task-evidence.tsx');
  const { TransitionDialog } = await vite.ssrLoadModule('/src/components/records.tsx');
  const taskDrafts = await vite.ssrLoadModule('/src/lib/field-task-drafts.ts');
  const taskListCache = await vite.ssrLoadModule('/src/lib/field-task-list-cache.ts');
  const transitionDrafts = await vite.ssrLoadModule('/src/lib/field-task-transition-drafts.ts');
  const offlinePhotos = await vite.ssrLoadModule('/src/lib/field-task-offline-photos.ts');
  const { HarvestLotForm } = await vite.ssrLoadModule('/src/components/harvest/lot-form.tsx');
  const { HarvestEvidencePanel } = await vite.ssrLoadModule('/src/components/harvest/harvest-evidence.tsx');
  const { HarvestAllocationList } = await vite.ssrLoadModule('/src/pages/portal.tsx');
  const { ActionForm: InventoryActionForm } = await vite.ssrLoadModule('/src/components/inventory/inventory-ledger.tsx');
  const { InventoryEvidencePanel } = await vite.ssrLoadModule('/src/components/inventory/inventory-evidence.tsx');
  const { ObservationEvidencePanel } = await vite.ssrLoadModule('/src/components/records/observation-evidence.tsx');
  const { AssessmentEvidencePanel } = await vite.ssrLoadModule('/src/components/records/assessment-evidence.tsx');
  const { ProductSafetyDocumentsPanel } = await vite.ssrLoadModule('/src/components/records/product-safety-documents.tsx');
  const { FarmAuthorityDocumentsPanel } = await vite.ssrLoadModule('/src/components/records/farm-authority-documents.tsx');
  const observationId = '00000000-0000-4000-8000-000000000301';
  const observationClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  observationClient.setQueryData(api.getListObservationEvidenceQueryKey(observationId), {
    items: [{
      id: '00000000-0000-4000-8000-000000000302', name: 'irrigation.webp', status: 'ready',
      sourceVersion: 1, byteSize: 512, sha256: 'a'.repeat(64), reviewReason: null,
      uploadedByName: 'Field worker', reviewerName: null, ownedByMe: true,
      createdAt: '2026-12-12T10:00:00.000Z', reviewedAt: null, fileUrl: null,
    }],
    canUpload: true, canReview: false,
  });
  const observationHost = document.createElement('div'); document.body.append(observationHost);
  const observationRoot = createRoot(observationHost);
  await act(async () => { observationRoot.render(h(QueryClientProvider, { client: observationClient }, h(ObservationEvidencePanel, {
    record: { id: observationId, title: 'Irrigation visit', status: 'draft', version: 2, data: {}, createdAt: '2026-12-12T10:00:00.000Z' },
  } as never))); });
  await settle();
  assert.ok(observationHost.textContent?.includes('Private field photos'));
  assert.ok(observationHost.textContent?.includes('earlier draft'));
  assert.ok(observationHost.querySelector('[data-testid="input-observation-evidence"]'));
  await act(() => observationRoot.unmount()); observationClient.clear(); observationHost.remove();
  console.log('PASS observation evidence upload panel and stale-photo warning after draft edits');
  const assessmentId = '00000000-0000-4000-8000-000000000303';
  const assessmentClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  assessmentClient.setQueryData(api.getListAssessmentEvidenceQueryKey(assessmentId), {
    items: [{
      id: '00000000-0000-4000-8000-000000000304', name: 'assessment.webp', status: 'ready',
      sourceVersion: 1, byteSize: 512, sha256: 'd'.repeat(64), reviewReason: null,
      uploadedByName: 'Assigned agronomist', reviewerName: null, ownedByMe: true,
      createdAt: '2026-12-12T10:00:00.000Z', reviewedAt: null, fileUrl: null,
    }],
    canUpload: true, canReview: false,
  });
  const assessmentHost = document.createElement('div'); document.body.append(assessmentHost);
  const assessmentRoot = createRoot(assessmentHost);
  await act(async () => { assessmentRoot.render(h(QueryClientProvider, { client: assessmentClient }, h(AssessmentEvidencePanel, {
    record: { id: assessmentId, title: 'Leaf health assessment', status: 'draft', version: 2, data: {}, createdAt: '2026-12-12T10:00:00.000Z' },
  } as never))); });
  await settle();
  assert.ok(assessmentHost.textContent?.includes('Assessment evidence'));
  assert.ok(assessmentHost.textContent?.includes('earlier draft'));
  assert.ok(assessmentHost.querySelector('[data-testid="input-assessment-evidence"]'));
  await act(() => assessmentRoot.unmount()); assessmentClient.clear(); assessmentHost.remove();
  console.log('PASS assessment evidence panel requires current-version private photos before recommendations');
  const productId = '00000000-0000-4000-8000-000000000401';
  const productClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  productClient.setQueryData(api.getListProductSafetyDocumentsQueryKey(productId), {
    items: [{
      id: '00000000-0000-4000-8000-000000000402', name: 'manufacturer-safety.pdf', status: 'ready',
      sourceVersion: 1, byteSize: 2048, sha256: 'b'.repeat(64), reviewReason: null,
      uploadedByName: 'Agronomy staff', reviewerName: null, ownedByMe: true,
      createdAt: '2026-12-12T10:00:00.000Z', reviewedAt: null,
      fileUrl: `/api/v1/workspace/products/records/${productId}/safety-documents/00000000-0000-4000-8000-000000000402/file`,
    }],
    canUpload: true, canReview: false,
  });
  const productHost = document.createElement('div'); document.body.append(productHost);
  const productRoot = createRoot(productHost);
  await act(async () => { productRoot.render(h(QueryClientProvider, { client: productClient }, h(ProductSafetyDocumentsPanel, {
    record: { id: productId, title: 'Product record', status: 'draft', version: 2, data: {}, createdAt: '2026-12-12T10:00:00.000Z' },
  } as never))); });
  await settle();
  assert.ok(productHost.textContent?.includes('Private safety documents'));
  assert.ok(productHost.textContent?.includes('earlier product draft'));
  assert.ok(productHost.querySelector('[data-testid="input-product-safety-document"]'));
  assert.ok(productHost.querySelector('[data-testid="download-product-safety-document-00000000-0000-4000-8000-000000000402"]'));
  await act(() => productRoot.unmount()); productClient.clear(); productHost.remove();
  console.log('PASS private product safety-document panel, PDF download and stale-version warning');
  const authorityClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const authorityHost = document.createElement('div'); document.body.append(authorityHost);
  const authorityRoot = createRoot(authorityHost);
  await act(async () => { authorityRoot.render(h(QueryClientProvider, { client: authorityClient }, h(FarmAuthorityDocumentsPanel, {
    farmId: farmAuthorityTestId, version: 2,
  }))); });
  await settle();
  assert.ok(authorityHost.textContent?.includes('Private farm authority documents'));
  assert.ok(authorityHost.textContent?.includes('different administrator'));
  assert.ok(authorityHost.querySelector('[data-testid="input-farm-authority-document"]'));
  assert.ok(authorityHost.querySelector(`[data-testid="button-approve-farm-authority-${farmAuthorityDocumentId}"]`));
  await setValue(authorityHost, `#authority-review-${farmAuthorityDocumentId}`, 'Reviewed signed document and current farm authority.');
  await click(authorityHost.querySelector(`[data-testid="button-approve-farm-authority-${farmAuthorityDocumentId}"]`));
  assert.ok(authorityHost.textContent?.includes('independently approved for its current farm revision'));
  await act(() => authorityRoot.unmount()); authorityClient.clear(); authorityHost.remove();
  console.log('PASS private farm authority PDF upload guidance and independent-review controls');
  const { default: PrivatePassportPage } = await vite.ssrLoadModule('/src/pages/private-passport.tsx');
  const { SiteLanguageProvider } = await vite.ssrLoadModule('/src/components/site/language.tsx');
  const passportId = '00000000-0000-4000-8000-000000000501';
  const passportClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  passportClient.setQueryData(api.getGetMeQueryKey(), { id: '00000000-0000-4000-8000-000000000502', displayName: 'Passport owner', profile: { language: 'en' } });
  passportClient.setQueryData(api.getGetPrivatePassportQueryKey(passportId), {
    adoption: { id: passportId, mode: 'live', paymentMode: 'live', schemeName: 'Mango harvest', schemeVersion: 2,
      agreement: { benefit: 'Measured harvest entitlement' }, fulfilment: 'pickup', activatedAt: '2026-01-01T00:00:00.000Z',
      endsAt: '2027-01-01T00:00:00.000Z' },
    tree: { id: treeId, name: tree.name, treeCode: tree.treeCode, species: 'Mango', variety: 'Neelum',
      zone: 'A', age: '6 years', condition: 'Healthy', status: 'adopted', images: [] },
    farmName: 'Orchard', district: 'Madurai', verified: true, inspectionDate: '2026-12-01',
    inspectionValidUntil: '2027-12-01', observations: [], harvests: [{
      id: '00000000-0000-4000-8000-000000000503', lotCode: 'LOT-2026-01', season: '2026',
      harvestDate: '2026-11-20', harvestTime: null, allocatedGrams: 5000, fulfilment: 'pickup',
      recordedAt: '2026-11-21T00:00:00.000Z',
    }], timeline: [],
  });
  const passportLocation = memoryLocation({ path: `/portal/trees/${passportId}`, record: true });
  const passportHost = document.createElement('div'); document.body.append(passportHost);
  const passportRoot = createRoot(passportHost);
  await act(async () => { passportRoot.render(h(QueryClientProvider, { client: passportClient },
    h(SiteLanguageProvider, {}, h(Router, { hook: passportLocation.hook }, h(Route, { path: '/portal/trees/:id' }, h(PrivatePassportPage, {})))))); });
  await settle();
  assert.ok(passportHost.textContent?.includes('Verified harvest allocations'));
  assert.ok(passportHost.textContent?.includes('5,000 g'));
  assert.ok(passportHost.textContent?.includes('Packing, dispatch and delivery are not yet confirmed.'));
  await act(() => passportRoot.unmount()); passportClient.clear(); passportHost.remove();
  console.log('PASS Tree Passport shows measured allocation without claiming fulfilment');
  const { TreeIdentityQrPanel } = await vite.ssrLoadModule('/src/components/records/tree-identity-qr.tsx');
  const qrRecord = { id: treeId, module: 'trees', title: tree.name, status: 'available', version: 1,
    createdAt: new Date().toISOString(), data: { treeCode: 'UNIT-MANGO' } };
  const qrHost = document.createElement('div'); document.body.append(qrHost);
  const qrRoot = createRoot(qrHost);
  await act(() => qrRoot.render(h(TreeIdentityQrPanel, { record: qrRecord })));
  assert.ok(qrHost.textContent?.includes('Permanent tree label'));
  assert.ok(qrHost.textContent?.includes('UNIT-MANGO'));
  assert.equal(qrHost.querySelector('img')?.getAttribute('src'), `/api/v1/workspace/trees/records/${treeId}/qr.svg`);
  assert.equal(qrHost.querySelector('a[data-testid="link-print-tree-qr"]')?.getAttribute('target'), '_blank');
  await act(() => qrRoot.unmount()); qrHost.remove();
  console.log('PASS permanent tree QR label panel exposes print-ready public identity and no private farm data');
  async function mount(component: unknown, props: Record<string, unknown>, signedIn: boolean, route: boolean | 'test-order' = false, savedAddresses?: Array<{ id: string; label: string; recipient: string; address: string; isDefault: boolean }>) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    qc.setQueryData(api.getGetMeQueryKey(), signedIn ? { displayName: 'Flow Adopter', profile: {
      displayName: 'Flow Adopter', address: '12 Orchard Road, District, PIN',
      ...(savedAddresses ? { addresses: savedAddresses } : {}),
    } } : null);
    qc.setQueryData(api.getGetPublicTreeQueryKey(treeId), { tree, schemes: [plan] });
    qc.setQueryData(api.getGetAdoptionCheckoutQueryKey(treeId), checkout);
    qc.setQueryData(api.getListPublicPlansQueryKey(), plans);
    qc.setQueryData(api.getGetRazorpayTestOrderQueryKey(orderId), testOrder);
    const memory = memoryLocation({ path: route === 'test-order' ? `/payment-tests/${orderId}` : `/adopt/${treeId}`, record: true });
    const host = document.createElement('div'); document.body.append(host);
    const root = createRoot(host);
    await act(async () => { root.render(h(QueryClientProvider, { client: qc },
      h(SiteLanguageProvider, {}, h(Router, { hook: memory.hook },
        route ? h(Route, { path: route === 'test-order' ? '/payment-tests/:id' : '/adopt/:id' }, h(component as never, props)) : h(component as never, props))))); });
    await settle();
    return { host, memory, async close() { await act(() => root.unmount()); qc.clear(); host.remove(); } };
  }
  const sourcePhoto = new win.File(['camera-jpeg'], 'orchard.jpg', { type: 'image/jpeg' });
  const queuedPhoto = await offlinePhotos.saveFieldTaskOfflinePhoto(evidenceUserId, evidenceTaskId, 1, sourcePhoto);
  assert.equal(queuedPhoto.file.type, 'image/webp');
  assert.equal(queuedPhoto.file.name.endsWith('.webp'), true);
  assert.equal((await offlinePhotos.listFieldTaskOfflinePhotos(evidenceUserId, evidenceTaskId)).length, 1);
  const rebasedPhotos = await offlinePhotos.rebaseFieldTaskOfflinePhotos(evidenceUserId, evidenceTaskId, 2);
  assert.equal(rebasedPhotos[0]?.baseVersion, 2);
  await offlinePhotos.removeFieldTaskOfflinePhoto(queuedPhoto.id, evidenceUserId, evidenceTaskId);
  assert.equal((await offlinePhotos.listFieldTaskOfflinePhotos(evidenceUserId, evidenceTaskId)).length, 0);
  console.log('PASS offline field photos are metadata-free, user/task scoped, versioned, expiring and removable');
  Object.defineProperty(win.navigator, 'onLine', { value: false, configurable: true });
  const transitionClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  const transitionHost = document.createElement('div'); document.body.append(transitionHost);
  const transitionRoot = createRoot(transitionHost);
  let transitionClosed = false;
  const transitionRecord = { id: transitionTaskId, title: 'Irrigation task', status: 'assigned', version: 1,
    data: {}, allowedTransitions: ['accepted'], createdAt: '2026-03-15T00:00:00.000Z' };
  await act(async () => { transitionRoot.render(h(QueryClientProvider, { client: transitionClient }, h(TransitionDialog, {
    moduleKey: 'tasks', record: transitionRecord, to: 'accepted', userId: transitionUserId,
    onRefreshRecord: async () => {}, onClose: () => { transitionClosed = true; },
  } as never))); });
  await settle();
  await setValue(document.body, '[data-testid="input-transition-reason"]', 'Accept assigned irrigation work.');
  await click(document.body.querySelector('[data-testid="button-confirm-transition"]'));
  assert.equal(taskStatusRequests.length, 0);
  assert.ok(document.body.textContent?.includes('The task status has not changed on the server.'));
  assert.equal(transitionDrafts.loadFieldTaskTransitionDraft(transitionUserId, transitionTaskId)?.targetStatus, 'accepted');
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  await act(() => { win.dispatchEvent(new win.Event('online')); });
  await settle();
  assert.equal((document.body.querySelector('[data-testid="button-confirm-transition"]') as HTMLButtonElement).disabled, true);
  await act(async () => { transitionRoot.render(h(QueryClientProvider, { client: transitionClient }, h(TransitionDialog, {
    moduleKey: 'tasks', record: { ...transitionRecord, version: 2 }, to: 'accepted', userId: transitionUserId,
    onRefreshRecord: async () => {}, onClose: () => { transitionClosed = true; },
  } as never))); });
  await act(async () => {
    (document.body.querySelector('[data-testid="button-refresh-offline-task-transition"]') as HTMLButtonElement).click();
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  await settle();
  assert.ok(document.body.querySelector('[data-testid="button-rebase-offline-task-transition"]'));
  await click(document.body.querySelector('[data-testid="button-rebase-offline-task-transition"]'));
  assert.equal(transitionDrafts.loadFieldTaskTransitionDraft(transitionUserId, transitionTaskId)?.baseVersion, 2);
  await click(document.body.querySelector('[data-testid="button-confirm-transition"]'));
  assert.equal(taskStatusRequests.length, 1);
  assert.equal(taskStatusRequests[0]?.body.status, 'accepted');
  assert.equal(taskStatusRequests[0]?.body.version, 2);
  assert.equal(transitionDrafts.loadFieldTaskTransitionDraft(transitionUserId, transitionTaskId), null);
  assert.equal(transitionClosed, true);
  await act(() => transitionRoot.unmount()); transitionClient.clear(); transitionHost.remove();
  console.log('PASS task status changes can be drafted offline but sync only after online refresh and explicit confirmation');
  const persistedDraft = taskDrafts.saveFieldTaskNoteDraft(evidenceUserId, evidenceTaskId, 1, 'Record the irrigation inspection.');
  assert.equal(taskDrafts.loadFieldTaskNoteDraft(evidenceUserId, evidenceTaskId)?.reason, 'Record the irrigation inspection.');
  assert.equal(persistedDraft?.baseVersion, 1);
  taskDrafts.removeFieldTaskNoteDraft(evidenceUserId, evidenceTaskId);
  const cachedListUser = '00000000-0000-4000-8000-000000000212';
  assert.equal(taskListCache.saveFieldTaskList(cachedListUser, { page: 1 }, {
    items: [{ id: evidenceTaskId, title: 'Irrigation check', status: 'in-progress', version: 2,
      createdAt: '2026-12-12T10:00:00.000Z', farmId: 'farm-private', treeId: scanTreeId, allowedTransitions: ['blocked'],
      data: { category: 'irrigation', dueDate: '2026-12-13', instructions: 'Check the east row.', completionNotes: 'Internal staff note', evidenceIds: ['private-file'], latitude: 10.123 } }],
    total: 40, page: 1, pageSize: 25,
  }), true);
  const cachedList = taskListCache.loadFieldTaskList(cachedListUser, { page: 1 });
  assert.equal(cachedList?.items.length, 1);
  assert.equal(cachedList?.total, 1, 'offline list pagination must not imply uncached pages');
  assert.deepEqual(Object.keys(cachedList?.items[0]?.data ?? {}).sort(), ['category', 'dueDate', 'instructions']);
  assert.equal(taskListCache.hasFieldTaskListCache(cachedListUser), true);
  assert.equal(taskListCache.loadFieldTaskList('00000000-0000-4000-8000-000000000213', { page: 1 }), null);
  assert.equal(taskListCache.rememberedFieldTaskUser(), cachedListUser);
  taskListCache.clearFieldTaskListCache(cachedListUser);
  assert.equal(taskListCache.hasFieldTaskListCache(cachedListUser), false);
  console.log('PASS offline task-list cache persists across reloads, scopes by user and strips customer, evidence and location fields');
  const offlineWorkspaceUser = '00000000-0000-4000-8000-000000000214';
  taskListCache.saveFieldTaskList(offlineWorkspaceUser, { page: 1 }, {
    items: [{ id: evidenceTaskId, title: 'Saved irrigation task', status: 'in-progress', version: 2,
      createdAt: '2026-12-12T10:00:00.000Z', data: { category: 'irrigation', instructions: 'Check the east row.' }, allowedTransitions: ['blocked'] }],
    total: 1, page: 1, pageSize: 25,
  });
  Object.defineProperty(win.navigator, 'onLine', { value: false, configurable: true });
  const { default: WorkspacePage } = await vite.ssrLoadModule('/src/pages/workspace.tsx');
  const workspaceClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const workspaceLocation = memoryLocation({ path: '/workspace/tasks', record: true });
  const workspaceHost = document.createElement('div'); document.body.append(workspaceHost);
  const workspaceRoot = createRoot(workspaceHost);
  await act(async () => { workspaceRoot.render(h(QueryClientProvider, { client: workspaceClient },
    h(SiteLanguageProvider, {}, h(Router, { hook: workspaceLocation.hook }, h(Route, { path: '/workspace/:module' }, h(WorkspacePage, {})))))); });
  await settle(); await settle();
  assert.ok(workspaceHost.querySelector('[data-testid="banner-cached-task-list"]'));
  assert.ok(workspaceHost.textContent?.includes('Saved irrigation task'));
  await act(() => workspaceRoot.unmount()); workspaceClient.clear(); workspaceHost.remove();
  taskListCache.clearFieldTaskListCache(offlineWorkspaceUser);
  console.log('PASS workspace reopens the last authorized task list after a reload while offline');
  const evidenceQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  evidenceQueryClient.setQueryData(api.getListTaskEvidenceQueryKey(evidenceTaskId), { items: [], canUpload: true, canReview: false });
  const evidenceHost = document.createElement('div'); document.body.append(evidenceHost);
  const evidenceRoot = createRoot(evidenceHost);
  await act(async () => { evidenceRoot.render(h(QueryClientProvider, { client: evidenceQueryClient }, h(TaskEvidencePanel, {
    task: { id: evidenceTaskId, title: 'Irrigation check', status: 'in-progress', version: 1, treeId: scanTreeId, data: {}, createdAt: '2026-03-15T00:00:00.000Z' },
    userId: evidenceUserId,
    onRefreshTask: async () => {},
  } as never))); });
  await settle();
  assert.ok(evidenceHost.textContent?.includes('Add field photos'));
  assert.ok(evidenceHost.textContent?.includes('Offline'));
  const offlineInput = evidenceHost.querySelector('[data-testid="input-task-evidence-photos"]') as HTMLInputElement;
  assert.equal(offlineInput.disabled, false);
  const cameraFile = new win.File(['offline-camera-source'], 'camera.jpg', { type: 'image/jpeg' });
  const cameraFiles = Object.assign([cameraFile], { item(index: number) { return this[index] ?? null; } }) as unknown as FileList;
  Object.defineProperty(offlineInput, 'files', { configurable: true, value: cameraFiles });
  await act(async () => { offlineInput.dispatchEvent(new win.Event('change', { bubbles: true })); await new Promise(resolve => setTimeout(resolve, 20)); });
  await settle();
  assert.ok(evidenceHost.textContent?.includes('1 photo saved on this device'));
  const savedOffline = await offlinePhotos.listFieldTaskOfflinePhotos(evidenceUserId, evidenceTaskId);
  assert.equal(savedOffline.length, 1);
  assert.equal(savedOffline[0]?.baseVersion, 1);
  assert.ok(evidenceHost.textContent?.includes('Offline — notes and sanitized photos stay on this device.'));
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  await act(() => { win.dispatchEvent(new win.Event('online')); });
  await settle();
  await setValue(evidenceHost, '[data-testid="input-tree-qr-link"]', `https://pickmytree.invalid/adopt/${scanTreeId}`);
  await click(evidenceHost.querySelector('[data-testid="button-verify-tree-qr"]'));
  assert.equal(taskQrScans.length, 1);
  assert.equal(taskQrScans[0]?.scannedTreeId, scanTreeId);
  assert.ok(evidenceHost.textContent?.includes('Tree QR matches this task. The scan was recorded.'));
  assert.equal((evidenceHost.querySelector('[data-testid="button-sync-offline-field-photos"]') as HTMLButtonElement).disabled, true);
  await act(async () => {
    (evidenceHost.querySelector('[data-testid="button-refresh-task-before-offline-sync"]') as HTMLButtonElement).click();
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  await settle();
  assert.equal((evidenceHost.querySelector('[data-testid="button-sync-offline-field-photos"]') as HTMLButtonElement).disabled, false);
  await act(async () => {
    (evidenceHost.querySelector('[data-testid="button-sync-offline-field-photos"]') as HTMLButtonElement).click();
    await new Promise(resolve => setTimeout(resolve, 60));
  });
  await settle();
  assert.equal((await offlinePhotos.listFieldTaskOfflinePhotos(evidenceUserId, evidenceTaskId)).length, 0);
  assert.equal(taskEvidenceItems.length, 1);
  assert.ok(evidenceHost.textContent?.includes('Offline photos are now uploaded privately.'));
  assert.ok(evidenceHost.querySelector('[data-testid="input-field-task-note"]'));
  await setValue(evidenceHost, '[data-testid="input-field-task-note"]', 'Irrigation complete; valve check passed.');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)); });
  assert.equal(taskDrafts.loadFieldTaskNoteDraft(evidenceUserId, evidenceTaskId)?.reason, 'Irrigation complete; valve check passed.');
  await act(() => evidenceRoot.unmount()); evidenceQueryClient.clear(); evidenceHost.remove();
  taskDrafts.removeFieldTaskNoteDraft(evidenceUserId, evidenceTaskId);
  Object.defineProperty(win.navigator, 'onLine', { value: true, configurable: true });
  const conflictTaskId = '00000000-0000-4000-8000-000000000206';
  taskDrafts.saveFieldTaskNoteDraft(evidenceUserId, conflictTaskId, 1, 'Review the irrigation task.');
  const conflictQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  conflictQueryClient.setQueryData(api.getListTaskEvidenceQueryKey(conflictTaskId), { items: [], canUpload: true, canReview: false });
  const conflictHost = document.createElement('div'); document.body.append(conflictHost);
  const conflictRoot = createRoot(conflictHost);
  await act(async () => { conflictRoot.render(h(QueryClientProvider, { client: conflictQueryClient }, h(TaskEvidencePanel, {
    task: { id: conflictTaskId, title: 'Irrigation check', status: 'in-progress', version: 2, data: {}, createdAt: '2026-03-15T00:00:00.000Z' },
    userId: evidenceUserId,
  } as never))); });
  await settle();
  assert.ok(conflictHost.querySelector('[data-testid="alert-field-task-conflict"]'));
  await act(async () => { (conflictHost.querySelector('[data-testid="button-rebase-field-task-draft"]') as HTMLButtonElement).click(); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)); });
  assert.equal(taskDrafts.loadFieldTaskNoteDraft(evidenceUserId, conflictTaskId)?.baseVersion, 2);
  await act(() => conflictRoot.unmount()); conflictQueryClient.clear(); conflictHost.remove();
  taskDrafts.removeFieldTaskNoteDraft(evidenceUserId, conflictTaskId);
  const reviewTaskId = '00000000-0000-4000-8000-000000000202';
  const reviewQueryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
  reviewQueryClient.setQueryData(api.getListTaskEvidenceQueryKey(reviewTaskId), {
    canUpload: false, canReview: true,
    items: [{ id: '00000000-0000-4000-8000-000000000203', taskId: reviewTaskId, name: 'Field photo.webp',
      status: 'submitted', byteSize: 500, createdAt: '2026-03-15T00:00:00.000Z',
      submissionId: '00000000-0000-4000-8000-000000000204', reviewReason: null, ownedByMe: false }],
  });
  const reviewHost = document.createElement('div'); document.body.append(reviewHost);
  const reviewRoot = createRoot(reviewHost);
  await act(async () => { reviewRoot.render(h(QueryClientProvider, { client: reviewQueryClient }, h(TaskEvidencePanel, {
    task: { id: reviewTaskId, title: 'Pruning check', status: 'evidence-submitted', version: 2, data: {}, createdAt: '2026-03-15T00:00:00.000Z' },
  } as never))); });
  await settle();
  assert.ok(reviewHost.textContent?.includes('Approve and complete'));
  assert.ok(reviewHost.textContent?.includes('Return to worker'));
  await act(() => reviewRoot.unmount()); reviewQueryClient.clear(); reviewHost.remove();
  console.log('PASS offline task notes and photos stay local until an explicit, version-checked sync; independent review controls follow server permissions');
  const props = { data: checkout, plans, schemes: [plan], preferred: offer.schemeId, plansFailed: false, retryPlans() {} };
  let harvested: Record<string, unknown> | null = null;
  const harvestForm = await mount(HarvestLotForm, {
    mode: 'create',
    farms: [{ id: '00000000-0000-4000-8000-000000000010', name: 'Orchard', trees: [{ id: treeId, name: tree.name, treeCode: tree.treeCode }] }],
    pending: false, failure: '', onCancel() {}, onSubmit(input: Record<string, unknown>) { harvested = input; },
  }, false, true);
  await setValue(harvestForm.host, '[data-testid="input-harvest-lot-code"]', 'LOT-UNIT-01');
  await setValue(harvestForm.host, '[data-testid="input-harvest-gross"]', '12.345');
  await setValue(harvestForm.host, '[data-testid="input-harvest-retained"]', '11.345');
  await setValue(harvestForm.host, '[data-testid="input-harvest-rejected"]', '1');
  await setValue(harvestForm.host, '[id="grade-kg-0"]', '11.345');
  await click([...harvestForm.host.querySelectorAll('button')].find(button => button.textContent?.includes('Add loss')) ?? null);
  await setValue(harvestForm.host, '[id="loss-category-0"]', 'Blemished');
  await setValue(harvestForm.host, '[id="loss-kg-0"]', '1');
  await setValue(harvestForm.host, '[id="loss-reason-0"]', 'Visible bruising');
  await setValue(harvestForm.host, '[data-testid="input-harvest-method-reference"]', 'Scale bay 2');
  await setValue(harvestForm.host, '[data-testid="input-harvest-calibration-reference"]', 'CAL-UNIT-01');
  await setValue(harvestForm.host, '[data-testid="input-harvest-evidence-reference"]', 'WEIGH-UNIT-01');
  await setValue(harvestForm.host, '[data-testid="input-harvest-time"]', '12:30');
  const saveLot = harvestForm.host.querySelector('[data-testid="button-save-harvest-lot"]') as HTMLButtonElement;
  assert.equal(saveLot.disabled, false);
  await setValue(harvestForm.host, '[data-testid="input-harvest-retained"]', '11.346');
  assert.equal(saveLot.disabled, true);
  await setValue(harvestForm.host, '[data-testid="input-harvest-retained"]', '11.345');
  await click(saveLot);
  assert.ok(harvested);
  const capturedMeasurement = harvested.measurement as { grossGrams: number; retainedGrams: number; rejectedGrams: number; harvestTime: string | null; gradeBreakdown: { grams: number }[]; lossBreakdown: { grams: number }[] };
  assert.equal(capturedMeasurement.grossGrams, 12345);
  assert.equal(capturedMeasurement.retainedGrams, 11345);
  assert.equal(capturedMeasurement.rejectedGrams, 1000);
  assert.equal(capturedMeasurement.harvestTime, '12:30');
  assert.equal(capturedMeasurement.gradeBreakdown[0]?.grams, 11345);
  assert.equal(capturedMeasurement.lossBreakdown[0]?.grams, 1000);
  await harvestForm.close();
  console.log('PASS harvest form converts kg to exact grams and blocks unreconciled grade/loss totals');
  const harvestEvidence = await mount(HarvestEvidencePanel, {
    lotId: '00000000-0000-4000-8000-000000000301', revision: 1, canUpload: true,
    evidence: [{
      id: '00000000-0000-4000-8000-000000000302', revision: 1, name: 'Lot proof photo.webp',
      status: 'ready', byteSize: 512, sha256: 'a'.repeat(64), reviewReason: null,
      uploadedByName: 'Field operator', reviewedByName: null, ownedByMe: true,
      createdAt: new Date().toISOString(), submittedAt: null, reviewedAt: null,
    }],
  }, true);
  assert.ok(harvestEvidence.host.textContent?.includes('Private harvest photo evidence'));
  assert.ok(harvestEvidence.host.textContent?.includes('At least one validated photo is required'));
  assert.ok(harvestEvidence.host.querySelector('[data-testid="input-harvest-evidence-photos"]'));
  assert.ok(harvestEvidence.host.textContent?.includes('SHA-256'));
  await harvestEvidence.close();
  console.log('PASS harvest evidence UI explains private photo handling and exposes the current revision proof uploader');
  const inventoryEvidence = await mount(InventoryEvidencePanel, {
    batchId: '00000000-0000-4000-8000-000000000401', canUpload: true,
    evidence: [{
      id: '00000000-0000-4000-8000-000000000402', name: 'Supplier label.webp',
      status: 'ready', byteSize: 512, sha256: 'b'.repeat(64), reviewReason: null,
      uploadedByName: 'Farm manager', reviewerName: null, ownedByMe: true,
      createdAt: new Date().toISOString(), reviewedAt: null,
    }],
  }, true);
  assert.ok(inventoryEvidence.host.textContent?.includes('Private supplier-batch photos'));
  assert.ok(inventoryEvidence.host.textContent?.includes('At least one validated photo is required'));
  assert.ok(inventoryEvidence.host.querySelector('[data-testid="input-inventory-evidence-photos"]'));
  await inventoryEvidence.close();
  console.log('PASS inventory evidence UI shows private receipt photos and its quarantine uploader');
  const harvestHistory = await mount(HarvestAllocationList, {
    items: [{ id: 'allocation-1', title: 'Mango Harvest Box · Mango tree 1', status: 'allocated', version: 1,
      createdAt: '2026-03-15T10:00:00.000Z', data: {
        schemeName: 'Mango Harvest Box', schemeVersion: 1, treeName: 'Mango tree 1', treeCode: 'PAT-MAN-001',
        lotCode: 'LOT-VERIFY-01', harvestDate: '2026-03-15', harvestTime: '12:30', season: '2026-main', allocatedGrams: 2000,
        fulfilment: 'pickup', message: 'This quantity comes from an independently verified harvest lot. Packing and delivery are not yet recorded.',
      } }],
    empty: { title: 'No harvest allocations yet', body: 'Your verified allocations will appear here.' },
  }, true, false);
  assert.ok(harvestHistory.host.textContent?.includes('2,000 g · 2 kg'));
  assert.ok(harvestHistory.host.textContent?.includes('12:30 India'));
  assert.ok(harvestHistory.host.textContent?.includes('Harvest allocated'));
  assert.ok(harvestHistory.host.textContent?.includes('Packing and delivery are not yet recorded.'));
  assert.ok(!harvestHistory.host.textContent?.includes('Delivered'));
  await harvestHistory.close();
  console.log('PASS customer harvest card shows measured allocation without claiming delivery');

  const inventoryLookups = { farms: [{ id: '00000000-0000-4000-8000-000000000010', name: 'Orchard' }],
    products: [{ id: '00000000-0000-4000-8000-000000000020', name: 'Care product', approvedUseCodes: ['SOIL-CARE'], safetyReference: 'SAFETY-REF' }],
    canReceive: true, canReview: true, canApply: true };
  let receiptSubmitted = 0;
  const emptyInventoryForm = { farmId: '', productId: '', batchNumber: '', supplier: '', receivedDate: '', expiresDate: '',
    unit: 'g', receivedUnits: '', sourceReference: '', deltaUnits: '', taskId: '', approvedUseCode: '', units: '', reason: '', evidenceReference: '' };
  function ReceiptActionHarness() {
    const [values, setValues] = useState(emptyInventoryForm);
    return h(InventoryActionForm, { action: 'receive', form: values, lookups: inventoryLookups, tasks: [], pending: false, failure: '',
      onChange: (key: string, value: string) => setValues((current: typeof emptyInventoryForm) => ({ ...current, [key]: value })),
      onSubmit: () => { receiptSubmitted++; }, onCancel() {} });
  }
  const receiptForm = await mount(ReceiptActionHarness, {}, false, true);
  const receiveButton = receiptForm.host.querySelector('[data-testid="button-save-inventory-action"]') as HTMLButtonElement;
  assert.equal(receiveButton.disabled, true);
  await setValue(receiptForm.host, '[data-testid="select-receive-farm"]', inventoryLookups.farms[0]!.id);
  await setValue(receiptForm.host, '[data-testid="select-receive-product"]', inventoryLookups.products[0]!.id);
  await setValue(receiptForm.host, '[data-testid="input-inventory-batch-number"]', 'SUPPLIER-LOT-UI');
  await setValue(receiptForm.host, '[data-testid="input-inventory-supplier"]', 'Orchard Inputs');
  await setValue(receiptForm.host, '[data-testid="input-inventory-received-date"]', new Date().toISOString().slice(0, 10));
  await setValue(receiptForm.host, '[data-testid="input-inventory-expires-date"]', '2030-01-01');
  await setValue(receiptForm.host, '[data-testid="input-inventory-received-units"]', '1200');
  await setValue(receiptForm.host, '[data-testid="input-inventory-source-reference"]', 'INVOICE-UI-01');
  assert.equal(receiveButton.disabled, false);
  await click(receiveButton);
  assert.equal(receiptSubmitted, 1);
  await receiptForm.close();
  console.log('PASS inventory receipt form requires supplier, approved product, dates, units and a source reference');

  let applicationSubmitted = 0;
  function ApplyActionHarness() {
    const [values, setValues] = useState(emptyInventoryForm);
    return h(InventoryActionForm, { action: 'application', form: values, lookups: inventoryLookups,
      tasks: [{ id: 'task-1', title: 'Apply approved soil care', farmId: inventoryLookups.farms[0]!.id,
        treeId, data: { recommendationId: 'recommendation-1' } }], tasksLoading: false, tasksFailure: '',
      pending: false, failure: '', batch: { unit: 'g', approvedUseCodes: ['SOIL-CARE'] },
      onChange: (key: string, value: string) => setValues((current: typeof emptyInventoryForm) => ({ ...current, [key]: value })),
      onSubmit: () => { applicationSubmitted++; }, onCancel() {} });
  }
  const applicationForm = await mount(ApplyActionHarness, {}, false, true);
  const applyButton = applicationForm.host.querySelector('[data-testid="button-save-inventory-action"]') as HTMLButtonElement;
  assert.equal(applyButton.disabled, true, 'application requires an assigned task with a linked recommendation');
  await setValue(applicationForm.host, '[data-testid="select-inventory-task"]', 'task-1');
  await setValue(applicationForm.host, '[data-testid="select-inventory-use"]', 'SOIL-CARE');
  await setValue(applicationForm.host, '[data-testid="input-inventory-apply-units"]', '100');
  await setValue(applicationForm.host, '[data-testid="input-inventory-action-reason"]', 'Applied the approved quantity.');
  await setValue(applicationForm.host, '[data-testid="input-inventory-action-evidence"]', 'FIELD-REF-01');
  assert.equal(applyButton.disabled, false);
  await click(applyButton);
  assert.equal(applicationSubmitted, 1);
  await applicationForm.close();
  console.log('PASS inventory application form blocks missing task, use, quantity and evidence');

  const comparison = await mount(TreeDetailPage, {}, false, true);
  assert.equal(comparison.host.querySelectorAll('[data-testid^="card-scheme-"]').length, 2);
  assert.ok(comparison.host.textContent?.includes('Full mango'));
  assert.equal(comparison.host.textContent?.includes('Full coconut'), false);
  assert.equal(comparison.host.querySelector(`a[href="/checkout/${plans[2].trees[0].id}?offer=${plans[2].id}"]`), null);
  await comparison.close();
  console.log('PASS comparison shows multiple matching-species plans and excludes other tree species');

  trackedEvents.length = 0;
  Object.defineProperty(win, 'umami', { configurable: true, value: {
    track: (name: string, data?: Record<string, string | number | boolean>) => trackedEvents.push({ name, data }),
  } });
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
  const checkoutEvent = trackedEvents.find(event => event.name === 'adoption_checkout_started');
  assert.deepEqual(checkoutEvent?.data, {
    tree_species: 'mango', allocation_type: 'fixed-quantity', fulfilment: 'pickup', payment_mode: 'test',
  });
  await ui.close();
  console.log('PASS Next/Back, delivery validation, consent reset, exact totals, duplicate-click protection and payment handoff');

  const addressBookUi = await mount(GuidedCheckout, props, true, false, [
    { id: '11111111-1111-4111-8111-111111111111', label: 'Home', recipient: 'Flow Adopter', address: '12 Orchard Road, Madurai, PIN 625001', isDefault: true },
    { id: '22222222-2222-4222-8222-222222222222', label: 'Office', recipient: 'Office Desk', address: '48 Market Road, Dindigul, PIN 624001', isDefault: false },
  ]);
  await click(addressBookUi.host.querySelector('[data-testid="button-next"]'));
  await click(addressBookUi.host.querySelector('[data-testid="option-fulfilment-delivery"]'));
  const addressSelect = addressBookUi.host.querySelector('[data-testid="select-saved-address"]') as HTMLSelectElement;
  const deliveryAddress = addressBookUi.host.querySelector('[data-testid="input-delivery-address"]') as HTMLTextAreaElement;
  assert.equal(addressSelect.value, '11111111-1111-4111-8111-111111111111');
  assert.equal(deliveryAddress.value, 'Flow Adopter\n12 Orchard Road, Madurai, PIN 625001');
  await act(async () => {
    addressSelect.value = '22222222-2222-4222-8222-222222222222';
    addressSelect.dispatchEvent(new win.Event('change', { bubbles: true }));
  });
  assert.equal(deliveryAddress.value, 'Office Desk\n48 Market Road, Dindigul, PIN 624001');
  await addressBookUi.close();
  console.log('PASS default delivery address prefill and saved-address selection');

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

  sessionStorage.clear();
  const testOffer = { ...offer, id: offer.schemeId, agreementVersion: 'test-v1',
    terms: 'Razorpay Test Mode only. No adoption or tree reservation is created.' };
  const testCheckout = { ...checkout, tree: { ...tree, adoptionEligible: false }, offers: [], testOffers: [testOffer], blockers: ['Real adoption approval is not supplied'] };
  assert.equal(flow.canReserveAdoption(testCheckout, testOffer.id, 'pickup', 'Flow Adopter', '', true), false);
  assert.equal(flow.canStartTestPayment(testCheckout, testOffer.id, 'pickup', 'Flow Adopter', '', true), true);
  assert.equal(flow.canStartTestPayment({ ...testCheckout, payment: { ...checkout.payment, mode: 'live' } }, testOffer.id, 'pickup', 'Flow Adopter', '', true), false);
  const sandbox = await mount(GuidedCheckout, { ...props, data: testCheckout }, true);
  assert.ok(sandbox.host.querySelector('[data-testid="notice-test-checkout"]'));
  assert.equal(sandbox.host.querySelector('[data-testid="panel-checkout-closed"]'), null);
  await click(sandbox.host.querySelector('[data-testid="button-next"]'));
  await click(sandbox.host.querySelector('[data-testid="option-fulfilment-pickup"]'));
  await click(sandbox.host.querySelector('[data-testid="button-next"]'));
  await click(sandbox.host.querySelector('[data-testid="checkbox-accept-terms"]'));
  const testPay = sandbox.host.querySelector('[data-testid="button-reserve"]') as HTMLButtonElement;
  assert.ok(testPay.textContent?.includes('Test pay'));
  await act(async () => { testPay.click(); testPay.click(); await new Promise(resolve => setTimeout(resolve, 250)); });
  assert.equal(requests.filter(r => r.url.endsWith('/v1/payment-tests')).length, 1);
  assert.equal(requests.at(-1)!.body.offerVersion, 1);
  assert.ok(sandbox.memory.history.includes(`/payment-tests/${orderId}`));
  await sandbox.close();

  const windows: Record<string, any>[] = [];
  let failPayment: ((response: unknown) => void) | undefined;
  win.Razorpay = class {
    constructor(options: Record<string, unknown>) { windows.push(options); }
    open() {}
    on(event: string, cb: (response: unknown) => void) { if (event === 'payment.failed') failPayment = cb; }
  };
  const payment = await mount(AdoptionOrderPage, { testOnly: true }, true, 'test-order');
  await settle();
  assert.equal(windows.length, 1, 'The explicit final Pay intent opens Razorpay automatically exactly once.');
  assert.equal(windows[0].key, 'rzp_test_PublicFixture');
  assert.equal(windows[0].amount, 11800);
  await act(() => windows[0].modal.ondismiss());
  assert.ok(payment.host.textContent?.includes('Test payment window closed'));
  const retry = payment.host.querySelector('[data-testid="button-pay"]') as HTMLButtonElement;
  await act(async () => { retry.click(); retry.click(); await new Promise(resolve => setTimeout(resolve, 250)); });
  assert.equal(windows.length, 2);
  assert.equal(windows[1].order_id, windows[0].order_id, 'Retry uses the same provider order.');
  await act(() => failPayment!({ error: { description: 'Simulated decline' } }));
  assert.ok(payment.host.textContent?.includes('Payment was not completed: Simulated decline'));
  assert.equal(payment.host.querySelector('[data-testid="panel-receipt"]'), null);
  await act(() => windows[1].modal.ondismiss());
  await click(payment.host.querySelector('[data-testid="button-pay"]'));
  await act(async () => { windows[2].handler({ razorpay_payment_id: 'pay_PrivateVerification', razorpay_order_id: 'order_PrivateVerification', razorpay_signature: 'f'.repeat(64) }); await new Promise(resolve => setTimeout(resolve, 250)); });
  assert.ok(payment.host.querySelector('[data-testid="panel-receipt"]'));
  assert.ok(payment.host.textContent?.includes('Test payment successful'));
  assert.equal(payment.host.textContent?.includes('Adoption active'), false);
  assert.equal(requests.filter(r => r.url.endsWith('/verify')).length, 1);
  assert(trackedEvents.some(event => event.name === 'adoption_test_payment_verified' && event.data?.payment_mode === 'test'));
  await payment.close();
  const receipt = await mount(AdoptionOrderPage, { testOnly: true }, true, 'test-order');
  assert.ok(receipt.host.textContent?.includes('Test payment successful'));
  assert.ok(receipt.host.querySelector('[data-testid="panel-certificate"]'));
  assert.ok(receipt.host.querySelector('[data-testid="text-certificate-test"]'));
  assert.equal(windows.length, 3, 'Reopening the confirmation never opens another payment.');
  await receipt.close();
  console.log('PASS isolated Test pay, automatic Razorpay handoff, double-click protection, dismissal, same-order retry, decline, verified confirmation and no payment on reload');

  const originalAnchorClick = win.HTMLAnchorElement.prototype.click;
  win.HTMLAnchorElement.prototype.click = function () {
    if (this.download) downloaded.push({ name: this.download, href: this.href });
    else originalAnchorClick.call(this);
  };
  const certificate = await mount(CertificatePanel, { orderId, testOnly: true }, true);
  assert.ok(certificate.host.querySelector('[data-testid="text-certificate-id"]')?.textContent?.startsWith('PMT-TEST-'));
  const preview = certificate.host.querySelector('[data-testid="img-certificate-preview"]') as HTMLImageElement;
  assert.ok(preview.src.includes(`/payment-tests/${orderId}/certificate/preview.svg`));
  await act(() => { preview.dispatchEvent(new win.Event('error')); });
  assert.ok(certificate.host.querySelector('[data-testid="button-retry-preview"]'));
  await click(certificate.host.querySelector('[data-testid="button-retry-preview"]'));
  assert.ok((certificate.host.querySelector('[data-testid="img-certificate-preview"]') as HTMLImageElement).src.includes('r=1'));
  const downloadButton = certificate.host.querySelector('[data-testid="button-download-certificate"]') as HTMLButtonElement;
  const beforeDownloads = requests.filter(r => r.url.endsWith('/certificate.pdf')).length;
  await act(async () => { downloadButton.click(); downloadButton.click(); await new Promise(resolve => setTimeout(resolve, 250)); });
  assert.equal(requests.filter(r => r.url.endsWith('/certificate.pdf')).length - beforeDownloads, 1);
  assert.equal(downloaded.length, 1); assert.equal(downloaded[0].name, `${metadata().id}.pdf`);
  assert.ok(downloaded[0].href.startsWith('blob:'));
  pdfFailure = true;
  await click(certificate.host.querySelector('[data-testid="button-download-certificate"]'));
  assert.ok(certificate.host.querySelector('[data-testid="status-download-error"]')?.textContent?.includes('payment is unaffected'));
  assert.equal(downloaded.length, 1);
  await certificate.close();
  pdfFailure = false; certificateFailure = true;
  const recovery = await mount(CertificatePanel, { orderId, testOnly: true }, true);
  assert.ok(recovery.host.querySelector('[data-testid="status-certificate-error"]'));
  assert.ok(recovery.host.textContent?.includes('payment confirmation above still stands'));
  certificateFailure = false;
  await click(recovery.host.querySelector('[data-testid="button-retry-certificate"]'));
  assert.ok(recovery.host.querySelector('[data-testid="button-download-certificate"]'));
  await recovery.close();
  const legacy = await mount(CertificatePanel, { orderId, testOnly: false }, true);
  assert.ok(legacy.host.querySelector('[data-testid="text-certificate-test"]'), 'Saved test status wins even when the source is the legacy adoption table.');
  assert.ok((legacy.host.querySelector('[data-testid="img-certificate-preview"]') as HTMLImageElement).src.includes(`/adoption-orders/${orderId}/certificate/preview.svg`));
  await legacy.close();
  certificateTestMode = false;
  const real = await mount(CertificatePanel, { orderId, testOnly: false }, true);
  assert.equal(real.host.querySelector('[data-testid="text-certificate-test"]'), null);
  assert.equal(real.host.querySelector('[data-testid="button-download-certificate"]')?.textContent?.trim(), 'Download PDF');
  await real.close();
  win.HTMLAnchorElement.prototype.click = originalAnchorClick;
  console.log('PASS certificate appears on verified success, private preview/PDF download, duplicate-click protection, preview/download/metadata recovery and correct live-versus-test labels');
} finally {
  await Promise.race([vite.close(), new Promise(resolve => setTimeout(resolve, 1500))]);
  win.close();
}
// React Query's successful mutation cache may retain a five-minute GC timer.
// Every assertion and cleanup above has completed; do not hold a CLI run open.
process.exit(0);
