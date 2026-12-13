import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { Resvg } from "@resvg/resvg-js";
import { db, pool, platformUsers, workflowRecords, adoptionOrders, razorpayTestOrders, giftCampaigns, giftOrders, giftCertificates } from "@workspace/db";
import checkout from "../src/routes/adoption-checkout";
import tests from "../src/routes/razorpay-test-orders";
import gifts from "../src/routes/tree-gifts";
import { PlatformError, type Actor } from "../src/lib/platform/access";
import { logger } from "../src/lib/logger";
import { operationsReport } from "../src/lib/platform/reports";
import { renderCertificateSvg } from "../src/lib/platform/certificates/certificate-artwork";
import { certificatePreview } from "../src/lib/platform/certificates/certificate-files";
import { giftCertificateData } from "../src/lib/platform/gifts/certificates";
import { giftUrl, hashGiftCode, makeGiftCode, verificationUrl } from "../src/lib/platform/certificates/qr-codes";
import { giftPrice } from "../src/lib/platform/gifts/campaigns";

const tierPrice = giftPrice(988800, [
  { minimumQuantity: 10, discountBps: 250 },
  { minimumQuantity: 50, discountBps: 500 },
], 50);
assert.equal(tierPrice.baseUnitFeePaise, 988800);
assert.equal(tierPrice.discountBps, 500);
assert.equal(tierPrice.unitFeePaise, 939360);
assert.equal(giftPrice(988800, [{ minimumQuantity: 10, discountBps: 250 }], 9).unitFeePaise, 988800);
console.log("PASS bulk gift quantity discounts apply the highest qualified tier using integer paise rounding");

// No gateway calls, sign-in bypasses in the running app or public-schema writes.
// Paid-state fixtures exist ONLY in this disposable, private schema.
const schema = `verification_${randomUUID().replaceAll("-", "")}`;
process.env.PUBLIC_APP_URL = "https://private-certificate-test.invalid";
process.env.SESSION_SECRET = "private-fixture-secret-32-characters-minimum";
const admin = await pool.connect();
const names = await admin.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'");
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of names.rows) await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
pool.options.options = `${pool.options.options ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);
const customer = randomUUID(), other = randomUUID(), tree = randomUUID();
const liveId = randomUUID(), pendingId = randomUUID(), reviewId = randomUUID(), unpaidId = randomUUID(), legacyTestId = randomUUID();
const testId = randomUUID(), testPendingId = randomUUID();
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const id = req.get("x-private-customer");
  if (id === customer || id === other) {
    const subject = `sms|private-${id}`;
    req.oidc = { isAuthenticated: () => true, user: { sub: subject }, idTokenClaims: { iss: "https://verification.invalid/", sub: subject, amr: ["sms"] } } as never;
    req.patSession = { mobileIdentity: { subject, phone: "+919000001001" } };
  }
  req.log = logger;
  next();
});
app.use("/api", checkout, tests, gifts);
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  res.status(error instanceof PlatformError ? error.status : error?.name === "ZodError" ? 400 : 500)
    .json({ error: error instanceof PlatformError ? error.message : "Certificate verification request failed." });
};
app.use(errors);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address(); assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api`;
async function response(endpoint: string, expected = 200, user = customer) {
  const r = await fetch(base + endpoint, { headers: { "x-private-customer": user } });
  assert.equal(r.status, expected, `Expected ${expected} for ${endpoint}, received ${r.status}`);
  return r;
}
async function post(endpoint: string, body: unknown, expected = 200, user = "") {
  const r = await fetch(base + endpoint, { method: "POST", headers: { "Content-Type": "application/json", "x-private-customer": user }, body: JSON.stringify(body) });
  assert.equal(r.status, expected, `Expected ${expected} for ${endpoint}, received ${r.status}: ${await r.clone().text()}`);
  return r;
}
async function patch(endpoint: string, body: unknown, expected = 200, user = "") {
  const r = await fetch(base + endpoint, { method: "PATCH", headers: { "Content-Type": "application/json", "x-private-customer": user }, body: JSON.stringify(body) });
  assert.equal(r.status, expected, `Expected ${expected} for ${endpoint}, received ${r.status}: ${await r.clone().text()}`);
  return r;
}
try {
  await db.insert(platformUsers).values([customer, other].map(id => ({ id, authId: `https://verification.invalid/|sms|private-${id}`, displayName: "Private verification" })));
  await db.insert(workflowRecords).values({ id: tree, module: "trees", title: "Editable current tree", status: "listed", createdBy: customer, data: {} });
  const issued = new Date("2026-11-18T06:00:00.000Z");
  const agreement = {
    id: randomUUID(), schemeId: randomUUID(), name: "Mango Harvest Box", version: 2, feePaise: 988800,
    taxBps: 0, deliveryFeePaise: 0, durationMonths: 12, benefit: "10 kg of seasonal mangoes across 12 months",
    fulfilmentMethods: ["pickup"], deliveryRegions: "", fulfilmentPolicy: "Harvest collection",
    risks: "Yield varies", shortfallPolicy: "According to the accepted plan", cancellationPolicy: "According to the accepted plan",
    terms: "Private verification terms", agreementVersion: "PRIVATE-1", inclusions: "Seasonal harvest", exclusions: "Land ownership",
  };
  const common = {
    customerId: customer, treeId: tree, idempotencyKey: randomUUID(), state: "active", feePaise: 988800,
    taxPaise: 0, deliveryFeePaise: 0, totalPaise: 988800, fulfilment: "pickup", customerName: "Tree Adopter",
    verifiedPhone: "+919000001001", deliveryAddress: "",
    treeSnapshot: { name: "Neelum Mango", treeCode: "PMT-MANGO-001", farmName: "Vaigai Orchard", species: "Mango", variety: "Neelum" },
    agreement, providerOrderId: "order_CertificateVerification", paymentId: "pay_CertificateVerification",
    createdAt: issued, expiresAt: new Date(issued.valueOf() + 600000),
  };
  await db.insert(adoptionOrders).values([
    { ...common, id: liveId, approvalId: agreement.id, mode: "live", capacityBps: 10000, activatedAt: issued, endsAt: new Date("2027-11-18T06:00:00.000Z") },
    { ...common, id: pendingId, idempotencyKey: randomUUID(), approvalId: agreement.id, mode: "live", capacityBps: 10000, state: "payment-pending", paymentId: null, providerOrderId: null },
    { ...common, id: reviewId, idempotencyKey: randomUUID(), approvalId: agreement.id, mode: "live", capacityBps: 10000, state: "payment-review", providerOrderId: "order_CertificateReview", paymentId: "pay_CertificateReview" },
    { ...common, id: unpaidId, idempotencyKey: randomUUID(), approvalId: agreement.id, mode: "live", capacityBps: 10000, paymentId: null, providerOrderId: null, activatedAt: issued },
    { ...common, id: legacyTestId, idempotencyKey: randomUUID(), approvalId: agreement.id, mode: "test", capacityBps: 10000, paymentId: "pay_CertificateLegacy", providerOrderId: "order_CertificateLegacy", activatedAt: issued },
  ]);
  await db.insert(razorpayTestOrders).values([
    { ...common, id: testId, schemeId: agreement.schemeId, completedAt: issued },
    { ...common, id: testPendingId, idempotencyKey: randomUUID(), schemeId: agreement.schemeId, state: "payment-pending", providerOrderId: null, paymentId: null },
  ]);
  const live = `/v1/adoption-orders/${liveId}/certificate`;
  const test = `/v1/payment-tests/${testId}/certificate`;
  await response(live, 401, "");
  await response(live, 404, other);
  await response(live + ".pdf", 404, other);
  await response(`/v1/payment-tests/${liveId}/certificate`, 404);
  for (const id of [pendingId, reviewId, unpaidId]) await response(`/v1/adoption-orders/${id}/certificate?payment=success`, 409);
  await response(`/v1/adoption-orders/${pendingId}/certificate.pdf`, 409);
  await response(`/v1/adoption-orders/${pendingId}/certificate/preview.svg`, 409);
  await response(`/v1/payment-tests/${testPendingId}/certificate`, 409);
  console.log("PASS certificate metadata, preview and PDF require the purchaser and server-verified completed payment, never client success flags");

  const metadataResponse = await response(live);
  assert.ok(metadataResponse.headers.get("cache-control")?.includes("no-store"));
  const data = await metadataResponse.json();
  assert.equal(data.testOnly, false); assert.equal(data.adopterName, "Tree Adopter");
  assert.equal(data.treeName, "Neelum Mango"); assert.equal(data.treeCode, "PMT-MANGO-001");
  assert.equal(data.farmName, "Vaigai Orchard"); assert.equal(data.startsAt, issued.toISOString());
  assert.equal(data.endsAt, "2027-11-18T06:00:00.000Z");
  assert.ok(data.id.startsWith("PMT-2026-"));
  assert.match(data.verificationUrl, /^https:\/\/private-certificate-test\.invalid\/verify#code=v1\./);
  const verificationCode = new URL(data.verificationUrl).hash.slice("#code=".length).replace(/^code=/, "");
  const purchaseProof = await (await post("/v1/certificates/verify", { code: verificationCode })).json();
  assert.equal(purchaseProof.status, "verified");
  assert.equal(purchaseProof.certificateId, data.id);
  assert.equal(purchaseProof.treeCode, data.treeCode);
  assert.equal("adopterName" in purchaseProof, false);
  assert.equal("phone" in purchaseProof, false);
  assert.equal(JSON.stringify(purchaseProof).includes("+919000001001"), false);
  await db.update(platformUsers).set({ displayName: "Changed profile" }).where(eq(platformUsers.id, customer));
  await db.update(workflowRecords).set({ title: "Changed live catalogue" }).where(eq(workflowRecords.id, tree));
  assert.deepEqual(await (await response(live)).json(), data);
  const testData = await (await response(test)).json();
  assert.equal(testData.testOnly, true); assert.equal(testData.startsAt, null); assert.equal(testData.endsAt, null);
  assert.ok(testData.id.startsWith("PMT-TEST-2026-"));
  const oldTest = await (await response(`/v1/adoption-orders/${legacyTestId}/certificate`)).json();
  assert.equal(oldTest.testOnly, true); assert.equal(oldTest.startsAt, null);
  console.log("PASS stable certificate IDs, payment-time issue dates, saved adopter/tree/scheme facts and unambiguous test-only metadata");

  const svgResponse = await response(live + "/preview.svg");
  assert.ok(svgResponse.headers.get("content-type")?.includes("image/svg+xml"));
  const svg = await svgResponse.text();
  assert.ok(svg.includes("<svg")); assert.equal(/<script|<foreignObject/i.test(svg), false);
  assert.equal(svg.includes("<text"), false, "Preview typography must be outlined for device-independent appearance.");
  const escaped = renderCertificateSvg({ ...data, adopterName: 'A & B <script>alert("x")</script>' });
  assert.equal(escaped.includes("<script>"), false);
  assert.ok(escaped.includes("&amp;")); assert.ok(escaped.includes("&lt;script&gt;"));
  const longName = "நிலா ".repeat(20).trim();
  const tamil = certificatePreview({ ...data, adopterName: longName, schemeName: "Full seasonal harvest — a long descriptive plan name", harvestBenefit: "The full seasonal harvest of the named tree, subject to the accepted agreement." });
  assert.ok(tamil.includes("<path")); assert.equal(tamil.includes("<text"), false);
  const rawTest = renderCertificateSvg(testData);
  assert.ok(/TEST CERTIFICATE/i.test(rawTest)); assert.ok(/NO ADOPTION CREATED/i.test(rawTest));

  const pdfResponse = await response(live + ".pdf");
  assert.ok(pdfResponse.headers.get("content-type")?.includes("application/pdf"));
  assert.ok(pdfResponse.headers.get("content-disposition")?.includes(data.id));
  assert.ok(pdfResponse.headers.get("cache-control")?.includes("no-store"));
  const pdfBytes = Buffer.from(await pdfResponse.arrayBuffer());
  assert.equal(pdfBytes.subarray(0, 4).toString(), "%PDF");
  const pdf = await PDFDocument.load(pdfBytes);
  assert.equal(pdf.getPageCount(), 1);
  assert.ok(Math.abs(pdf.getPage(0).getWidth() - 841.8898) < 0.1);
  assert.ok(Math.abs(pdf.getPage(0).getHeight() - 595.2756) < 0.1);
  assert.equal(pdf.getAuthor(), "Pick My Tree");
  const testPdfBytes = Buffer.from(await (await response(test + ".pdf")).arrayBuffer());
  const testPdf = await PDFDocument.load(testPdfBytes);
  assert.ok(testPdf.getSubject()?.includes("TEST CERTIFICATE"));
  console.log("PASS shared certificate artwork, escaped content, long Tamil names, prominent test labels and single-page print-quality PDF downloads");

  const giftCampaignId = randomUUID(), giftOrderId = randomUUID(), giftCertificateId = randomUUID();
  const token = makeGiftCode();
  await db.insert(giftCampaigns).values({ id: giftCampaignId, schemeId: agreement.schemeId, title: "Personal harvest gift",
    occasion: "Anniversary", message: "With warm wishes", allocationMode: "shared-tree", groupTreeId: tree,
    minQuantity: 1, maxQuantity: 10, redemptionDays: 30, published: 1, version: 1, createdBy: customer });
  await db.insert(giftOrders).values({
    id: giftOrderId, campaignId: giftCampaignId, customerId: customer, idempotencyKey: randomUUID(),
    customerName: "Tree Adopter", verifiedPhone: "+919000001001", quantity: 1, mode: "test", state: "active",
    totalPaise: 988800, unitFeePaise: 988800, unitTaxPaise: 0, campaignSnapshot: {
      title: "Personal harvest gift", version: 1, occasion: "Anniversary", message: "With warm wishes",
      allocationMode: "shared-tree", redemptionDays: 30, farmName: "Vaigai Orchard", groupTreeCode: "PMT-MANGO-001",
    }, agreement: { ...agreement, fulfilmentMethods: ["pickup"] }, providerOrderId: "order_TestGift",
    paymentId: "pay_TestGift", expiresAt: new Date(Date.now() + 600000), paidAt: issued,
    endsAt: new Date(Date.now() + 365 * 86400000), redeemUntil: new Date(Date.now() + 30 * 86400000),
  });
  await db.insert(giftCertificates).values({
    id: giftCertificateId, orderId: giftOrderId, sequence: 1, tokenHash: token.tokenHash,
    encryptedToken: token.encryptedToken, entitlementSnapshot: { benefit: agreement.benefit,
      schemeName: agreement.name, allocationMode: "shared-tree", groupTreeCode: "PMT-MANGO-001", farmName: "Vaigai Orchard" },
  });
  const namedResponse = await patch(`/v1/gift-orders/${giftOrderId}/recipients`, {
    recipients: [{ sequence: 1, recipientName: "Maya & Arun" }],
  }, 200, customer);
  const namedOrder = await namedResponse.json() as { certificates: { sequence: number; recipientName: string }[] };
  assert.equal(namedOrder.certificates[0]?.recipientName, "Maya & Arun");
  await patch(`/v1/gift-orders/${giftOrderId}/recipients`, {
    recipients: [{ sequence: 1, recipientName: "Not the purchaser" }],
  }, 404, other);
  const [namedCertificateRow] = await db.select().from(giftCertificates).where(eq(giftCertificates.id, giftCertificateId));
  const [namedOrderRow] = await db.select().from(giftOrders).where(eq(giftOrders.id, giftOrderId));
  assert.equal((await giftCertificateData(namedCertificateRow!, namedOrderRow!, true)).adopterName, "Maya & Arun");
  console.log("PASS purchasers can name their own gift certificates, print personalized certificates and cannot edit another buyer's order");
  const liveGiftOrderId = randomUUID();
  const liveGiftCodes = [makeGiftCode(), makeGiftCode()];
  await db.insert(giftOrders).values({
    id: liveGiftOrderId, campaignId: giftCampaignId, customerId: customer, idempotencyKey: randomUUID(),
    customerName: "Tree Adopter", verifiedPhone: "+919000001001", quantity: 2, mode: "live", state: "active",
    totalPaise: 1977600, unitFeePaise: 988800, unitTaxPaise: 0,
    campaignSnapshot: { title: "Personal harvest gift", version: 1, occasion: "Anniversary", message: "With warm wishes",
      allocationMode: "shared-tree", redemptionDays: 30, farmName: "Vaigai Orchard", groupTreeCode: "PMT-MANGO-001" },
    agreement: { ...agreement, fulfilmentMethods: ["pickup"] }, providerOrderId: "order_LiveGiftReport",
    paymentId: "pay_LiveGiftReport", expiresAt: new Date(Date.now() + 600000), paidAt: issued,
  });
  await db.insert(giftCertificates).values(liveGiftCodes.map((code, index) => ({
    orderId: liveGiftOrderId, sequence: index + 1, tokenHash: code.tokenHash, encryptedToken: code.encryptedToken,
    entitlementSnapshot: { benefit: agreement.benefit, schemeName: agreement.name, allocationMode: "shared-tree",
      groupTreeCode: "PMT-MANGO-001", farmName: "Vaigai Orchard" },
    ...(index === 0 ? { claimedBy: other, claimedAt: issued, recipientName: "Gift Recipient" } : {}),
  })));
  await patch(`/v1/gift-orders/${liveGiftOrderId}/recipients`, {
    recipients: [{ sequence: 1, recipientName: "Changed after claim" }],
  }, 409, customer);
  const redemptionUrl = giftUrl(token.encryptedToken, true);
  assert.match(redemptionUrl, /^https:\/\/private-certificate-test\.invalid\/redeem#code=/);
  const giftPdfResponse = await response(`/v1/gift-orders/${giftOrderId}/certificates.pdf?from=1&count=1`);
  assert.equal(giftPdfResponse.headers.get("content-type")?.includes("application/pdf"), true);
  const giftPdf = await PDFDocument.load(Buffer.from(await giftPdfResponse.arrayBuffer()));
  assert.equal(giftPdf.getPageCount(), 1);
  assert.ok(giftPdf.getTitle()?.includes("GIFT"));
  assert.ok(giftPdf.getSubject()?.includes("TEST CERTIFICATE"));
  const giftVerification = await verificationUrl("g", giftCertificateId, true);
  const giftProof = await (await post("/v1/certificates/verify", {
    code: new URL(giftVerification).hash.slice("#code=".length).replace(/^code=/, ""),
  })).json();
  assert.equal(giftProof.kind, "shared-tree-gift");
  assert.equal(giftProof.status, "test"); assert.equal(giftProof.testOnly, true);
  assert.equal("recipientName" in giftProof, false); assert.equal("paymentId" in giftProof, false);
  const inspected = await (await post("/v1/gifts/inspect", { code: token.code })).json();
  assert.equal(inspected.status, "unclaimed"); assert.equal(inspected.testOnly, true);
  assert.equal(inspected.allocationMode, "shared-tree"); assert.equal(inspected.groupTreeCode, "PMT-MANGO-001");
  const claimed = await (await post("/v1/gifts/redeem", { code: token.code, name: "Gift Recipient",
    fulfilment: "pickup", acceptedTerms: true }, 200, customer)).json();
  assert.equal(claimed.status, "claimed"); assert.equal(claimed.testOnly, true);
  assert.equal(claimed.recipientName, "Gift Recipient");
  assert.equal((await post("/v1/gifts/redeem", { code: token.code, name: "Gift Recipient",
    fulfilment: "pickup", acceptedTerms: true }, 200, customer)).status, 200, "same-recipient retry is idempotent");
  await post("/v1/gifts/redeem", { code: token.code, name: "Another Account", fulfilment: "pickup",
    acceptedTerms: true }, 409, other);
  const myGifts = await (await response("/v1/me/gifts")).json();
  assert.equal(myGifts.length, 1); assert.equal(myGifts[0].testOnly, true);
  assert.equal(JSON.stringify(myGifts).includes("+919000001001"), false);
  const testPurchase = await (await post("/v1/certificates/verify", {
    code: new URL(testData.verificationUrl).hash.slice("#code=".length).replace(/^code=/, ""),
  })).json();
  assert.equal(testPurchase.status, "test"); assert.equal(testPurchase.testOnly, true);
  assert.equal(JSON.stringify(testPurchase).includes("+919000001001"), false);
  const financeActor: Actor = {
    id: customer, authId: `https://verification.invalid/|sms|private-${customer}`,
    displayName: "Private finance verifier", profile: {}, recentMfa: true,
    grants: [{ role: "finance", scope: "*" }],
  };
  const liveReport = await operationsReport(financeActor, { mode: "live" });
  const liveMetric = (key: string) => liveReport.metrics.find((item) => item.key === key)?.value;
  assert.equal(liveMetric("gift-batch-orders"), 1);
  assert.equal(liveMetric("gift-paid-batches"), 1);
  assert.equal(liveMetric("gift-collections"), 1977600);
  assert.equal(liveMetric("gift-certificates-issued"), 2);
  assert.equal(liveMetric("gift-certificates-redeemed"), 1);
  assert.equal(liveMetric("gift-claim-rate"), 50);
  const nextDayReport = await operationsReport(financeActor, { mode: "live", from: "2026-11-19", to: "2026-11-19" });
  assert.equal(nextDayReport.metrics.find((item) => item.key === "gift-paid-batches")?.value, 0);
  assert.equal(nextDayReport.metrics.find((item) => item.key === "gift-certificates-issued")?.value, 0);
  const nonLiveReport = await operationsReport(financeActor, { mode: "test" });
  assert.equal(nonLiveReport.metrics.find((item) => item.key === "gift-batch-orders")?.value, 1);
  assert.equal(nonLiveReport.metrics.find((item) => item.key === "gift-claim-rate")?.value, 100);
  console.log("PASS gift reports separate payment modes and reconcile paid batches, issued certificates and claims without exposing recipient details");
  console.log("PASS public QR purchase checks reveal no purchaser contact details; unique gift codes inspect, claim once, support same-account retry and distinguish test entitlements");
  const output = path.resolve("../../generated-artifacts/certificates");
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, "test-adoption-certificate.pdf"), testPdfBytes);
  await writeFile(path.join(output, "certificate-layout.png"), new Resvg(svg, { fitTo: { mode: "width", value: 1400 } }).render().asPng());
  await writeFile(path.join(output, "certificate-tamil-layout.png"), new Resvg(tamil, { fitTo: { mode: "width", value: 1400 } }).render().asPng());
  const testSvg = await (await response(test + "/preview.svg")).text();
  await writeFile(path.join(output, "test-certificate-layout.png"), new Resvg(testSvg, { fitTo: { mode: "width", value: 1400 } }).render().asPng());
  console.log("Four certificate verification groups passed. Generated layout evidence contains only private fixtures. No gateway calls or real certificates were issued.");
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
