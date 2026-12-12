import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, certificateChecks } from "@workspace/db";
import QRCode from "qrcode";
import { PlatformError } from "../errors";

function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new PlatformError(503, "Secure certificate signing is not configured.");
  return value;
}
export function qrOrigin(testOnly: boolean): string {
  const raw = process.env.PUBLIC_APP_URL || process.env.AUTH0_BASE_URL ||
    (process.env.NODE_ENV !== "production" && process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : undefined);
  try {
    if (!raw) throw new Error();
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/" ||
      url.hostname === "localhost" || url.hostname.endsWith(".auth0.com") ||
      (!testOnly && process.env.NODE_ENV === "production" && url.hostname.endsWith(".replit.dev"))) throw new Error();
    return url.origin;
  } catch { throw new PlatformError(503, "A permanent public website URL must be configured before printing real gift certificates."); }
}
export function printingReady(testOnly: boolean) {
  try { qrOrigin(testOnly); secret(); return true; } catch { return false; }
}
export type VerificationKind = "a" | "t" | "g";
export async function verificationCode(kind: VerificationKind, id: string) {
  const where = and(eq(certificateChecks.sourceType, kind), eq(certificateChecks.sourceId, id));
  let [record] = await db.select().from(certificateChecks).where(where);
  if (!record) {
    const token = makeGiftCode();
    await db.insert(certificateChecks).values({ sourceType: kind, sourceId: id, tokenHash: hashGiftCode(`v1.${token.code}`), encryptedToken: token.encryptedToken }).onConflictDoNothing();
    [record] = await db.select().from(certificateChecks).where(where);
  }
  return `v1.${decryptGiftCode(record!.encryptedToken)}`;
}
export async function decodeVerificationCode(code: string): Promise<{ kind: VerificationKind; id: string } | null> {
  if (!/^v1\.[A-Za-z0-9_-]{43}$/.test(code)) return null;
  const [record] = await db.select().from(certificateChecks).where(eq(certificateChecks.tokenHash, hashGiftCode(code)));
  return record ? { kind: record.sourceType as VerificationKind, id: record.sourceId } : null;
}
export async function verificationUrl(kind: VerificationKind, id: string, testOnly: boolean) {
  return `${qrOrigin(testOnly)}/verify#code=${await verificationCode(kind, id)}`;
}
export const hashGiftCode = (code: string) => createHash("sha256").update(code).digest("hex");
function tokenKey() { return createHash("sha256").update(`pmt-gift-token-encryption-v1:${secret()}`).digest(); }
export function makeGiftCode() {
  const code = randomBytes(32).toString("base64url"), iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(code, "utf8"), cipher.final()]);
  return { code, tokenHash: hashGiftCode(code), encryptedToken: Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url") };
}
export function decryptGiftCode(encrypted: string) {
  try {
    const bytes = Buffer.from(encrypted, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", tokenKey(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
  } catch { throw new PlatformError(503, "Gift printing is temporarily unavailable. Your saved payment and claims are unchanged."); }
}
export function giftUrl(encrypted: string, testOnly: boolean) {
  return `${qrOrigin(testOnly)}/redeem#code=${decryptGiftCode(encrypted)}`;
}
// A four-module quiet zone is part of the SVG; never overlay a logo.
export function qrMarkup(url: string) {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" }), n = qr.modules.size, side = n + 8;
  let path = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (qr.modules.get(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"><rect width="${side}" height="${side}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}
export function treeIdentityLabelMarkup(url: string, treeCode: string) {
  const qr = QRCode.create(url, { errorCorrectionLevel: "M" }), n = qr.modules.size, side = n + 8;
  let path = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (qr.modules.get(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  }
  const width = side + 8, height = side + 18;
  const safeCode = treeCode.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
  const safeUrl = url.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="520" viewBox="0 0 ${width} ${height}" shape-rendering="crispEdges"><title>Scan to view this tree: ${safeUrl}</title><rect width="${width}" height="${height}" rx="2" fill="#fff"/><path d="${path}" transform="translate(4 4)" fill="#000"/><text x="${width / 2}" y="${side + 10}" text-anchor="middle" font-family="Arial,sans-serif" font-size="3.2" font-weight="700" fill="#123e2f">PICK MY TREE</text><text x="${width / 2}" y="${side + 15}" text-anchor="middle" textLength="${width - 8}" lengthAdjust="spacingAndGlyphs" font-family="Arial,sans-serif" font-size="2.8" fill="#123e2f">${safeCode}</text></svg>`;
}
