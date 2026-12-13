import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import {
  adoptionApprovals, adoptionOrders, adoptionRefundRequests, db, platformUsers, pool, roleGrants, workflowRecords,
} from "@workspace/db";
import { PlatformError } from "../src/lib/platform/errors";
import { operationsReport, reportCSV } from "../src/lib/platform/reports";
import type { Actor } from "../src/lib/platform/access";
import refunds, { recordAdoptionRefundWebhook } from "../src/routes/adoption-refunds";

if (process.env.RAZORPAY_KEY_ID !== "rzp_live_verification" || process.env.RAZORPAY_KEY_SECRET !== "verification_secret") {
  throw new Error("Run this isolated verification with its documented fake Razorpay environment values.");
}

const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const tables = await admin.query<{ tablename: string }>(
  "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'",
);
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of tables.rows) {
  await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
}
pool.options.options = `${pool.options.options ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);

const issuer = "https://verification.invalid/";
const people = [
  { key: "customer", role: "", mfa: true },
  { key: "other", role: "", mfa: true },
  { key: "finance", role: "finance", mfa: true },
  { key: "finance-operator", role: "finance", mfa: true },
  { key: "no-mfa", role: "finance", mfa: false },
].map((entry) => ({
  ...entry, id: randomUUID(), subject: `sms|${schema}-${entry.key}`,
  phone: `+919${Math.floor(Math.random() * 1_000_000_000).toString().padStart(9, "0")}`,
}));
const person = (key: string) => people.find((entry) => entry.key === key)!;
const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const current = people.find((entry) => entry.key === req.get("x-verification-persona"));
  if (current) {
    req.oidc = {
      isAuthenticated: () => true, user: { sub: current.subject },
      idTokenClaims: { iss: issuer, sub: current.subject, amr: current.mfa ? ["sms", "mfa"] : ["sms"], auth_time: Math.floor(Date.now() / 1000) },
    } as never;
    req.patSession = { mobileIdentity: { subject: current.subject, phone: current.phone } };
  }
  next();
});
app.use("/api", refunds);
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  res.status(error instanceof PlatformError ? error.status : error?.name === "ZodError" ? 400 : 500)
    .json({ error: error instanceof PlatformError ? error.message : "Verification request failed" });
};
app.use(errors);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>((resolve) => server.once("listening", resolve));
const address = server.address();
assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api`;
const call = (path: string, method = "GET", body?: unknown, actor = "customer") => fetch(base + path, {
  method, headers: { "Content-Type": "application/json", "x-verification-persona": actor },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
async function json(path: string, method = "GET", body?: unknown, expected = 200, actor = "customer") {
  const response = await call(path, method, body, actor);
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, received ${response.status}`);
  return response.json() as Promise<Record<string, any>>;
}

const realFetch = globalThis.fetch.bind(globalThis);
let providerCalls = 0, fakeProviderFailure = false;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  if (!String(input).startsWith("https://api.razorpay.com/v1/")) return realFetch(input, init);
  providerCalls++;
  if (fakeProviderFailure) throw new Error("Synthetic provider timeout");
  const body = JSON.parse(String(init?.body ?? "{}"));
  return new Response(JSON.stringify({
    id: `rfnd_${randomUUID().replaceAll("-", "")}`,
    payment_id: "pay_verificationrefund",
    amount: body.amount,
    status: "pending",
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

try {
  for (const current of people) {
    await db.insert(platformUsers).values({
      id: current.id, authId: `${issuer}|${current.subject}`, displayName: `Refund ${current.key}`,
    });
    if (current.role) await db.insert(roleGrants).values({
      userId: current.id, role: current.role, scope: "*", grantedBy: current.id, reason: "Isolated refund verification",
    });
  }
  const treeId = randomUUID(), approvalId = randomUUID(), orderId = randomUUID();
  await db.insert(workflowRecords).values({
    id: treeId, module: "trees", title: "Refund verification tree", status: "listed", createdBy: person("finance").id,
    data: { treeCode: `REFUND-${schema}` },
  });
  await db.insert(adoptionApprovals).values({
    id: approvalId, recordId: treeId, sourceVersion: 1, kind: "trees", decision: "approve",
    reviewerId: person("finance").id, reason: "Isolated verification", snapshot: {},
  });
  const paymentId = "pay_verificationrefund";
  await db.insert(adoptionOrders).values({
    id: orderId, customerId: person("customer").id, treeId, approvalId, idempotencyKey: randomUUID(),
    state: "active", mode: "live", capacityBps: 10000, feePaise: 100000, taxPaise: 0,
    deliveryFeePaise: 0, totalPaise: 100000, fulfilment: "collection",
    customerName: "Refund verification customer", verifiedPhone: person("customer").phone,
    deliveryAddress: "", treeSnapshot: {}, agreement: { cancellationPolicy: "Verified test policy", durationMonths: 12 },
    expiresAt: new Date(Date.now() + 86400000), paymentId,
  });

  const orderPath = `/v1/adoption-orders/${orderId}/refund-requests`;
  const key = randomUUID();
  const body = { amountPaise: 50000, idempotencyKey: key, requestReason: "Request a partial refund for testing" };
  const requested = await json(orderPath, "POST", body, 201);
  const duplicate = await json(orderPath, "POST", body, 201);
  assert.equal(requested.id, duplicate.id);
  await json(orderPath, "POST", { ...body, idempotencyKey: randomUUID(), amountPaise: 60000 }, 409);
  await json(orderPath, "GET", undefined, 404, "other");
  await json("/v1/administration/adoption-refunds", "GET", undefined, 403, "customer");
  assert.equal((await json("/v1/administration/adoption-refunds", "GET", undefined, 200, "finance")).length, 1);
  console.log("PASS customer ownership, idempotent requests, amount caps and finance-only queue");

  await json(`/v1/administration/adoption-refunds/${requested.id}/decision`, "POST", {
    action: "approve", reason: "Approved after checking the saved terms",
  }, 403, "no-mfa");
  await json(`/v1/administration/adoption-refunds/${requested.id}/decision`, "POST", {
    action: "approve", reason: "Approved after checking the saved terms",
  }, 200, "finance");
  await json(`/v1/administration/adoption-refunds/${requested.id}/execute`, "POST", {}, 403, "finance");
  assert.equal(providerCalls, 0);
  const submitted = await json(`/v1/administration/adoption-refunds/${requested.id}/execute`, "POST", {}, 200, "finance-operator");
  assert.equal(submitted.status, "provider-pending");
  assert.equal(providerCalls, 1);
  await json(`/v1/administration/adoption-refunds/${requested.id}/execute`, "POST", {}, 409, "finance-operator");
  assert.equal(providerCalls, 1);
  console.log("PASS recent MFA, separate approval and one-time provider submission");

  const providerRefundId = submitted.providerRefundId as string;
  assert.match(providerRefundId, /^rfnd_/);
  assert.equal(await recordAdoptionRefundWebhook(providerRefundId, paymentId, 50000, "processed"), true);
  assert.equal(await recordAdoptionRefundWebhook(providerRefundId, paymentId, 50000, "processed"), true);
  const processed = await json(orderPath, "GET");
  assert.equal(processed[0].status, "processed");
  assert.equal(processed[0].providerRefundId, providerRefundId);
  console.log("PASS provider webhook processing and duplicate event reconciliation");

  const next = await json(orderPath, "POST", {
    amountPaise: 25000, idempotencyKey: randomUUID(), requestReason: "Request another partial refund",
  }, 201);
  await json(`/v1/administration/adoption-refunds/${next.id}/decision`, "POST", {
    action: "approve", reason: "Approved after checking remaining amount",
  }, 200, "finance");
  fakeProviderFailure = true;
  const uncertain = await json(`/v1/administration/adoption-refunds/${next.id}/execute`, "POST", {}, 202, "finance-operator");
  assert.equal(uncertain.status, "review-required");
  const callsAfterUncertain = providerCalls;
  await json(`/v1/administration/adoption-refunds/${next.id}/execute`, "POST", {}, 409, "finance-operator");
  assert.equal(providerCalls, callsAfterUncertain);
  const reconciled = await json(`/v1/administration/adoption-refunds/${next.id}/reconcile`, "POST", {
    action: "confirmed-not-created", reason: "Verified in the provider dashboard that no refund exists",
  }, 200, "finance");
  assert.equal(reconciled.status, "approved");
  fakeProviderFailure = false;
  const retryAfterReview = await json(`/v1/administration/adoption-refunds/${next.id}/execute`, "POST", {}, 200, "finance-operator");
  assert.equal(retryAfterReview.status, "provider-pending");
  assert.equal(providerCalls, callsAfterUncertain + 1);
  const [saved] = await db.select().from(adoptionRefundRequests).where(eq(adoptionRefundRequests.id, next.id));
  assert.equal(saved.status, "provider-pending");
  console.log("PASS uncertain provider outcomes require manual reconciliation before one explicit retry");

  const financeActor: Actor = {
    id: person("finance").id, authId: `${issuer}|${person("finance").subject}`,
    displayName: "Refund finance verifier", profile: {}, recentMfa: true,
    grants: [{ role: "finance", scope: "*" }],
  };
  const liveReport = await operationsReport(financeActor, { mode: "live" });
  const metric = (key: string) => liveReport.metrics.find((item) => item.key === key)?.value;
  assert.equal(metric("refund-requests"), 2);
  assert.equal(metric("refunds-awaiting-action"), 1);
  assert.equal(metric("refunds-confirmed"), 1);
  assert.equal(metric("refunds-confirmed-paise"), 50000);
  assert.match(reportCSV(liveReport), /Provider-confirmed refund amount/);
  const testReport = await operationsReport(financeActor, { mode: "test" });
  assert.equal(testReport.metrics.some((item) => item.key.startsWith("refund")), false);
  assert(testReport.limitations.some((item) => item.includes("Refund KPIs are omitted")));
  console.log("PASS finance reports separate live refunds, current review queue and provider-confirmed amount");
} finally {
  globalThis.fetch = realFetch;
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
