import assert from "node:assert/strict";
import { randomUUID, createHmac } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { count, eq } from "drizzle-orm";
import { db, pool, platformUsers, workflowRecords, adoptionOrders, adoptionApprovals, razorpayTestOrders } from "@workspace/db";
import checkout from "../src/routes/adoption-checkout";
import testOrders from "../src/routes/razorpay-test-orders";
import { PlatformError } from "../src/lib/platform/access";
import { paymentAvailability } from "../src/lib/platform/razorpay";
import { ownTestOrder, completeTestPayment } from "../src/lib/platform/razorpay-test-orders";
import { logger } from "../src/lib/logger";

// All writes and auth fixtures exist only in this process's disposable schema.
// Creates one REAL UNPAID gateway test order. Successful captures below use
// explicitly simulated provider responses, never a claimed paid gateway test.
assert.equal(paymentAvailability().mode, "test", "Live keys are forbidden for this verification.");
const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const names = await admin.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'");
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of names.rows) await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
pool.options.options = `${pool.options.options ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);
const customer = randomUUID(), other = randomUUID(), farm = randomUUID(), tree = randomUUID(), scheme = randomUUID();
const app = express();
app.use(express.json({ verify: (req, _res, body) => { (req as express.Request).rawPaymentBody = body; } }));
app.use((req, _res, next) => {
  const id = req.get("x-private-customer");
  if (id === customer || id === other) {
    const subject = `sms|private-${id}`;
    req.oidc = { isAuthenticated: () => true, user: { sub: subject }, idTokenClaims: { iss: "https://verification.invalid/", sub: subject, amr: ["sms"] } } as never;
    req.patSession = { mobileIdentity: { subject, phone: id === customer ? "+919000001001" : "+919000001002" } };
  }
  req.log = logger;
  next();
});
app.use("/api", checkout, testOrders);
const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error instanceof PlatformError ? error.status : error?.name === "ZodError" ? 400 : 500)
  .json({ error: error instanceof PlatformError ? error.message : error?.name === "ZodError" ? error.issues.map((i: { path: unknown[]; message: string }) => `${i.path.join(".")}: ${i.message}`).join("; ") : "Invalid request" });
app.use(errors);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address(); assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api`;
const realFetch = globalThis.fetch;
let providerCreates = 0, simulateCapture = false;
let captured: Record<string, unknown> = {};
globalThis.fetch = async (input, init) => {
  const url = String(input);
  if (url === "https://api.razorpay.com/v1/orders" && init?.method === "POST") providerCreates++;
  if (simulateCapture && url.startsWith("https://api.razorpay.com/v1/payments/pay_PrivateVerification")) {
    return new Response(JSON.stringify(captured), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return realFetch(input, init);
};
async function request(path: string, method = "GET", body?: unknown, expected = 200, user = customer, extra: Record<string, string> = {}): Promise<any> {
  const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "x-private-customer": user, ...extra }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, received ${response.status}: ${result.error ?? ""}`);
  return result;
}
try {
  await db.insert(platformUsers).values([customer, other].map(id => ({ id, authId: `https://verification.invalid/|sms|private-${id}`, displayName: "Private verification" })));
  const configuration = {
    description: "Private checkout verification", species: "Mango", variety: "Neelum", farmId: farm, treeIds: [tree],
    durationMonths: 12, feePaise: 988800, taxBps: 500, allocationType: "fixed-quantity", quantity: 10, unit: "kg",
    sharePercent: 100, maxAdopters: 4, enrollmentStart: null, enrollmentEnd: null, season: "Annual",
    roundingRule: "down", qualityGrades: "", lossRules: "", fulfilmentMethods: ["pickup", "delivery"],
    deliveryFeePaise: 15000, deliveryRegions: "Dindigul", fulfilmentPolicy: "Pickup or delivery",
    inclusions: "Harvest", exclusions: "Land", risks: "Yield varies", shortfallPolicy: "Plan-specific remedies",
    cancellationPolicy: "Plan-specific cancellation", renewalPolicy: "", agreementVersion: "", terms: "", legalReviewReference: "",
  };
  await db.insert(workflowRecords).values([
    { id: farm, module: "farms", title: "Private orchard", status: "listed", createdBy: customer, data: {} },
    { id: tree, module: "trees", title: "Private tree", farmId: farm, status: "listed", createdBy: customer, data: { treeCode: "PRIVATE-TREE", species: "Mango", variety: "Neelum", zone: "A", description: "Private tree profile" } },
    { id: scheme, module: "schemes", title: "Private plan", status: "published", createdBy: customer, data: { configuration } },
  ]);
  const co = await request(`/v1/adoption-checkout/${tree}`);
  assert.equal(co.payment.mode, "test"); assert.equal(co.tree.adoptionEligible, false);
  assert.equal(co.offers.length, 0); assert.equal(co.testOffers.length, 1);
  const offer = co.testOffers[0];
  assert.equal(offer.id, scheme); assert.ok(offer.terms.includes("does not reserve a tree"));
  const input = { treeId: tree, offerId: scheme, offerVersion: offer.version, idempotencyKey: randomUUID(), fulfilment: "delivery", name: "Private adopter", deliveryAddress: "Private verification address", acceptedTerms: true, totalPaise: 1 };
  await request("/v1/payment-tests", "POST", input, 401, "");
  await request("/v1/payment-tests", "POST", { ...input, acceptedTerms: false }, 400);
  await request("/v1/payment-tests", "POST", { ...input, offerVersion: 99 }, 409);
  await request("/v1/payment-tests", "POST", { ...input, fulfilment: "sale-settlement" }, 400);
  await request("/v1/payment-tests", "POST", { ...input, deliveryAddress: "short" }, 400);
  await request("/v1/adoption-orders", "POST", input, 409);
  const orders = await Promise.all([request("/v1/payment-tests", "POST", input, 201), request("/v1/payment-tests", "POST", input, 201)]);
  assert.equal(orders[0].id, orders[1].id); assert.equal(orders[0].totalPaise, 1053240);
  assert.equal(orders[0].testOnly, true); assert.equal(orders[0].activatedAt, null);
  const id = orders[0].id;
  await request(`/v1/payment-tests/${id}`, "GET", undefined, 404, other);
  await request("/v1/payment-tests", "POST", { ...input, name: "Changed adopter" }, 409);
  console.log("PASS unapproved published plans are usable only for isolated test checkout; authentication, ownership, consent, version, fulfilment, server totals and retry races are enforced");
  const session = await request(`/v1/payment-tests/${id}/payment`, "POST");
  const again = await request(`/v1/payment-tests/${id}/payment`, "POST");
  assert.equal(session.providerOrderId, again.providerOrderId); assert.equal(providerCreates, 1);
  assert.equal(session.amount, 1053240); assert.ok(session.keyId.startsWith("rzp_test_"));
  const proof = { paymentId: "pay_PrivateVerification", providerOrderId: session.providerOrderId, signature: "0".repeat(64) };
  await request(`/v1/payment-tests/${id}/verify`, "POST", proof, 400);
  console.log("PASS one real unpaid Razorpay test order was created, reused on retry and protected by signature verification");
  captured = { id: proof.paymentId, order_id: session.providerOrderId, amount: session.amount, currency: "INR", status: "captured", captured: true, created_at: Math.floor(Date.now() / 1000) };
  simulateCapture = true;
  const signature = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!).update(`${session.providerOrderId}|${proof.paymentId}`).digest("hex");
  const confirmed = await request(`/v1/payment-tests/${id}/verify`, "POST", { ...proof, signature });
  assert.equal(confirmed.status, "active"); assert.equal(confirmed.paymentId, proof.paymentId);
  assert.equal(confirmed.testOnly, true); assert.equal(confirmed.activatedAt, null); assert.equal(confirmed.endsAt, null);
  assert.equal((await request(`/v1/payment-tests/${id}/verify`, "POST", { ...proof, signature })).paymentId, proof.paymentId);
  const saved = await ownTestOrder(id, customer);
  await assert.rejects(() => completeTestPayment(saved, { ...captured, amount: 1 } as never));
  await assert.rejects(() => completeTestPayment(saved, { ...captured, id: "pay_PrivateVerificationOther" } as never));
  if (process.env.RAZORPAY_WEBHOOK_SECRET) {
    const event = { event: "payment.captured", payload: { payment: { entity: { id: proof.paymentId, order_id: session.providerOrderId } } } };
    const webhookSignature = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(JSON.stringify(event)).digest("hex");
    await request("/v1/payments/razorpay/webhook", "POST", event, 400, "", { "x-razorpay-signature": "0".repeat(64) });
    await request("/v1/payments/razorpay/webhook", "POST", event, 200, "", { "x-razorpay-signature": webhookSignature });
  }
  assert.equal((await request(`/v1/payment-tests/${id}`)).status, "active");
  assert.equal((await db.select({ n: count() }).from(razorpayTestOrders))[0]!.n, 1);
  assert.equal((await db.select({ n: count() }).from(adoptionOrders))[0]!.n, 0);
  assert.equal((await db.select({ n: count() }).from(adoptionApprovals))[0]!.n, 0);
  assert.equal((await request(`/v1/adoption-checkout/${tree}`)).tree.adoptionEligible, false);
  console.log("PASS simulated verified capture, repeated callbacks, signed webhook replay and amount checks leave real adoption orders, capacity and approvals untouched");
  const keyId = process.env.RAZORPAY_KEY_ID;
  try {
    process.env.RAZORPAY_KEY_ID = "rzp_live_guard";
    assert.equal((await request(`/v1/adoption-checkout/${tree}`)).testOffers.length, 0);
    await request("/v1/payment-tests", "POST", { ...input, idempotencyKey: randomUUID() }, 409);
    await request(`/v1/payment-tests/${id}/payment`, "POST", undefined, 409);
    await request(`/v1/payment-tests/${id}/verify`, "POST", { ...proof, signature }, 409);
    assert.equal(providerCreates, 1);
  } finally { process.env.RAZORPAY_KEY_ID = keyId; }
  console.log("PASS live-key safety guard rejects all test payment creation, start and verification operations without gateway calls");
  console.log("Four groups passed. No live charges, actual gateway captures or public catalogue writes occurred.");
} finally {
  globalThis.fetch = realFetch;
  await new Promise<void>(resolve => server.close(() => resolve()));
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
