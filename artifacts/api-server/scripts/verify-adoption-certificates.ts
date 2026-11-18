import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import express, { type ErrorRequestHandler } from "express";
import { eq } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { Resvg } from "@resvg/resvg-js";
import { db, pool, platformUsers, workflowRecords, adoptionOrders, razorpayTestOrders } from "@workspace/db";
import checkout from "../src/routes/adoption-checkout";
import tests from "../src/routes/razorpay-test-orders";
import { PlatformError } from "../src/lib/platform/access";
import { logger } from "../src/lib/logger";
import { renderCertificateSvg } from "../src/lib/platform/certificates/certificate-artwork";
import { certificatePreview } from "../src/lib/platform/certificates/certificate-files";

// No gateway calls, sign-in bypasses in the running app or public-schema writes.
// Paid-state fixtures exist ONLY in this disposable, private schema.
const schema = `verification_${randomUUID().replaceAll("-", "")}`;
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
app.use("/api", checkout, tests);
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
  const output = path.resolve("../../generated-artifacts/certificates");
  await mkdir(output, { recursive: true });
  await writeFile(path.join(output, "test-adoption-certificate.pdf"), testPdfBytes);
  await writeFile(path.join(output, "certificate-layout.png"), new Resvg(svg, { fitTo: { mode: "width", value: 1400 } }).render().asPng());
  await writeFile(path.join(output, "certificate-tamil-layout.png"), new Resvg(tamil, { fitTo: { mode: "width", value: 1400 } }).render().asPng());
  const testSvg = await (await response(test + "/preview.svg")).text();
  await writeFile(path.join(output, "test-certificate-layout.png"), new Resvg(testSvg, { fitTo: { mode: "width", value: 1400 } }).render().asPng());
  console.log("Three certificate verification groups passed. Generated layout evidence contains only private fixtures. No gateway calls or real certificates were issued.");
} finally {
  await new Promise<void>(resolve => server.close(() => resolve()));
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
