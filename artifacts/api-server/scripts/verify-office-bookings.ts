import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { eq } from "drizzle-orm";
import { db, pool, adoptionOrders, auditEvents, catalogueImages, farmAuthorityEvidence, officeBookingIntents, platformUsers, roleGrants, workflowRecords } from "@workspace/db";
import approvals from "../src/routes/adoption-approvals";
import checkout from "../src/routes/adoption-checkout";
import officeBookings from "../src/routes/office-bookings";
import { PlatformError } from "../src/lib/platform/errors";
import { currentApproval } from "../src/lib/platform/adoption-eligibility";
import { logger } from "../src/lib/logger";

// Isolated private-schema acceptance. Dummy gateway settings enable the staff
// collection gate; this script blocks all outbound Razorpay requests.
process.env.RAZORPAY_KEY_ID = "rzp_live_verification";
process.env.RAZORPAY_KEY_SECRET = "verification_secret";
process.env.RAZORPAY_WEBHOOK_SECRET = "verification_webhook_secret";
process.env.PAYMENTS_LIVE_ENABLED = "true";
process.env.PUBLIC_APP_URL = "https://private-office-verification.invalid";

const schema = `verification_office_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
let server: import("node:http").Server | undefined;
let providerCalls = 0;
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith("https://api.razorpay.com/")) {
    providerCalls += 1;
    throw new Error("Provider requests are disabled in office-booking verification.");
  }
  return nativeFetch(input, init);
};

try {
  const names = await admin.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'",
  );
  await admin.query(`CREATE SCHEMA "${schema}"`);
  for (const { tablename } of names.rows) {
    await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
  }
  await admin.query(`CREATE SEQUENCE "${schema}".review_sequence`);
  await admin.query(`ALTER TABLE "${schema}".pat_adoption_approvals ALTER COLUMN review_sequence SET DEFAULT nextval('"${schema}".review_sequence')`);
  pool.options.options = `${pool.options.options ?? ""} -c search_path=${schema},public`.trim();
  assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);

  const personas = [
    { key: "owner", id: randomUUID(), role: "super-administrator" },
    { key: "reviewer", id: randomUUID(), role: "administrator" },
    { key: "staff", id: randomUUID(), role: "office-staff" },
    { key: "customer", id: randomUUID(), role: "customer" },
    { key: "other", id: randomUUID(), role: "customer" },
    { key: "no-mfa", id: randomUUID(), role: "administrator" },
  ].map((person, index) => ({
    ...person,
    phone: `+9190000020${String(index).padStart(2, "0")}`,
    subject: `sms|isolated-office-${schema}-${person.key}`,
  }));

  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const person = personas.find((item) => item.key === req.get("x-office-verification-persona"));
    if (person) {
      const mfa = person.key !== "no-mfa" && person.key !== "customer" && person.key !== "other";
      req.oidc = {
        isAuthenticated: () => true,
        user: { sub: person.subject },
        idTokenClaims: {
          iss: "https://verification.invalid/",
          sub: person.subject,
          amr: mfa ? ["sms", "mfa"] : ["sms"],
          auth_time: Math.floor(Date.now() / 1000),
        },
      } as never;
      req.patSession = { mobileIdentity: { subject: person.subject, phone: person.phone } };
    }
    req.log = logger;
    next();
  });
  app.use("/api", approvals, checkout, officeBookings);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    res.status(error instanceof PlatformError ? error.status : error?.name === "ZodError" ? 400 : 500)
      .json({ error: error instanceof PlatformError ? error.message : "Office verification request failed." });
  };
  app.use(errors);
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server!.once("listening", resolve));
  const address = server.address();
  assert(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const base = `${origin}/api`;

  async function request(path: string, method = "GET", body?: unknown, expected = 200, persona = "staff"): Promise<any> {
    const response = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", "x-office-verification-persona": persona },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, received ${response.status}: ${JSON.stringify(result)}`);
    return result;
  }

  async function pdf(path: string, expected = 200) {
    const response = await fetch(origin + path, { headers: { "x-office-verification-persona": "staff" } });
    assert.equal(response.status, expected, `GET ${path}: expected ${expected}, received ${response.status}`);
    if (expected === 200) {
      assert.match(response.headers.get("content-type") ?? "", /application\/pdf/);
      assert.equal(Buffer.from(await response.arrayBuffer()).toString("ascii", 0, 5), "%PDF-");
    }
  }

  const owner = personas.find((person) => person.key === "owner")!;
  const reviewer = personas.find((person) => person.key === "reviewer")!;
  const customer = personas.find((person) => person.key === "customer")!;
  const other = personas.find((person) => person.key === "other")!;
  for (const person of personas) {
    await db.insert(platformUsers).values({
      id: person.id, authId: `https://verification.invalid/|${person.subject}`, displayName: "Private office verification",
    });
    await db.insert(roleGrants).values({
      userId: person.id, role: person.role, scope: "*", grantedBy: owner.id, reason: "Private office booking verification",
    });
  }

  const farmId = randomUUID();
  const treeId = randomUUID();
  const schemeId = randomUUID();
  const imageIds = [randomUUID(), randomUUID()];
  const configuration = {
    description: "Private office booking verification",
    species: "Mango",
    variety: "Neelum",
    farmId,
    treeIds: [treeId],
    durationMonths: 12,
    feePaise: 988800,
    taxBps: 500,
    allocationType: "fixed-quantity",
    quantity: 10,
    unit: "kg",
    sharePercent: 20,
    maxAdopters: 5,
    enrollmentStart: null,
    enrollmentEnd: null,
    season: "Annual harvest",
    roundingRule: "down",
    qualityGrades: "As accepted in this verification agreement",
    lossRules: "Actual crop loss is measured and reported",
    fulfilmentMethods: ["pickup", "delivery", "sale-settlement"],
    deliveryFeePaise: 15000,
    deliveryRegions: "Dindigul",
    fulfilmentPolicy: "Delivery, pickup or actual sale settlement by agreement",
    inclusions: "Harvest share",
    exclusions: "No land ownership",
    risks: "Actual harvest depends on growing conditions",
    shortfallPolicy: "Apply the stated shortfall remedy",
    cancellationPolicy: "Apply the reviewed cancellation remedy",
    renewalPolicy: "No automatic renewal",
    agreementVersion: "office-verification-1",
    terms: "Explicitly accepted private verification agreement",
    legalReviewReference: "Private verification fixture, never a public offer",
  };
  const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
  const decision = (recordId: string) => ({
    recordId, version: 1, decision: "approve", reason: "Reviewed the private verification fixture and exact revision",
    evidenceReference: "Private verification record", validUntil: day(365), inspectedOn: day(-1),
    qualification: "Private verification inspector", attested: true,
  });

  await db.insert(catalogueImages).values(imageIds.map((id) => ({
    id, ownerId: owner.id, name: "Private verification photo", status: "ready",
    contentType: "image/webp", byteSize: 100, objectPath: "/private-office-verification/photo.webp",
    isIllustrative: false,
  })));
  await db.insert(workflowRecords).values([
    { id: farmId, module: "farms", title: "Private office verification orchard", status: "listed", createdBy: owner.id, data: { imageIds } },
    { id: treeId, module: "trees", title: "Private office Neelum Mango", status: "listed", createdBy: owner.id, farmId, data: { imageIds, treeCode: `OFFICE-${randomUUID().slice(0, 8)}`, species: "Mango", variety: "Neelum" } },
    { id: schemeId, module: "schemes", title: "Private office harvest plan", status: "draft", createdBy: owner.id, data: { configuration } },
  ]);
  await db.insert(farmAuthorityEvidence).values({
    farmId, sourceVersion: 1, approvedVersion: 1, uploaderId: owner.id, reviewerId: reviewer.id,
    name: "Private authority verification fixture.pdf", status: "approved", sourcePath: "",
    objectPath: "/private-office-verification/farm-authority.pdf", originalByteSize: 100,
    byteSize: 100, sha256: "d".repeat(64), reviewReason: "Private verification fixture", reviewedAt: new Date(),
  });

  await request("/v1/management/adoption-approvals", "POST", decision(farmId), 200, "reviewer");
  await request("/v1/management/adoption-approvals", "POST", decision(treeId), 200, "reviewer");
  await request("/v1/management/adoption-approvals", "POST", decision(schemeId), 200, "reviewer");
  const [treeOffer] = await db.select().from(workflowRecords).where(eq(workflowRecords.id, schemeId));
  const approvedOffer = (await currentApproval(treeOffer!))!;
  assert(approvedOffer);

  await request("/v1/office/bookings", "GET", undefined, 403, "customer");
  await request("/v1/office/bookings", "GET", undefined, 403, "no-mfa");
  console.log("PASS staff-role and recent-MFA access boundaries");

  const direct = await request("/v1/office/bookings", "POST", {
    treeId, offerId: approvedOffer.id, customerName: "Private walk-in",
    customerPhone: customer.phone, fulfilment: "pickup", paymentMethod: "cash",
    consentMethod: "signed-paper", consentReference: "SIGNED-OFFICE-001",
    cashReceiptReference: `DIRECT-${randomUUID()}`,
  }, 201);
  assert.equal(direct.status, "cash-received");
  assert.ok(direct.claimUrl);
  assert.ok(direct.certificateUrl);
  await pdf(direct.certificateUrl);
  const claimToken = new URL(direct.claimUrl, "https://private-office-verification.invalid").searchParams.get("token");
  assert(claimToken);
  const claimed = await request("/v1/office/bookings/claim", "POST", { token: claimToken }, 200, "customer");
  assert.equal(claimed.paymentMethod, "cash");
  assert.equal(claimed.status, "active");
  assert.equal(claimed.cashReceiptReference, direct.cashReceiptReference);
  console.log("PASS signed-paper cash booking, immediate certificate and later OTP account claim");

  const cashOtp = await request("/v1/office/bookings", "POST", {
    treeId, offerId: approvedOffer.id, customerName: "Private OTP cash customer",
    customerPhone: customer.phone, fulfilment: "pickup", paymentMethod: "cash",
    consentMethod: "customer-otp",
  }, 201);
  assert.equal(cashOtp.status, "link-open");
  assert.match(cashOtp.checkoutUrl, /officePayment=cash/);
  const cashToken = new URL(cashOtp.checkoutUrl, "https://private-office-verification.invalid").searchParams.get("office");
  assert(cashToken);
  await request("/v1/adoption-orders", "POST", {
    treeId, offerId: approvedOffer.id, idempotencyKey: randomUUID(), fulfilment: "pickup",
    name: "Wrong verified phone", acceptedTerms: true, officeBookingToken: cashToken,
  }, 409, "other");
  const pendingCashOrder = await request("/v1/adoption-orders", "POST", {
    treeId, offerId: approvedOffer.id, idempotencyKey: randomUUID(), fulfilment: "pickup",
    name: "Private OTP cash customer", acceptedTerms: true, officeBookingToken: cashToken,
  }, 201, "customer");
  assert.equal(pendingCashOrder.paymentMethod, "cash-pending");
  assert.equal(pendingCashOrder.status, "reserved");
  assert.match(pendingCashOrder.message, /Do not pay online/);
  assert.ok(new Date(pendingCashOrder.expiresAt).valueOf() - Date.now() > 6 * 86400_000, "office cash hold must last days, not minutes");
  await request(`/v1/adoption-orders/${pendingCashOrder.id}/payment`, "POST", undefined, 409, "customer");
  const cashDue = (await request("/v1/office/bookings", "GET")).items.find((item: { id: string }) => item.id === cashOtp.id);
  assert.equal(cashDue.status, "cash-due");
  const cashPaid = await request(`/v1/office/bookings/${cashOtp.id}/cash`, "POST", {
    cashReceiptReference: `OTP-${randomUUID()}`,
  }, 200);
  assert.equal(cashPaid.status, "active");
  assert.equal(cashPaid.paymentMethod, "cash");
  assert.ok(cashPaid.certificateUrl);
  await pdf(cashPaid.certificateUrl);
  console.log("PASS OTP consent, phone binding, cash-due status, no online pay, receipt activation and certificate");

  const online = await request("/v1/office/bookings", "POST", {
    treeId, offerId: approvedOffer.id, customerName: "Private online customer",
    customerPhone: customer.phone, fulfilment: "pickup", paymentMethod: "online",
    consentMethod: "customer-otp",
  }, 201);
  assert.equal(online.status, "link-open");
  const onlineToken = new URL(online.checkoutUrl, "https://private-office-verification.invalid").searchParams.get("office");
  assert(onlineToken);
  const onlineOrder = await request("/v1/adoption-orders", "POST", {
    treeId, offerId: approvedOffer.id, idempotencyKey: randomUUID(), fulfilment: "pickup",
    name: "Private online customer", acceptedTerms: true, officeBookingToken: onlineToken,
  }, 201, "customer");
  assert.equal(onlineOrder.paymentMethod, "razorpay");
  assert.equal(onlineOrder.status, "reserved");
  const onlineStatus = (await request("/v1/office/bookings", "GET")).items.find((item: { id: string }) => item.id === online.id);
  assert.equal(onlineStatus.status, "checkout-started");
  assert.equal(providerCalls, 0, "The verifier must never call a payment provider.");
  console.log("PASS customer OTP online link, matching-phone reservation, checkout tracking and zero provider calls");
} finally {
  if (server) await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  await admin.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
