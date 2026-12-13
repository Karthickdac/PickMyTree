import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import {
  adoptionApprovals, adoptionOrders, auditEvents, db, platformUsers, pool, roleGrants,
  salesAgents, salesCommissionLedger, salesOrderAttributions, workflowRecords,
} from "@workspace/db";
import { applyCapturedPayment } from "../src/lib/platform/adoption-orders";
import { PlatformError } from "../src/lib/platform/errors";
import { recordSalesCommissionRefund } from "../src/lib/platform/team-sales-refunds";
import teamSales from "../src/routes/team-sales";

const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const tableNames = await admin.query<{ tablename: string }>(
  "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'",
);
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of tableNames.rows) {
  await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
}
pool.options.options = `${pool.options.options ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);

const issuer = "https://verification.invalid/";
const people = [
  { key: "admin", role: "super-administrator", mfa: true },
  { key: "head", role: "", mfa: true },
  { key: "agent", role: "", mfa: true },
  { key: "other", role: "", mfa: true },
  { key: "finance", role: "finance", mfa: true },
  { key: "no-mfa", role: "super-administrator", mfa: false },
].map((person) => ({
  ...person, id: randomUUID(), subject: `sms|${schema}-${person.key}`,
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
app.use("/api", teamSales);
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
const call = (path: string, method = "GET", body?: unknown, actor = "admin") => fetch(base + path, {
  method,
  headers: { "Content-Type": "application/json", "x-verification-persona": actor },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
async function json(path: string, method = "GET", body?: unknown, expected = 200, actor = "admin") {
  const response = await call(path, method, body, actor);
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, received ${response.status}`);
  return response.json() as Promise<Record<string, any>>;
}

try {
  for (const current of people) {
    await db.insert(platformUsers).values({
      id: current.id, authId: `${issuer}|${current.subject}`, displayName: `Verification ${current.key}`,
    });
    if (current.role) await db.insert(roleGrants).values({
      userId: current.id, role: current.role, scope: "*", grantedBy: current.id, reason: "Isolated sales verification",
    });
  }

  const team = await json("/v1/sales/teams", "POST", {
    name: `Verification ${schema}`, teamHeadId: person("head").id, commissionRateBps: 500,
    reason: "Automated isolated sales verification",
  }, 201);
  assert.equal(team.commissionRateBps, 500);
  assert.equal((await json("/v1/sales/dashboard", "GET", undefined, 200, "head")).role, "team-head");
  await json("/v1/sales/teams", "POST", {
    name: "No MFA", teamHeadId: person("agent").id, commissionRateBps: 500,
    reason: "This should be blocked without second factor",
  }, 403, "no-mfa");
  console.log("PASS Team Head creation requires privileged MFA and assigns scoped access");

  const invite = await json(`/v1/sales/teams/${team.id}/agent-invites`, "POST", {
    shareBps: 4000, reason: "Invite a new authenticated Agent",
  }, 201, "head");
  const inviteToken = new URL(invite.inviteUrl, "https://verification.invalid").searchParams.get("invite");
  assert(inviteToken);
  const agent = await json("/v1/sales/agent-invites/claim", "POST", { token: inviteToken }, 200, "agent");
  await json("/v1/sales/agent-invites/claim", "POST", { token: inviteToken }, 410, "other");
  const dashboard = await json("/v1/sales/dashboard", "GET", undefined, 200, "agent");
  assert.equal(dashboard.role, "sales-agent");
  assert.equal(dashboard.teams.length, 1);
  assert.equal(dashboard.teams[0].agents.length, 1);
  await json(`/v1/sales/teams/${team.id}`, "PATCH", {
    commissionRateBps: 900, status: "active", reason: "Team Head cannot set company commission",
  }, 403, "head");
  await json(`/v1/sales/agents/${agent.id}`, "PATCH", {
    shareBps: 2500, status: "active", reason: "Adjust share within approved team pool",
  }, 200, "head");
  console.log("PASS Team Heads manage only their agents; commission rates stay Super Admin controlled");

  await json("/v1/administration/sales-settings", "PATCH", {
    minimumWithdrawalPaise: 10000, availabilityDays: 7, reason: "Configure manual withdrawal controls",
  }, 200, "admin");

  const treeId = randomUUID(), approvalId = randomUUID(), orderId = randomUUID();
  const providerPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const now = new Date();
  await db.insert(workflowRecords).values({
    id: treeId, module: "trees", title: "Verification tree", status: "listed", createdBy: person("admin").id,
    data: { treeCode: `VERIFY-${schema}` },
  });
  await db.insert(adoptionApprovals).values({
    id: approvalId, recordId: treeId, sourceVersion: 1, kind: "trees", decision: "approve",
    reviewerId: person("admin").id, reason: "Automated verification only", snapshot: {},
  });
  const providerOrderId = `order_${randomUUID().replaceAll("-", "")}`;
  const [order] = await db.insert(adoptionOrders).values({
    id: orderId, customerId: person("head").id, treeId, approvalId, idempotencyKey: randomUUID(),
    state: "payment-pending", mode: "live", capacityBps: 10000, feePaise: 100000, taxPaise: 0,
    deliveryFeePaise: 0, totalPaise: 100000, fulfilment: "collection",
    customerName: "Automated verification", verifiedPhone: person("head").phone,
    deliveryAddress: "", treeSnapshot: {}, agreement: { durationMonths: 12 },
    expiresAt: new Date(now.valueOf() + 86400000), providerOrderId,
  }).returning();
  const [membership] = await db.select().from(salesAgents).where(eq(salesAgents.id, agent.id));
  await db.insert(salesOrderAttributions).values({
    orderId, teamId: team.id, agentId: agent.id, commissionRateBps: 500, agentShareBps: 4000,
  });
  await applyCapturedPayment(order!, {
    id: providerPaymentId, order_id: providerOrderId, amount: 100000, currency: "INR",
    status: "captured", captured: true, created_at: Math.floor(now.valueOf() / 1000),
  });
  const testOrderId = randomUUID(), testPaymentId = `pay_${randomUUID().replaceAll("-", "")}`;
  const testProviderOrderId = `order_${randomUUID().replaceAll("-", "")}`;
  const [testOrder] = await db.insert(adoptionOrders).values({
    id: testOrderId, customerId: person("head").id, treeId, approvalId, idempotencyKey: randomUUID(),
    state: "payment-pending", mode: "test", capacityBps: 10000, feePaise: 100000, taxPaise: 0,
    deliveryFeePaise: 0, totalPaise: 100000, fulfilment: "collection",
    customerName: "Automated test-mode verification", verifiedPhone: person("head").phone,
    deliveryAddress: "", treeSnapshot: {}, agreement: { durationMonths: 12 },
    expiresAt: new Date(now.valueOf() + 86400000), providerOrderId: testProviderOrderId,
  }).returning();
  await db.insert(salesOrderAttributions).values({
    orderId: testOrderId, teamId: team.id, agentId: agent.id, commissionRateBps: 500, agentShareBps: 4000,
  });
  await applyCapturedPayment(testOrder!, {
    id: testPaymentId, order_id: testProviderOrderId, amount: 100000, currency: "INR",
    status: "captured", captured: true, created_at: Math.floor(now.valueOf() / 1000),
  });
  const paidCommissions = await db.select().from(salesCommissionLedger).where(eq(salesCommissionLedger.orderId, orderId));
  assert.equal(paidCommissions.length, 2);
  const testCommissions = await db.select().from(salesCommissionLedger).where(eq(salesCommissionLedger.orderId, testOrderId));
  assert.equal(testCommissions.length, 0);
  const refundId = `rfnd_${randomUUID().replaceAll("-", "")}`;
  const refund = await recordSalesCommissionRefund(refundId, providerPaymentId, 50000);
  assert.deepEqual(refund, { recorded: true, headDelta: 1500, agentDelta: 1000 });
  const duplicateRefund = await recordSalesCommissionRefund(refundId, providerPaymentId, 50000);
  assert.deepEqual(duplicateRefund, { recorded: false });
  const commission = await json("/v1/sales/commission", "GET", undefined, 200, "agent");
  assert.equal(commission.earnedPaise, 2000);
  assert.equal(commission.availablePaise, -1000);
  console.log("PASS Commission snapshots, partial refunds and lifetime ledger totals remain consistent");

  const withdrawal = await json("/v1/sales/withdrawals", "POST", {
    amountPaise: 1000, idempotencyKey: randomUUID(), requestReason: "Below the configured minimum",
  }, 409, "agent");
  assert(withdrawal.error);
  await db.insert(salesCommissionLedger).values({
    teamId: team.id, userId: membership.userId, orderId, kind: "earned", amountPaise: 20000,
    availableAt: new Date(now.valueOf() - 86400000), sourceKey: "verification:agent:addition", reason: "Verified matured commission",
  });
  const requestBody = { amountPaise: 10000, idempotencyKey: randomUUID(), requestReason: "Request the minimum payout" };
  const request = await json("/v1/sales/withdrawals", "POST", requestBody, 201, "agent");
  const financeList = await json("/v1/administration/sales-withdrawals", "GET", undefined, 200, "finance");
  assert(financeList.some((item: any) => item.id === request.id));
  await json(`/v1/administration/sales-withdrawals/${request.id}/decision`, "POST", {
    action: "approve", reason: "Approved after reviewing the request",
  }, 200, "finance");
  await json(`/v1/administration/sales-withdrawals/${request.id}/decision`, "POST", {
    action: "paid", reason: "Manual payout completed in test", payoutReference: `VERIFY-${schema}`,
  }, 200, "finance");
  const finalCommission = await json("/v1/sales/commission", "GET", undefined, 200, "agent");
  assert.equal(finalCommission.paidPaise, 10000);
  assert.equal(finalCommission.availablePaise, 9000);
  console.log("PASS Minimum payout, finance review, manual payout record and balance reservation work");

  await assert.doesNotReject(async () => {
    const teamRows = await db.select().from(salesOrderAttributions).where(and(eq(salesOrderAttributions.orderId, orderId), eq(salesOrderAttributions.teamId, team.id)));
    assert.equal(teamRows.length, 1);
  });
  console.log("4 isolated sales verification groups passed.");
} finally {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
