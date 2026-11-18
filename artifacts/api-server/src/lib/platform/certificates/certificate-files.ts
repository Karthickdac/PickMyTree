import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";
import { PDFDocument } from "pdf-lib";
import type { CertificateData } from "./certificate-data";
import { renderCertificateSvg } from "./certificate-artwork";
import { qrMarkup } from "./qr-codes";

// Support both the source module and the API's bundled dist/index.mjs.
const bundledFonts = new URL("../assets/fonts/", import.meta.url);
const fontDirectory = existsSync(new URL("CormorantGaramond.ttf", bundledFonts))
  ? bundledFonts : new URL("../../../../assets/fonts/", import.meta.url);
const font = {
  loadSystemFonts: false,
  fontFiles: ["CormorantGaramond.ttf", "CormorantGaramond-SemiBold.ttf", "NotoSansTamil.ttf"]
    .map(name => fileURLToPath(new URL(name, fontDirectory))),
  defaultFontFamily: "Noto Sans Tamil",
};

export function certificatePreview(data: CertificateData): string {
  // Outline the typography, preserving identical artwork on devices that do not
  // have our fonts installed. There are no remote dependencies in the preview.
  return new Resvg(renderCertificateSvg(data, data.verificationUrl ? qrMarkup(data.verificationUrl) : undefined), { font }).toString();
}

export async function certificatePdf(data: CertificateData): Promise<Uint8Array> {
  return certificatePdfPages([data]);
}
export async function certificatePdfPages(certificates: CertificateData[]): Promise<Uint8Array> {
  if (!certificates.length || certificates.length > 25) throw new Error("Certificate print batches must contain between 1 and 25 pages.");
  const data = certificates[0]!;
  // A4 landscape at 300 dpi. The same artwork powers the preview and PDF.
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${data.testOnly ? "Test " : ""}Tree Adoption Certificate · ${data.id}`);
  pdf.setAuthor("Pick My Tree");
  pdf.setCreator("Pick My Tree");
  pdf.setSubject(data.testOnly ? "TEST CERTIFICATE. No adoption, tree reservation or real payment was created." : `Tree adoption certificate for ${data.treeCode} under ${data.schemeName}.`);
  pdf.setCreationDate(new Date(data.issuedAt));
  pdf.setModificationDate(new Date(data.issuedAt));
  for (const certificate of certificates) {
    const artwork = new Resvg(renderCertificateSvg(certificate, certificate.verificationUrl ? qrMarkup(certificate.verificationUrl) : undefined), { font, fitTo: { mode: "width", value: 3508 } });
    const image = await pdf.embedPng(artwork.render().asPng());
    const page = pdf.addPage([841.8898, 595.2756]);
    page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
  }
  return pdf.save();
}
