import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { PDFDocument } from "pdf-lib";
import type { AdoptionOrderRecord } from "@workspace/db";

const bundledFonts = new URL("../assets/fonts/", import.meta.url);
const fontDirectory = existsSync(new URL("CormorantGaramond.ttf", bundledFonts))
  ? bundledFonts : new URL("../../../../assets/fonts/", import.meta.url);
const fontOptions = {
  loadSystemFonts: false,
  fontFiles: ["CormorantGaramond.ttf", "CormorantGaramond-SemiBold.ttf", "NotoSansTamil.ttf"]
    .map(name => fileURLToPath(new URL(name, fontDirectory))),
  defaultFontFamily: "Noto Sans Tamil",
};

type PdfLine = { kind: "meta" | "heading" | "body"; text: string };
const xml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
const agreementText = (agreement: Record<string, unknown>, key: string) =>
  typeof agreement[key] === "string" ? String(agreement[key]).trim() : "";

function wrap(value: string, width = 84): string[] {
  return value.split(/\r?\n/).flatMap(paragraph => {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [""];
    const lines: string[] = [];
    let line = "";
    for (const word of words) {
      if (line && `${line} ${word}`.length > width) {
        lines.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
    return lines;
  });
}

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata",
  }).format(value) + " IST";
}

function formatMoney(paise: number): string {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
}

function lineMarkup(line: PdfLine, y: number): string {
  const text = xml(line.text);
  if (line.kind === "heading") {
    return `<text x="86" y="${y + 22}" font-family="Cormorant Garamond, Noto Sans Tamil" font-size="24" font-weight="600" fill="#173f32">${text}</text>`;
  }
  if (line.kind === "meta") {
    return `<text x="88" y="${y + 19}" font-family="Noto Sans Tamil" font-size="17" fill="#52645a">${text}</text>`;
  }
  return `<text x="88" y="${y + 19}" font-family="Noto Sans Tamil" font-size="17" fill="#263b32">${text}</text>`;
}

function pageSvg(lines: PdfLine[], page: number, pageCount: number, order: AdoptionOrderRecord): string {
  let y = 242;
  const body = lines.map(line => {
    if (line.kind === "heading") y += 12;
    const markup = lineMarkup(line, y);
    y += line.kind === "heading" ? 34 : line.kind === "meta" ? 27 : 26;
    return markup;
  }).join("");
  const testBanner = order.mode === "test"
    ? `<rect x="76" y="186" width="1088" height="38" rx="12" fill="#f9e8c9"/><text x="96" y="211" font-family="Noto Sans Tamil" font-size="16" font-weight="600" fill="#8a4a1a">TEST MODE COPY — No real adoption or live payment was created.</text>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1240" height="1754" viewBox="0 0 1240 1754">
    <rect width="1240" height="1754" fill="#faf8f1"/>
    <rect x="44" y="44" width="1152" height="1666" rx="20" fill="none" stroke="#c8d0c0" stroke-width="2"/>
    <text x="78" y="94" font-family="Cormorant Garamond, Noto Sans Tamil" font-size="29" font-weight="600" fill="#173f32">Pick My Tree</text>
    <text x="1162" y="91" text-anchor="end" font-family="Noto Sans Tamil" font-size="13" letter-spacing="2" fill="#64766a">ACCEPTED AGREEMENT</text>
    <text x="78" y="139" font-family="Cormorant Garamond, Noto Sans Tamil" font-size="34" fill="#173f32">Tree adoption agreement &amp; payment record</text>
    <text x="78" y="162" font-family="Noto Sans Tamil" font-size="14" fill="#64766a">Order ${xml(order.id)} · Page ${page} of ${pageCount}</text>
    <line x1="78" y1="180" x2="1162" y2="180" stroke="#c8d0c0" stroke-width="2"/>
    ${testBanner}${body}
    <line x1="78" y1="1665" x2="1162" y2="1665" stroke="#c8d0c0" stroke-width="1"/>
    <text x="78" y="1694" font-family="Noto Sans Tamil" font-size="13" fill="#64766a">Generated from the saved checkout record. This document is not a tax invoice.</text>
    <text x="1162" y="1694" text-anchor="end" font-family="Noto Sans Tamil" font-size="13" fill="#64766a">Pick My Tree</text>
  </svg>`;
}

export async function adoptionAgreementPdf(order: AdoptionOrderRecord): Promise<Uint8Array> {
  const agreement = order.agreement;
  const meta: string[] = [
    `Adopter: ${order.customerName}`,
    `Tree: ${String(order.treeSnapshot.name ?? "Tree")} · ${String(order.treeSnapshot.treeCode ?? "")}`,
    `Farm: ${String(order.treeSnapshot.farmName ?? "—")}`,
    `Scheme: ${agreementText(agreement, "name")} · version ${String(agreement.version ?? "—")}`,
    `Accepted: ${formatDate(order.consentedAt)}`,
    `Payment reference: ${order.paymentId ?? "Not recorded"}`,
    `${order.mode === "test" ? "Test status recorded" : "Activated"}: ${order.activatedAt ? formatDate(order.activatedAt) : "Not activated"}`,
    `Adoption fee: ${formatMoney(order.feePaise)}`,
    `Tax: ${formatMoney(order.taxPaise)}`,
    `Delivery: ${formatMoney(order.deliveryFeePaise)}`,
    `${order.mode === "test" ? "Test order amount" : "Total collected"}: ${formatMoney(order.totalPaise)}`,
  ];
  const lines: PdfLine[] = meta.flatMap(value => wrap(value, 82).map(text => ({ kind: "meta" as const, text })));
  const sections: Array<[string, string]> = [
    ["Harvest benefit", agreementText(agreement, "benefit")],
    ["Included", agreementText(agreement, "inclusions")],
    ["Not included", agreementText(agreement, "exclusions")],
    ["Risks", agreementText(agreement, "risks")],
    ["Harvest shortfall", agreementText(agreement, "shortfallPolicy")],
    ["Fulfilment", agreementText(agreement, "fulfilmentPolicy")],
    ["Delivery regions", agreementText(agreement, "deliveryRegions")],
    ["Cancellation", agreementText(agreement, "cancellationPolicy")],
    ["Disclosures", agreementText(agreement, "disclosures")],
    ["Terms accepted at checkout", agreementText(agreement, "terms")],
  ];
  for (const [title, text] of sections) {
    if (!text) continue;
    lines.push({ kind: "heading", text: title });
    lines.push(...wrap(text).map(value => ({ kind: "body" as const, text: value })));
  }
  if (lines.reduce((sum, line) => sum + line.text.length, 0) > 24_000) {
    throw new Error("The saved agreement is too long to render safely.");
  }

  const pageSize = 43;
  const pages: PdfLine[][] = [];
  for (let index = 0; index < lines.length; index += pageSize) pages.push(lines.slice(index, index + pageSize));
  if (pages.length > 12) throw new Error("The saved agreement exceeds the supported PDF length.");

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Pick My Tree agreement · ${order.id}`);
  pdf.setAuthor("Pick My Tree");
  pdf.setCreator("Pick My Tree");
  pdf.setSubject(order.mode === "test"
    ? "TEST MODE agreement copy. No real adoption or live payment was created."
    : "Accepted tree adoption terms and payment record.");
  pdf.setCreationDate(order.activatedAt ?? order.consentedAt);
  pdf.setModificationDate(order.activatedAt ?? order.consentedAt);
  for (let index = 0; index < pages.length; index += 1) {
    const renderer = new Resvg(pageSvg(pages[index]!, index + 1, pages.length, order), { font: fontOptions, fitTo: { mode: "width", value: 2480 } });
    const image = await pdf.embedPng(renderer.render().asPng());
    const page = pdf.addPage([595.2756, 841.8898]);
    page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  return pdf.save();
}
