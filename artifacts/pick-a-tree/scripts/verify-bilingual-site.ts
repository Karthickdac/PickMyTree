import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createServer } from 'vite';

const dom = new JSDOM('<!doctype html><html lang="en"><head><meta name="description" content="Welcome."></head><body></body></html>', {
  url: 'https://language-test.invalid/',
  pretendToBeVisual: true,
});
const win = dom.window;
for (const key of [
  'window', 'document', 'navigator', 'Element', 'Document', 'Node', 'NodeFilter',
  'HTMLElement', 'HTMLMetaElement', 'DocumentFragment', 'Text', 'MutationObserver', 'Event', 'MouseEvent',
] as const) {
  Object.defineProperty(globalThis, key, { value: key === 'window' ? win : win[key], configurable: true });
}
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { value: true, configurable: true });
Object.defineProperty(globalThis, 'localStorage', { value: win.localStorage, configurable: true });
Object.defineProperty(globalThis, 'requestAnimationFrame', { value: win.requestAnimationFrame.bind(win), configurable: true });
Object.defineProperty(globalThis, 'cancelAnimationFrame', { value: win.cancelAnimationFrame.bind(win), configurable: true });

win.localStorage.setItem('pick-my-tree-site-language', 'ta');

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const appRoot = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  configFile: false,
  root: appRoot,
  appType: 'custom',
  resolve: { alias: { '@': path.join(appRoot, 'src') }, dedupe: ['react', 'react-dom'] },
  esbuild: { jsx: 'automatic' },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false },
});
const { SiteLanguageProvider, PublicLanguageArea, LanguageToggle, hasTamilCopy } = await vite.ssrLoadModule('/src/components/site/language.tsx');
const publicFiles = [
  'components/site/site-shell.tsx', 'pages/home.tsx', 'pages/adopt.tsx',
  'components/adoption/tree-plans-page.tsx', 'pages/info.tsx', 'pages/gift.tsx',
  'pages/redeem.tsx', 'pages/checkout.tsx', 'pages/sign-in.tsx', 'pages/not-found.tsx',
  'lib/brand.ts',
];
const staticCopy = new Set<string>();
const normalizeSource = (value: string) => value.replace(/&amp;/g, '&').replace(/&rsquo;/g, '’').replace(/&apos;/g, "'").replace(/\s+/g, ' ').trim();
for (const file of publicFiles) {
  const sourcePath = path.join(appRoot, 'src', file);
  const source = ts.createSourceFile(file, fs.readFileSync(sourcePath, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const collect = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const text = normalizeSource(node.text);
      if (text.length > 1 && /[A-Za-z]/.test(text)) staticCopy.add(text);
    }
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const parentName = ts.isPropertyAssignment(node.parent) && ts.isIdentifier(node.parent.name)
        ? node.parent.name.text
        : ts.isJsxAttribute(node.parent) ? node.parent.name.getText() : '';
      const isTextAttribute = ['label', 'title', 'description', 'lede', 'eyebrow', 'text', 'message', 'placeholder', 'alt', 'error', 'empty', 'success', 'hint', 'heading', 'action', 'question', 'answer', 'value', 't', 'd', 'q', 'a', 'line', 'season', 'tamil'].includes(parentName);
      let ancestor: ts.Node | undefined = node.parent;
      let insideStyleAttribute = false;
      while (ancestor && !ts.isSourceFile(ancestor)) {
        if (ts.isJsxAttribute(ancestor) && ['className', 'style'].includes(ancestor.name.getText())) {
          insideStyleAttribute = true;
          break;
        }
        ancestor = ancestor.parent;
      }
      const styleToken = /^(?:[a-z]{1,3}:)?(?:flex|grid|items|justify|gap|p[xytrbl]?|m[xytrbl]?|w|h|text|font|bg|border|rounded|relative|absolute|inline|block|hidden|overflow|shadow|transition|duration|leading|tracking|opacity|top|bottom|left|right|z|max|min|truncate|shrink|grow|group|space|ring|rotate|aspect)(?:-|$)/;
      const styleLike = node.text.split(/\s+/).filter(Boolean).some((token) => styleToken.test(token));
      const isPhrase = !insideStyleAttribute && !styleLike && /\s/.test(node.text) && /[A-Za-z]/.test(node.text) && !/[/:@]/.test(node.text) && parentName !== 'offset';
      if (node.text.length > 1 && /[A-Za-z]/.test(node.text) && (isTextAttribute || isPhrase)) {
        const text = normalizeSource(node.text);
        if (!['start start', 'end start', 'noopener noreferrer'].includes(text)) staticCopy.add(text);
      }
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
}
const untranslated = [...staticCopy].filter((text) => !hasTamilCopy(text));
if (untranslated.length) {
  console.error(`Missing Tamil copy for ${untranslated.length} public phrases:\n${untranslated.join('\n')}`);
  process.exit(1);
}
console.log(`PASS all ${staticCopy.size} extracted public UI phrases have Tamil translations`);
const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
const h = React.createElement;

async function settle() {
  await React.act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

await React.act(async () => {
  root.render(h(SiteLanguageProvider, null,
    h(PublicLanguageArea, null,
      h('main', null,
        h('h1', null, 'Welcome.'),
        h('input', { placeholder: 'Your name', 'aria-label': 'Your name' }),
        h('input', { placeholder: 'undefined', 'aria-label': 'undefined' }),
        h('p', null, 'undefined'),
        h(LanguageToggle),
      ),
    ),
  ));
});
await settle();
assert.equal(document.documentElement.lang, 'ta');
assert.equal(host.querySelector('h1')?.textContent, 'வரவேற்கிறோம்.');
assert.equal(host.querySelector('input')?.getAttribute('placeholder'), 'உங்கள் பெயர்');
assert.equal(host.querySelectorAll('input')[1]?.getAttribute('placeholder'), '—');
assert.equal(host.querySelectorAll('input')[1]?.getAttribute('aria-label'), '—');
assert.equal(host.querySelector('main > p')?.textContent, '—', 'missing optional values must not leak the literal word undefined');
assert.equal(document.querySelector('meta[name="description"]')?.getAttribute('content'), 'வரவேற்கிறோம்.');
assert.equal(host.querySelector('[data-testid="button-language-ta"]')?.getAttribute('aria-pressed'), 'true');

const dynamic = document.createElement('p');
dynamic.textContent = 'How it works';
host.querySelector('main')?.append(dynamic);
await settle();
assert.equal(dynamic.textContent, 'செயல்முறை', 'newly rendered public route copy should use the selected language');

await React.act(async () => {
  (host.querySelector('[data-testid="button-language-en"]') as HTMLButtonElement).click();
});
await settle();
assert.equal(document.documentElement.lang, 'en');
assert.equal(host.querySelector('h1')?.textContent, 'Welcome.');
assert.equal(host.querySelector('input')?.getAttribute('placeholder'), 'Your name');
assert.equal(dynamic.textContent, 'How it works');
assert.equal(win.localStorage.getItem('pick-my-tree-site-language'), 'en');
assert.equal(host.querySelector('[data-testid="button-language-en"]')?.getAttribute('aria-pressed'), 'true');

await React.act(async () => { root.unmount(); });
host.remove();
dom.window.close();
await vite.close();
console.log('PASS persisted Tamil selection, translated public text/forms/meta, dynamic content, and English return'); 
