import type { CertificateData } from "./certificate-data";

const W = 1400, H = 990;
const INK = "#123d2e", GOLD = "#a87a2c", PAPER = "#f7f0df", SOIL = "#7a4a33", MUTED = "#5d6b5f", ALERT = "#a3321f";
const SERIF = "'Cormorant Garamond', serif";
const TAMIL = "'Noto Sans Tamil', 'Cormorant Garamond', sans-serif";

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
const isTamil = (s: string) => /[\u0B80-\u0BFF]/.test(s);
const fam = (s: string) => (isTamil(s) ? TAMIL : SERIF);
const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** Rough advance width in em units for Cormorant / Noto Tamil. */
function emWidth(s: string, caps = false): number {
  let w = 0;
  for (const ch of s) {
    if (/[\u0B80-\u0BFF]/.test(ch)) w += 0.62;
    else if (ch === " ") w += 0.25;
    else if (/[A-Z]/.test(ch)) w += caps ? 0.72 : 0.66;
    else if (/[mwMW]/.test(ch)) w += 0.75;
    else if (/[il.,:;'|!]/.test(ch)) w += 0.26;
    else if (/[0-9]/.test(ch)) w += 0.5;
    else w += 0.46;
  }
  return w;
}
function fit(s: string, max: number, maxW: number, min: number, tracking = 0): number {
  const n = [...s].length;
  const per = emWidth(s) + tracking * n;
  return Math.max(min, Math.min(max, Math.floor(maxW / Math.max(per, 0.01))));
}
function date(iso: string | Date | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" }).format(d);
}

function text(x: number, y: number, s: string, size: number, opts: { anchor?: string; fill?: string; weight?: number; italic?: boolean; spacing?: number; family?: string } = {}) {
  return `<text x="${x}" y="${y}" font-family="${esc(opts.family ?? fam(s))}" font-size="${size}" fill="${opts.fill ?? INK}" text-anchor="${opts.anchor ?? "middle"}"${opts.weight ? ` font-weight="${opts.weight}"` : ""}${opts.italic ? ` font-style="italic"` : ""}${opts.spacing ? ` letter-spacing="${opts.spacing}"` : ""}>${esc(s)}</text>`;
}

/** A single botanical sprig of leaves, drawn around origin. */
function sprig(x: number, y: number, rot: number, scale: number, color = INK) {
  const leaf = (lx: number, ly: number, a: number, s: number) =>
    `<path transform="translate(${lx} ${ly}) rotate(${a}) scale(${s})" d="M0 0 C 10 -14, 34 -16, 48 0 C 34 16, 10 14, 0 0 Z" fill="${color}" fill-opacity="0.82"/><path transform="translate(${lx} ${ly}) rotate(${a}) scale(${s})" d="M2 0 L44 0" stroke="${PAPER}" stroke-width="0.9" stroke-opacity="0.5"/>`;
  return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${scale})">
    <path d="M0 0 C 40 -6, 90 -4, 150 -24" fill="none" stroke="${color}" stroke-width="1.6"/>
    ${leaf(28, -2, -48, 0.7)}${leaf(34, -2, 40, 0.66)}${leaf(66, -5, -52, 0.82)}${leaf(74, -5, 34, 0.78)}${leaf(106, -11, -56, 0.9)}${leaf(114, -12, 28, 0.86)}${leaf(146, -23, -18, 0.95)}
    <circle cx="92" cy="6" r="6.5" fill="${GOLD}" fill-opacity="0.9"/><circle cx="102" cy="11" r="5" fill="${SOIL}" fill-opacity="0.75"/>
  </g>`;
}

function rings(cx: number, cy: number) {
  let out = "";
  for (let i = 0; i < 9; i++) {
    const r = 8 + i * 6.5 + (i % 3) * 1.2;
    out += `<ellipse cx="${cx}" cy="${cy}" rx="${r + (i % 2)}" ry="${r - (i % 2) * 0.8}" fill="none" stroke="${GOLD}" stroke-width="${i === 8 ? 1.8 : 0.9}" stroke-opacity="${0.35 + i * 0.06}"/>`;
  }
  return out;
}

export function renderCertificateSvg(data: CertificateData): string {
  const test = data.testOnly;
  const adopter = clean(data.adopterName) || "Adopter";
  const treeName = clean(data.treeName);
  const treeCode = clean(data.treeCode);
  const species = [clean(data.species), clean(data.variety)].filter(Boolean).join(" · ");
  const farm = clean(data.farmName);
  const scheme = clean(data.schemeName);
  const benefit = clean(data.harvestBenefit);
  const months = data.durationMonths;
  const issued = date(data.issuedAt);
  const starts = date(data.startsAt), ends = date(data.endsAt);

  const cx = W / 2;
  // Fit a block: largest size where all text wraps (never truncated) within maxLines.
  const block = (s: string, max: number, min: number, maxW: number, maxLines: number) => {
    for (let size = max; size >= min; size -= 1) {
      const lines = wrapAll(s, size, maxW);
      if (lines.length <= maxLines) return { size, lines };
    }
    return { size: min, lines: wrapAll(s, min, maxW) };
  };
  const idLine = [`Tree ${treeCode}`, species, farm].filter(Boolean).join("   ·   ");
  const plan = (k: number) => {
    const single = block(adopter, Math.round(76 * k), 26, 900, 1);
    const nameB = single.lines.length === 1 ? single : block(adopter, Math.round(50 * k), 20, 940, 3);
    const treeB = block(treeName, Math.round(46 * k), 20, 900, 2);
    const idB = block(idLine, Math.round(20 * k), 12, 1000, 2);
    const schemeB = block(scheme, Math.round(26 * k), 15, 880, 2);
    const benefitB = block(benefit, Math.round(21 * k), 12, 880, 4);
    const h = nameB.size * 1.18 + (nameB.lines.length - 1) * nameB.size * 1.12 + 6 + 54
      + treeB.size * 0.95 + (treeB.lines.length - 1) * treeB.size * 1.1 + 12
      + idB.size + (idB.lines.length - 1) * idB.size * 1.3 + 22
      + 36 + schemeB.lines.length * schemeB.size * 1.2 + benefitB.lines.length * benefitB.size * 1.35 + 44;
    return { nameB, treeB, idB, schemeB, benefitB, h };
  };
  const budget = (H - 236) - (test ? 312 : 262);
  let L = plan(1);
  for (let k = 0.95; L.h > budget && k >= 0.5; k -= 0.05) L = plan(k);
  const { nameB, treeB, idB, schemeB, benefitB } = L;

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(test ? `Test certificate preview ${data.id}. No adoption created.` : `Tree adoption certificate ${data.id} for ${adopter}, tree ${treeName} ${treeCode}`)}">`);
  parts.push(`<defs>
    <radialGradient id="paper" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#fbf6ea"/><stop offset="0.7" stop-color="${PAPER}"/><stop offset="1" stop-color="#eadfc4"/></radialGradient>
    <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="${INK}" stroke-width="0.6" stroke-opacity="0.18"/></pattern>
    <pattern id="testwm" width="640" height="170" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)"><text x="20" y="96" font-family="${esc(SERIF)}" font-size="30" font-weight="600" letter-spacing="6" fill="${ALERT}" fill-opacity="0.07">TEST · NOT AN ADOPTION</text></pattern>
  </defs>`);
  // paper + frame
  parts.push(`<rect width="${W}" height="${H}" fill="url(#paper)"/>`);
  parts.push(`<rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="${INK}" stroke-width="10"/>`);
  parts.push(`<rect x="44" y="44" width="${W - 88}" height="${H - 88}" fill="none" stroke="${GOLD}" stroke-width="1.4"/>`);
  parts.push(`<rect x="52" y="52" width="${W - 104}" height="${H - 104}" fill="none" stroke="${INK}" stroke-width="0.6" stroke-opacity="0.5"/>`);
  parts.push(`<rect x="36" y="36" width="${W - 72}" height="4" fill="url(#hatch)"/>`);
  // corners
  for (const [x, y, r] of [[60, 60, 0], [W - 60, 60, 90], [W - 60, H - 60, 180], [60, H - 60, 270]] as const) {
    parts.push(`<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0 40 L0 0 L40 0" fill="none" stroke="${GOLD}" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="${GOLD}"/><path d="M22 6 C 34 6, 40 14, 40 22" fill="none" stroke="${INK}" stroke-width="0.8" stroke-opacity="0.6"/></g>`);
  }
  if (test) parts.push(`<rect x="56" y="56" width="${W - 112}" height="${H - 112}" fill="url(#testwm)"/>`);
  // botanical ornaments
  parts.push(sprig(96, 250, -62, 1.05), sprig(W - 96, 250, -118, 1.05).replace("rotate(-118)", "rotate(-118) scale(1 -1)"));
  parts.push(sprig(110, H - 140, -18, 0.9, SOIL), `<g transform="translate(${W} 0) scale(-1 1)">${sprig(110, H - 140, -18, 0.9, SOIL)}</g>`);
  // header
  parts.push(text(cx, 118, "PICK MY TREE", 18, { spacing: 9, weight: 600, fill: GOLD, family: SERIF }));
  parts.push(`<line x1="${cx - 150}" y1="134" x2="${cx - 30}" y2="134" stroke="${GOLD}" stroke-width="0.9"/><path d="M${cx} 128 l7 6 l-7 6 l-7 -6 z" fill="${GOLD}"/><line x1="${cx + 30}" y1="134" x2="${cx + 150}" y2="134" stroke="${GOLD}" stroke-width="0.9"/>`);
  parts.push(text(cx, 196, test ? "Test Certificate Preview" : "Certificate of Tree Adoption", 58, { weight: 600, family: SERIF }));

  let y: number;
  if (test) {
    parts.push(`<rect x="${cx - 340}" y="216" width="680" height="50" rx="4" fill="${ALERT}" fill-opacity="0.08" stroke="${ALERT}" stroke-width="2"/>`);
    parts.push(text(cx, 250, "TEST CERTIFICATE  ·  NO ADOPTION CREATED", 24, { weight: 600, spacing: 3, fill: ALERT, family: SERIF }));
    parts.push(text(cx, 298, "Razorpay Test Mode payment confirmed for", 20, { italic: true, fill: MUTED, family: SERIF }));
    y = 312;
  } else {
    parts.push(text(cx, 248, "This keepsake records, with gratitude, that", 24, { italic: true, fill: MUTED, family: SERIF }));
    y = 262;
  }

  // adopter name block (wrapped, never truncated)
  const nLead = nameB.size * 1.12;
  nameB.lines.forEach((l, i) => parts.push(text(cx, y + nameB.size * 0.88 + i * nLead, l, nameB.size, { weight: 600, family: fam(adopter) })));
  y += nameB.size * 0.88 + (nameB.lines.length - 1) * nLead + nameB.size * 0.3 + 6;
  parts.push(`<line x1="${cx - 360}" y1="${y}" x2="${cx + 360}" y2="${y}" stroke="${GOLD}" stroke-width="1"/>`);
  y += 40;
  parts.push(text(cx, y, test ? "for the selected tree in this test payment" : "has adopted the orchard tree known as", 22, { italic: true, fill: MUTED, family: SERIF }));
  y += 14;

  treeB.lines.forEach((l, i) => parts.push(text(cx, y + treeB.size * 0.95 + i * treeB.size * 1.1, l, treeB.size, { weight: 600, fill: SOIL, family: fam(treeName) })));
  y += treeB.size * 0.95 + (treeB.lines.length - 1) * treeB.size * 1.1 + 12;
  idB.lines.forEach((l, i) => parts.push(text(cx, y + idB.size + i * idB.size * 1.3, l, idB.size, { spacing: 1.2, family: fam(idLine) })));
  y += idB.size + (idB.lines.length - 1) * idB.size * 1.3 + 22;

  // scheme panel
  const sLead = schemeB.size * 1.2, bLead = benefitB.size * 1.35;
  const panelH = 22 + schemeB.lines.length * sLead + 6 + benefitB.lines.length * bLead + 8;
  parts.push(`<rect x="${cx - 470}" y="${y}" width="940" height="${panelH}" fill="#fffaf0" fill-opacity="0.65" stroke="${INK}" stroke-width="0.8" stroke-opacity="0.45"/>`);
  let py = y + 14;
  schemeB.lines.forEach((l) => { py += sLead; parts.push(text(cx, py - schemeB.size * 0.2, l, schemeB.size, { weight: 600, family: fam(scheme) })); });
  py += 6;
  benefitB.lines.forEach((l) => { py += bLead; parts.push(text(cx, py - benefitB.size * 0.3, l, benefitB.size, { fill: "#2b4a3c", family: fam(benefit) })); });
  y += panelH;

  // dates row
  const dY = y + 44;
  const cols: [string, string][] = test
    ? [["Issued", issued], ["Plan term", `${months} months`], ["Status", "Test only"]]
    : [["Issued", issued], ["Begins", starts || issued], ["Plan term", `${months} months`], ...(ends ? [["Concludes", ends] as [string, string]] : [])];
  const span = 880 / cols.length;
  cols.forEach(([k, v], i) => {
    const x = cx - 440 + span * (i + 0.5);
    parts.push(text(x, dY, k.toUpperCase(), 13, { spacing: 4, fill: GOLD, weight: 600, family: SERIF }));
    parts.push(text(x, dY + 28, v, Math.min(24, fit(v, 24, span - 20, 14)), { fill: test && k === "Status" ? ALERT : INK, weight: 600, family: SERIF }));
    if (i > 0) parts.push(`<line x1="${cx - 440 + span * i}" y1="${dY - 18}" x2="${cx - 440 + span * i}" y2="${dY + 36}" stroke="${GOLD}" stroke-width="0.7"/>`);
  });

  // footer: emblem, complete IDs (shrunk to fit, wrapped if needed), disclaimer below
  const fY = H - 150;
  parts.push(`<g>${rings(170, fY + 22)}<circle cx="170" cy="${fY + 22}" r="5" fill="${SOIL}"/></g>`);
  const idSize = Math.max(11, fit(data.id, 16, 400, 11, 0.04));
  const idLines = wrapAll(data.id, idSize, 400, true);
  parts.push(text(256, fY, "CERTIFICATE ID", 12, { anchor: "start", spacing: 4, fill: GOLD, weight: 600, family: SERIF }));
  idLines.forEach((l, i) => parts.push(text(256, fY + 22 + i * idSize * 1.2, l, idSize, { anchor: "start", spacing: 0.6, weight: 600, family: SERIF })));
  const ordSize = Math.max(11, fit(data.orderId, 14, 360, 11, 0.02));
  const ordLines = wrapAll(data.orderId, ordSize, 360, true);
  parts.push(text(W - 150, fY, "ORDER REFERENCE", 12, { anchor: "end", spacing: 4, fill: GOLD, weight: 600, family: SERIF }));
  ordLines.forEach((l, i) => parts.push(text(W - 150, fY + 22 + i * ordSize * 1.2, l, ordSize, { anchor: "end", family: SERIF, fill: MUTED })));
  const note = test
    ? "Illustrative output from a Razorpay Test Mode checkout. No real money was collected, no tree was allocated and no entitlement exists."
    : "A keepsake of your adoption. Harvest entitlements, fulfilment and terms are those of the scheme named above. This certificate does not convey ownership of land or the tree.";
  wrapAll(note, 14, 820).forEach((l, i) => parts.push(text(cx + 20, H - 92 + i * 18, l, 14, { italic: true, fill: test ? ALERT : MUTED, family: SERIF })));
  parts.push(`</svg>`);
  return parts.join("\n");
}

/** Wrap without ever dropping characters; over-long tokens are split by character. */
function wrapAll(s: string, size: number, maxW: number, hardBreak = false): string[] {
  const fits = (t: string) => emWidth(t) * size <= maxW;
  const tokens: string[] = [];
  for (const w of s.split(" ").filter(Boolean)) {
    if (fits(w) && !(hardBreak && !fits(w))) { tokens.push(w); continue; }
    let cur = "";
    for (const ch of w) { if (cur && !fits(cur + ch)) { tokens.push(cur); cur = ch; } else cur += ch; }
    if (cur) tokens.push(cur);
  }
  const lines: string[] = [];
  let cur = "";
  for (const t of tokens) {
    const next = cur ? `${cur} ${t}` : t;
    if (!cur || fits(next)) cur = next; else { lines.push(cur); cur = t; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}
