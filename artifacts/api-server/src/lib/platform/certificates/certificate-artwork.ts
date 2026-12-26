import type { CertificateData } from "./certificate-data";
import { LOGO_PNG_DATA_URI, LOGO_ASPECT } from "./logo";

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

/** A ripe mango with leaf, drawn around origin — PickMyTree orchard motif. */
function mango(x: number, y: number, scale: number, flip = 1) {
  return `<g transform="translate(${x} ${y}) scale(${flip * scale} ${scale})">
    <path d="M0 -34 C 6 -46, 20 -52, 34 -50 C 28 -38, 14 -32, 2 -30 Z" fill="#3e7d3a"/>
    <path d="M2 -30 C 0 -22, -2 -16, -4 -10" fill="none" stroke="#7a4a33" stroke-width="3" stroke-linecap="round"/>
    <path d="M-4 -12 C 22 -18, 38 4, 32 30 C 27 52, 8 66, -10 62 C -30 57, -40 34, -34 12 C -29 -4, -18 -10, -4 -12 Z" fill="url(#mango)"/>
    <ellipse cx="-14" cy="8" rx="9" ry="16" fill="#fff3d6" fill-opacity="0.45" transform="rotate(-18 -14 8)"/>
  </g>`;
}

/** PickMyTree seal: gold double ring, tree mark, brand text. */
function seal(cx: number, cy: number) {
  return `<g>
    <circle cx="${cx}" cy="${cy}" r="46" fill="#fffaf0" fill-opacity="0.8" stroke="${GOLD}" stroke-width="2"/>
    <circle cx="${cx}" cy="${cy}" r="39" fill="none" stroke="${GOLD}" stroke-width="0.8"/>
    <path d="M${cx} ${cy + 18} C ${cx - 2} ${cy + 4}, ${cx - 8} ${cy - 2}, ${cx - 16} ${cy - 6} M${cx} ${cy + 18} C ${cx + 2} ${cy + 4}, ${cx + 8} ${cy - 2}, ${cx + 16} ${cy - 6} M${cx} ${cy + 18} L${cx} ${cy - 12}" fill="none" stroke="#2e6b34" stroke-width="3.4" stroke-linecap="round"/>
    ${[[-18, -12, -35], [-8, -20, -15], [4, -23, 5], [16, -16, 28], [20, -4, 48], [-21, -2, -55]].map(([dx, dy, r]) =>
      `<path transform="translate(${cx + dx} ${cy + dy}) rotate(${r})" d="M0 0 C 4 -6, 12 -7, 17 0 C 12 7, 4 6, 0 0 Z" fill="#4c9a45"/>`).join("")}
    <path d="M${cx - 24} ${cy + 24} Q ${cx} ${cy + 17} ${cx + 24} ${cy + 24}" fill="none" stroke="#2e6b34" stroke-width="2.4" stroke-linecap="round"/>
    ${text(cx, cy + 36, "PICK MY TREE", 8.5, { spacing: 1.6, weight: 600, fill: GOLD, family: SERIF })}
  </g>`;
}

type ArtData = CertificateData & {
  verificationUrl?: string | null;
  certificateKind?: "adoption" | "yield-gift" | "shared-tree-gift" | null;
  giftTitle?: string | null;
  giftMessage?: string | null;
  redeemUntil?: string | Date | null;
  giftRedeemable?: boolean | null;
};

/** Embeds trusted server-generated QR SVG markup into a box, keeping its intrinsic viewBox. */
function placeQr(markup: string, x: number, y: number, size: number): string {
  const body = markup.replace(/^\s*<\?xml[^>]*\?>\s*/i, "").replace(/<!DOCTYPE[^>]*>\s*/i, "");
  return body.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) =>
    `<svg${attrs.replace(/\s(?:x|y|width|height|preserveAspectRatio|shape-rendering)="[^"]*"/gi, "")} x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" shape-rendering="crispEdges">`);
}

export function renderCertificateSvg(input: CertificateData, qrMarkup?: string): string {
  const data = input as ArtData;
  const test = data.testOnly;
  const kind = data.certificateKind ?? "adoption";
  const gift = kind !== "adoption";
  const shared = kind === "shared-tree-gift";
  const holder = clean(data.adopterName) || (gift ? "Our Guest" : "Adopter");
  const treeName = clean(data.treeName);
  const treeCode = clean(data.treeCode);
  const species = [clean(data.species), clean(data.variety)].filter(Boolean).join(" · ");
  const farm = clean(data.farmName);
  const scheme = clean(data.schemeName);
  const benefit = clean(data.harvestBenefit);
  const months = data.durationMonths;
  const issued = date(data.issuedAt);
  const starts = date(data.startsAt), ends = date(data.endsAt);
  const redeemBy = date(data.redeemUntil ?? null);
  const giftTitle = clean(data.giftTitle) || (shared ? "A shared harvest" : "A harvest to share");
  const giftMessage = clean(data.giftMessage);
  const qr = qrMarkup && qrMarkup.includes("<svg") ? qrMarkup : "";
  const qrLabel = gift && data.giftRedeemable ? "Scan to redeem" : "Scan to verify";

  const cx = W / 2;
  const block = (s: string, max: number, min: number, maxW: number, maxLines: number) => {
    for (let size = max; size >= min; size -= 1) {
      const lines = wrapAll(s, size, maxW);
      if (lines.length <= maxLines) return { size, lines };
    }
    return { size: min, lines: wrapAll(s, min, maxW) };
  };
  // Middle block: tree identity for adoptions; gift title + message (+ shared group code) for gifts.
  const headline = gift ? giftTitle : treeName;
  const subLine = gift
    ? [giftMessage ? `“${giftMessage}”` : "", shared && treeCode ? `Shared group tree ${treeCode}` : ""].filter(Boolean).join("   ·   ")
    : [`Tree ${treeCode}`, species, farm].filter(Boolean).join("   ·   ");
  const plan = (k: number) => {
    const single = block(holder, Math.round(76 * k), 26, 900, 1);
    const nameB = single.lines.length === 1 ? single : block(holder, Math.round(50 * k), 20, 940, 3);
    const treeB = block(headline, Math.round(46 * k), 20, 900, 2);
    const idB = block(subLine, Math.round((gift ? 22 : 20) * k), 12, 1000, gift ? 4 : 2);
    const schemeB = block(scheme, Math.round(26 * k), 15, 880, 2);
    const benefitB = block(benefit, Math.round(21 * k), 12, 880, 4);
    const h = nameB.size * 1.18 + (nameB.lines.length - 1) * nameB.size * 1.12 + 6 + 54
      + treeB.size * 0.95 + (treeB.lines.length - 1) * treeB.size * 1.1 + 12
      + (subLine ? idB.size + (idB.lines.length - 1) * idB.size * 1.3 : 0) + 22
      + 36 + schemeB.lines.length * schemeB.size * 1.2 + benefitB.lines.length * benefitB.size * 1.35 + 44;
    return { nameB, treeB, idB, schemeB, benefitB, h };
  };
  const budget = (H - 272) - (test ? 322 : 272);
  let L = plan(1);
  for (let k = 0.95; L.h > budget && k >= 0.5; k -= 0.05) L = plan(k);
  const { nameB, treeB, idB, schemeB, benefitB } = L;

  const title = test
    ? (gift ? "Test Gift Certificate Preview" : "Test Certificate Preview")
    : gift ? (shared ? "Shared Harvest Gift Certificate" : "Harvest Gift Certificate") : "Certificate of Tree Adoption";
  const aria = test
    ? `Test certificate preview ${data.id}. ${gift ? "No gift entitlement created." : "No adoption created."}`
    : gift ? `${title} ${data.id} for ${holder}: ${benefit}` : `Tree adoption certificate ${data.id} for ${holder}, tree ${treeName} ${treeCode}`;
  const wmText = gift ? "TEST · NOT A GIFT ENTITLEMENT" : "TEST · NOT AN ADOPTION";

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(aria)}">`);
  parts.push(`<defs>
    <radialGradient id="paper" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#fbf6ea"/><stop offset="0.7" stop-color="${PAPER}"/><stop offset="1" stop-color="#eadfc4"/></radialGradient>
    <radialGradient id="mango" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#ffd97a"/><stop offset="0.55" stop-color="#f2a93b"/><stop offset="1" stop-color="#d97b26"/></radialGradient>
    <pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="7" stroke="${INK}" stroke-width="0.6" stroke-opacity="0.18"/></pattern>
    <pattern id="testwm" width="680" height="170" patternUnits="userSpaceOnUse" patternTransform="rotate(-18)"><text x="20" y="96" font-family="${esc(SERIF)}" font-size="30" font-weight="600" letter-spacing="6" fill="${ALERT}" fill-opacity="0.08">${wmText}</text></pattern>
  </defs>`);
  parts.push(`<rect width="${W}" height="${H}" fill="url(#paper)"/>`);
  parts.push(`<rect x="28" y="28" width="${W - 56}" height="${H - 56}" fill="none" stroke="${INK}" stroke-width="10"/>`);
  parts.push(`<rect x="44" y="44" width="${W - 88}" height="${H - 88}" fill="none" stroke="${GOLD}" stroke-width="1.4"/>`);
  parts.push(`<rect x="52" y="52" width="${W - 104}" height="${H - 104}" fill="none" stroke="${INK}" stroke-width="0.6" stroke-opacity="0.5"/>`);
  parts.push(`<rect x="36" y="36" width="${W - 72}" height="4" fill="url(#hatch)"/>`);
  for (const [x, y, r] of [[60, 60, 0], [W - 60, 60, 90], [W - 60, H - 60, 180], [60, H - 60, 270]] as const) {
    parts.push(`<g transform="translate(${x} ${y}) rotate(${r})"><path d="M0 40 L0 0 L40 0" fill="none" stroke="${GOLD}" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="${GOLD}"/><path d="M22 6 C 34 6, 40 14, 40 22" fill="none" stroke="${INK}" stroke-width="0.8" stroke-opacity="0.6"/></g>`);
  }
  if (test) parts.push(`<rect x="56" y="56" width="${W - 112}" height="${H - 112}" fill="url(#testwm)"/>`);
  parts.push(sprig(96, 250, -62, 1.05), sprig(W - 96, 250, -118, 1.05).replace("rotate(-118)", "rotate(-118) scale(1 -1)"));
  if (!qr) parts.push(`<g transform="translate(${W} 0) scale(-1 1)">${sprig(110, H - 140, -18, 0.9, SOIL)}</g>`);
  const logoW = 248, logoH = logoW / LOGO_ASPECT;
  parts.push(`<image href="${LOGO_PNG_DATA_URI}" x="${cx - logoW / 2}" y="46" width="${logoW}" height="${logoH}"/>`);
  parts.push(mango(150, 150, 0.85), mango(W - 150, 150, 0.85, -1));
  parts.push(text(cx, 196, title, Math.min(54, fit(title, 54, 1000, 34)), { weight: 600, family: SERIF }));
  parts.push(text(cx, 224, "உங்கள் பெயரில் ஒரு மரம் · உங்கள் குடும்பத்தின் அறுவடை", 19, { fill: "#2e6b34", weight: 600, family: TAMIL }));

  let y: number;
  if (test) {
    const banner = gift ? "TEST CERTIFICATE  ·  NO GIFT ENTITLEMENT" : "TEST CERTIFICATE  ·  NO ADOPTION CREATED";
    parts.push(`<rect x="${cx - 360}" y="238" width="720" height="46" rx="4" fill="${ALERT}" fill-opacity="0.08" stroke="${ALERT}" stroke-width="2"/>`);
    parts.push(text(cx, 269, banner, 23, { weight: 600, spacing: 3, fill: ALERT, family: SERIF }));
    parts.push(text(cx, 308, gift ? "Illustrative harvest gift prepared for" : "Razorpay Test Mode payment confirmed for", 20, { italic: true, fill: MUTED, family: SERIF }));
    y = 322;
  } else {
    parts.push(text(cx, 258, gift ? "With warm wishes, this harvest gift is presented to" : "This keepsake records, with gratitude, that", 24, { italic: true, fill: MUTED, family: SERIF }));
    y = 272;
  }

  const nLead = nameB.size * 1.12;
  nameB.lines.forEach((l, i) => parts.push(text(cx, y + nameB.size * 0.88 + i * nLead, l, nameB.size, { weight: 600, family: fam(holder) })));
  y += nameB.size * 0.88 + (nameB.lines.length - 1) * nLead + nameB.size * 0.3 + 6;
  parts.push(`<line x1="${cx - 360}" y1="${y}" x2="${cx + 360}" y2="${y}" stroke="${GOLD}" stroke-width="1"/>`);
  y += 40;
  const lead = gift
    ? (shared ? "as a member of a shared-tree harvest group, on the occasion of" : "as an entitlement to orchard harvest yield, on the occasion of")
    : test ? "for the selected tree in this test payment" : "has adopted the orchard tree known as";
  parts.push(text(cx, y, lead, 22, { italic: true, fill: MUTED, family: SERIF }));
  y += 14;

  treeB.lines.forEach((l, i) => parts.push(text(cx, y + treeB.size * 0.95 + i * treeB.size * 1.1, l, treeB.size, { weight: 600, fill: SOIL, family: fam(headline) })));
  y += treeB.size * 0.95 + (treeB.lines.length - 1) * treeB.size * 1.1 + 12;
  if (subLine) {
    idB.lines.forEach((l, i) => parts.push(text(cx, y + idB.size + i * idB.size * 1.3, l, idB.size, { spacing: gift ? 0 : 1.2, italic: gift, fill: gift ? "#2b4a3c" : INK, family: fam(subLine) })));
    y += idB.size + (idB.lines.length - 1) * idB.size * 1.3;
  }
  y += 22;

  const sLead = schemeB.size * 1.2, bLead = benefitB.size * 1.35;
  const panelH = 22 + schemeB.lines.length * sLead + 6 + benefitB.lines.length * bLead + 8;
  parts.push(`<rect x="${cx - 470}" y="${y}" width="940" height="${panelH}" fill="#fffaf0" fill-opacity="0.65" stroke="${INK}" stroke-width="0.8" stroke-opacity="0.45"/>`);
  let py = y + 14;
  schemeB.lines.forEach((l) => { py += sLead; parts.push(text(cx, py - schemeB.size * 0.2, l, schemeB.size, { weight: 600, family: fam(scheme) })); });
  py += 6;
  benefitB.lines.forEach((l) => { py += bLead; parts.push(text(cx, py - benefitB.size * 0.3, l, benefitB.size, { fill: "#2b4a3c", family: fam(benefit) })); });
  y += panelH;

  const dY = y + 44;
  const cols: [string, string][] = test
    ? [["Issued", issued], ["Plan term", `${months} months`], ...(gift && redeemBy ? [["Redeem by", redeemBy] as [string, string]] : []), ["Status", "Test only"]]
    : gift
      ? [["Term begins", starts || issued], ["Term ends", ends || `${months} months`], ["Redeem by", redeemBy || "See terms"], ["Plan term", `${months} months`]]
      : [["Issued", issued], ["Begins", starts || issued], ["Plan term", `${months} months`], ...(ends ? [["Concludes", ends] as [string, string]] : [])];
  const span = 880 / cols.length;
  cols.forEach(([k, v], i) => {
    const x = cx - 440 + span * (i + 0.5);
    parts.push(text(x, dY, k.toUpperCase(), 13, { spacing: 4, fill: GOLD, weight: 600, family: SERIF }));
    parts.push(text(x, dY + 28, v, Math.min(24, fit(v, 24, span - 20, 12)), { fill: test && k === "Status" ? ALERT : INK, weight: 600, family: SERIF }));
    if (i > 0) parts.push(`<line x1="${cx - 440 + span * i}" y1="${dY - 18}" x2="${cx - 440 + span * i}" y2="${dY + 36}" stroke="${GOLD}" stroke-width="0.7"/>`);
  });

  parts.push(text(cx, dY + 66, gift ? "A gift that keeps growing — share the harvest, share the joy." : "Share the harvest, share the joy — your tree, your family story, season after season.", 19, { italic: true, fill: SOIL, family: SERIF }));

  // footer: emblem, seal, complete IDs, QR with quiet zone, disclaimer
  const fY = H - 150;
  parts.push(seal(168, fY + 20));
  const idSize = Math.max(11, fit(data.id, 15, 330, 11, 0.04));
  const idLines = wrapAll(data.id, idSize, 330, true);
  parts.push(text(256, fY, gift ? "CERTIFICATE NUMBER" : "CERTIFICATE ID", 12, { anchor: "start", spacing: 4, fill: GOLD, weight: 600, family: SERIF }));
  idLines.forEach((l, i) => parts.push(text(256, fY + 22 + i * idSize * 1.2, l, idSize, { anchor: "start", spacing: 0.6, weight: 600, family: SERIF })));
  const refRight = qr ? W - 430 : W - 150;
  const refW = qr ? 300 : 360;
  const ordSize = Math.max(10, fit(data.orderId, 14, refW, 10, 0.02));
  const ordLines = wrapAll(data.orderId, ordSize, refW, true);
  parts.push(text(refRight, fY, "ORDER REFERENCE", 12, { anchor: "end", spacing: 4, fill: GOLD, weight: 600, family: SERIF }));
  ordLines.forEach((l, i) => parts.push(text(refRight, fY + 22 + i * ordSize * 1.2, l, ordSize, { anchor: "end", family: SERIF, fill: MUTED })));
  if (qr) {
    // 132px code inside a 16px light quiet zone (>= 4 modules for typical versions).
    const size = 132, pad = 16, qx = W - 92 - size - pad, qy = H - 108 - size - pad;
    parts.push(`<rect x="${qx - pad}" y="${qy - pad}" width="${size + pad * 2}" height="${size + pad * 2}" fill="#ffffff" stroke="${GOLD}" stroke-width="1"/>`);
    parts.push(placeQr(qr, qx, qy, size));
    parts.push(text(qx + size / 2, qy + size + pad + 20, qrLabel.toUpperCase(), 12, { spacing: 3, weight: 600, fill: test ? ALERT : INK, family: SERIF }));
    if (gift && data.giftRedeemable && data.verificationUrl) {
      const code = new URL(data.verificationUrl).hash.slice(1).replace(/^code=/, "");
      (code.match(/.{1,16}/g) ?? [code]).forEach((line, i) =>
        parts.push(text(qx + size / 2, qy + size + pad + 30 + i * 8, line, 7, { spacing: 0.2, fill: INK, family: "monospace" })));
    }
  }
  const note = test
    ? (gift
      ? "Illustrative test output. No real money was collected and no harvest gift entitlement exists. Do not distribute as a real gift."
      : "Illustrative output from a Razorpay Test Mode checkout. No real money was collected, no tree was allocated and no entitlement exists.")
    : gift
      ? `A share of scheme harvest${shared ? " held jointly with other guests" : " drawn from the orchard yield pool"}. Not an individual tree adoption; conveys no ownership of land or any tree. Term runs from the host's payment.`
      : "A keepsake of your adoption. Harvest entitlements, fulfilment and terms are those of the scheme named above. This certificate does not convey ownership of land or the tree.";
  parts.push(text(256, fY + 62, "pickmytree.vercel.app", 14, { anchor: "start", fill: MUTED, family: SERIF }));
  const noteW = qr ? 640 : 760, noteX = qr ? cx + 90 : cx + 60;
  wrapAll(note, 14, noteW).forEach((l, i) => parts.push(text(noteX, H - 84 + i * 18, l, 14, { italic: true, fill: test ? ALERT : MUTED, family: SERIF })));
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
