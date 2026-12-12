import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { and, eq, count } from "drizzle-orm";
import { db, pool, platformUsers, roleGrants, workflowRecords, supportMessages, supportCases, customerNotifications, auditEvents, adoptionOrders, adoptionApprovals } from "@workspace/db";
import service from "../src/routes/customer-service";
import access from "../src/routes/access-management";
import account from "../src/routes/platform-account";
import workspace from "../src/routes/platform-workspace";
import passports from "../src/routes/passport";
import reports from "../src/routes/operations-reports";
import { PlatformError } from "../src/lib/platform/errors";
import { escalateOverdueCases } from "../src/lib/platform/support";

// Isolated private-schema API harness. No app authentication bypass, external
// messaging, gateway calls or real customer/catalogue changes are involved.
const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const names = await admin.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'");
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of names.rows) await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
pool.options.options = `${pool.options.options ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);
const people = [
  { key: "owner", role: "super-administrator", mfa: true },
  { key: "admin", role: "administrator", mfa: true },
  { key: "support", role: "support", mfa: true },
  { key: "no-mfa", role: "super-administrator", mfa: false },
  { key: "customer", role: "customer", mfa: false },
  { key: "other", role: "customer", mfa: false },
  { key: "worker", role: "farm-worker", mfa: true },
].map((p, i) => ({ ...p, id: randomUUID(), subject: `sms|isolated-${schema}-${i}`, phone: `+91900000200${i}` }));
const person = (key: string) => people.find(p => p.key === key)!;
const app = express(); app.use(express.json());
app.use((req, _res, next) => {
  const p = people.find(p => p.key === req.get("x-isolated-persona"));
  if (p) {
    req.oidc = { isAuthenticated: () => true, user: { sub: p.subject }, idTokenClaims: {
      iss: "https://verification.invalid/", sub: p.subject, amr: p.mfa ? ["sms", "mfa"] : ["sms"], auth_time: Math.floor(Date.now() / 1000),
    } } as never;
    req.patSession = { mobileIdentity: { subject: p.subject, phone: p.phone } };
  }
  next();
});
app.use("/api", service, access, account, workspace, passports, reports);
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (!(error instanceof PlatformError) && error?.name !== "ZodError") console.error(error);
  res.status(error instanceof PlatformError ? error.status : error?.name === "ZodError" ? 400 : 500).json({ error: error instanceof PlatformError ? error.message : "Invalid request" });
};
app.use(errors);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address(); assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api`;
async function request(path: string, method = "GET", body?: unknown, expected = 200, who = "customer"): Promise<any> {
  const response = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "x-isolated-persona": who }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, received ${response.status}: ${JSON.stringify(result)}`);
  return result;
}
try {
  for (const p of people) {
    await db.insert(platformUsers).values({ id: p.id, authId: `https://verification.invalid/|${p.subject}`, displayName: p.key, profile: { language: "en", phone: p.phone } });
    if (p.role !== "customer") await db.insert(roleGrants).values({ userId: p.id, role: p.role, scope: "*", grantedBy: p.id, reason: "Private API verification" });
  }
  await request("/v1/support/cases", "GET", undefined, 401, "");
  const input = { requestId: randomUUID(), title: "Harvest delivery enquiry", category: "delivery", severity: "normal", description: "Please confirm my delivery arrangements." };
  const created = await request("/v1/support/cases", "POST", input, 201);
  const id = created.record.id;
  assert.equal((await request("/v1/support/cases", "POST", input, 201)).record.id, id);
  await request("/v1/support/cases", "POST", { ...input, title: "Different subject" }, 409);
  assert.equal((await request("/v1/support/cases")).total, 1);
  assert.equal((await request("/v1/support/cases", "GET", undefined, 200, "other")).total, 0);
  await request(`/v1/support/cases/${id}`, "GET", undefined, 404, "other");
  await request("/v1/support/cases?view=queue", "GET", undefined, 403);
  assert.equal((await request("/v1/support/cases?view=queue", "GET", undefined, 200, "support")).total, 1);
  assert.equal((await request("/v1/support/cases", "GET", undefined, 200, "support")).total, 0);
  await request("/v1/workspace/tickets/records", "POST", { title: "Bypass", data: {} }, 409);
  await request(`/v1/workspace/tickets/records/${id}`, "PATCH", { version: 1, status: "resolved", reason: "Bypass attempt" }, 409);
  console.log("PASS persistent case creation, idempotency, own/queue separation, IDOR and generic-workspace bypass denial");

  const message = { body: "Can you provide an update?", audience: "customer", requestId: randomUUID() };
  await request(`/v1/support/cases/${id}/messages`, "POST", message, 201);
  await request(`/v1/support/cases/${id}/messages`, "POST", message, 201);
  await request(`/v1/support/cases/${id}/messages`, "POST", { ...message, body: "Changed message" }, 409);
  await request(`/v1/support/cases/${id}/messages`, "POST", { ...message, audience: "internal", requestId: randomUUID() }, 403);
  await request(`/v1/support/cases/${id}/messages`, "POST", { body: "Private staff note", audience: "internal", requestId: randomUUID() }, 201, "support");
  await request(`/v1/support/cases/${id}/messages`, "POST", { body: "Staff reply", audience: "customer", requestId: randomUUID() }, 403, "no-mfa");
  const replied = await request(`/v1/support/cases/${id}/messages`, "POST", { body: "We are checking the delivery details.", audience: "customer", requestId: randomUUID() }, 201, "support");
  assert(replied.firstResponseAt); assert.equal(replied.messages.length, 3);
  const customerView = await request(`/v1/support/cases/${id}`);
  assert.equal(customerView.messages.length, 2); assert(!JSON.stringify(customerView).includes("Private staff note"));
  assert.equal(customerView.ownerId, null);
  assert.equal((await db.select({ n: count() }).from(supportMessages).where(eq(supportMessages.ticketId, id)))[0]!.n, 3);
  console.log("PASS append-only thread retries, customer/internal isolation, staff MFA and actual first-response timestamps");

  await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Unauthorized change", status: "resolved", resolution: "Customer cannot resolve a case" }, 403);
  await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Assign invalid staff", ownerId: person("worker").id }, 400, "support");
  const moved = await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Support begins investigation", status: "in-progress", ownerId: person("support").id }, 200, "support");
  assert.equal(moved.ownerId, person("support").id);
  await request(`/v1/support/cases/${id}`, "PATCH", { version: 1, reason: "Stale version edit", status: "escalated" }, 409, "support");
  await request(`/v1/support/cases/${id}`, "PATCH", { version: 2, reason: "Incomplete resolution", status: "resolved" }, 400, "support");
  const resolved = await request(`/v1/support/cases/${id}`, "PATCH", { version: 2, reason: "Delivery details provided", status: "resolved", resolution: "Delivery details were confirmed in the case reply." }, 200, "support");
  assert(resolved.resolvedAt);
  const rated = await request(`/v1/support/cases/${id}`, "PATCH", { version: 3, reason: "Customer satisfaction feedback", rating: 4, feedback: "Helpful response" });
  assert.equal(rated.rating, 4);
  const reopened = await request(`/v1/support/cases/${id}`, "PATCH", { version: 4, reason: "Delivery question remains", status: "reopened" });
  assert.equal(reopened.rating, null); assert.equal(reopened.resolvedAt, null); assert.equal(reopened.firstResponseAt, null);
  await db.update(supportCases).set({ responseDueAt: new Date(Date.now() - 1000) }).where(eq(supportCases.ticketId, id));
  await escalateOverdueCases(); await escalateOverdueCases();
  assert.equal((await request(`/v1/support/cases/${id}`)).record.status, "escalated");
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(and(eq(auditEvents.recordId, id), eq(auditEvents.action, "support-target-escalated"))))[0]!.n, 1);
  console.log("PASS case ownership, state machine, conflict protection, resolution, satisfaction, reopening and deduplicated overdue escalation");

  const inbox = await request("/v1/me/notifications");
  assert(inbox.unread >= 4);
  const first = inbox.items[0];
  await request("/v1/me/notifications/read", "POST", { ids: [first.id] }, 200, "other");
  assert.equal((await request("/v1/me/notifications")).unread, inbox.unread);
  await request("/v1/me/notifications/read", "POST", { ids: [first.id] });
  const readAt = (await request("/v1/me/notifications")).items.find((n: any) => n.id === first.id).readAt;
  await request("/v1/me/notifications/read", "POST", { ids: [first.id] });
  assert.equal((await request("/v1/me/notifications")).items.find((n: any) => n.id === first.id).readAt, readAt);
  await request("/v1/me/profile", "PATCH", { language: "ta", phone: person("customer").phone });
  const tamil = await request("/v1/me/notifications"); assert.notEqual(tamil.items[0].title, first.title);
  assert.equal((await request("/v1/me/dashboard")).notifications.length, inbox.items.length);
  await request("/v1/me/profile", "PATCH", { phone: "+919999999999" }, 400);
  console.log("PASS transactional notifications, private read selection, stable read timestamps, Tamil rendering and verified-phone protection");

  const exportResponse = await fetch(base + "/v1/me/export", { headers: { "x-isolated-persona": "customer" } });
  assert.equal(exportResponse.status, 200);
  assert.match(exportResponse.headers.get("content-disposition") ?? "", /attachment; filename="Pick-My-Tree-data-/);
  assert.equal(exportResponse.headers.get("cache-control"), "private, no-store");
  const myDataExport = await exportResponse.json();
  assert.equal(myDataExport.data.account.profile.phone, person("customer").phone);
  assert(myDataExport.scope.includes("Your customer-visible support messages; internal staff notes are excluded"));
  const exportedSupport = myDataExport.data.supportThreads.find((thread: any) => thread.id === id);
  assert(exportedSupport?.messages.some((item: any) => item.body === "Can you provide an update?"));
  assert(!JSON.stringify(myDataExport).includes("Private staff note"));
  assert(!JSON.stringify(myDataExport).includes("authId"));
  const otherExport = await request("/v1/me/export", "GET", undefined, 200, "other");
  assert(!JSON.stringify(otherExport).includes(id));
  console.log("PASS private data export, owned support history, internal-note exclusion and cross-customer isolation");

  await request("/v1/administration/users", "GET", undefined, 403);
  await request("/v1/administration/users", "GET", undefined, 403, "support");
  assert(!(JSON.stringify(await request("/v1/administration/users", "GET", undefined, 200, "admin"))).includes("authId"));
  const grant = { userId: person("other").id, role: "support", scope: "*", action: "grant", reason: "Approved support staff appointment" };
  await request("/v1/administration/grants", "POST", grant, 403, "admin");
  await request("/v1/administration/grants", "POST", grant, 403, "no-mfa");
  await request("/v1/administration/grants", "POST", { ...grant, userId: person("owner").id }, 409, "owner");
  await request("/v1/administration/grants", "POST", { ...grant, scope: randomUUID() }, 400, "owner");
  await request("/v1/administration/grants", "POST", grant, 200, "owner");
  await request("/v1/administration/grants", "POST", grant, 200, "owner");
  assert.equal((await request("/v1/administration/audit", "GET", undefined, 200, "owner")).total, 1);
  await request("/v1/support/cases?view=queue", "GET", undefined, 200, "other");
  await request("/v1/administration/grants", "POST", { ...grant, action: "revoke" }, 200, "owner");
  await request("/v1/support/cases?view=queue", "GET", undefined, 403, "other");
  assert.equal((await request("/v1/administration/audit", "GET", undefined, 200, "owner")).total, 2);
  console.log("PASS Super Admin-only grants, real MFA enforcement, self-change denial, grant idempotency, immediate revocation and access audit");
  const farmId = randomUUID(), treeId = randomUUID(), offerId = randomUUID(), orderId = randomUUID();
  const today = new Date().toISOString().slice(0, 10), tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await db.insert(workflowRecords).values([
    { id: farmId, module: "farms", title: "Private verification farm", status: "listed",
      data: { district: "Dindigul", emergencyContact: "Must not appear", latitude: 10.123456 } },
    { id: treeId, module: "trees", title: "Private verification Mango", farmId, status: "listed", data: {
      treeCode: "PRIVATE-001", species: "Mango", variety: "Neelum", zone: "A", age: "6 years", description: "Private verified fixture",
      condition: "Recorded fixture", latitude: 10.987654, longitude: 78.123456, imageIds: [],
    } },
  ]);
  await db.insert(adoptionApprovals).values({ id: offerId, recordId: treeId, kind: "trees", decision: "approve", sourceVersion: 1,
    reviewerId: person("admin").id, reason: "Isolated fixture, never a public inspection", evidenceReference: "Private evidence reference must not appear",
    validUntil: tomorrow, snapshot: { inspectedOn: today, qualification: "Not shared" } });
  const agreement = { id: offerId, schemeId: randomUUID(), name: "Private harvest agreement", version: 1, feePaise: 988800, taxBps: 0,
    deliveryFeePaise: 0, durationMonths: 12, benefit: "10 kg during the agreed term", fulfilmentMethods: ["pickup"], deliveryRegions: "",
    fulfilmentPolicy: "Pickup", risks: "Yield varies", shortfallPolicy: "Recorded in the accepted agreement", cancellationPolicy: "As agreed",
    terms: "Private immutable accepted agreement", agreementVersion: "private-1", inclusions: "Agreed harvest", exclusions: "Other benefits" };
  await db.insert(adoptionOrders).values({ id: orderId, customerId: person("customer").id, treeId, approvalId: offerId,
    idempotencyKey: randomUUID(), state: "active", mode: "test", capacityBps: 2500, feePaise: 988800, taxPaise: 0,
    deliveryFeePaise: 0, totalPaise: 988800, fulfilment: "pickup", customerName: "Private verification customer", verifiedPhone: person("customer").phone,
    treeSnapshot: { name: "Accepted tree name", treeCode: "PRIVATE-001", farmId }, agreement, paymentId: "pay_PrivateFixture",
    expiresAt: new Date(Date.now() + 600000), activatedAt: new Date(Date.now() - 60000), endsAt: new Date(Date.now() + 86400000) });
  const passport = await request(`/v1/me/adoptions/${orderId}/passport`);
  assert.equal(passport.verified, true); assert.equal(passport.tree.treeCode, "PRIVATE-001");
  assert.equal(passport.adoption.agreement.name, agreement.name);
  assert(!JSON.stringify(passport).includes("10.987654")); assert(!JSON.stringify(passport).includes("78.123456"));
  assert(!JSON.stringify(passport).includes("Private evidence reference")); assert(!JSON.stringify(passport).includes("Must not appear"));
  await request(`/v1/me/adoptions/${orderId}/passport`, "GET", undefined, 404, "other");
  await request(`/v1/me/adoptions/${orderId}/passport`, "GET", undefined, 404, "owner");
  await db.update(workflowRecords).set({ status: "suspended", version: 2 }).where(eq(workflowRecords.id, treeId));
  const suspended = await request(`/v1/me/adoptions/${orderId}/passport`);
  assert.equal(suspended.tree.status, "suspended"); assert.equal(suspended.verified, false);
  console.log("PASS owned Passport, immutable agreement, suspended identity access and masked private farm/GPS/inspection references");

  await request("/v1/operations/report", "GET", undefined, 403);
  await request("/v1/operations/report", "GET", undefined, 403, "worker");
  const live = await request("/v1/operations/report?mode=live", "GET", undefined, 200, "owner");
  const nonlive = await request("/v1/operations/report?mode=test", "GET", undefined, 200, "owner");
  assert.equal(live.metrics.find((m: any) => m.key === "captured").value, 0);
  assert.equal(nonlive.metrics.find((m: any) => m.key === "captured").value, 988800);
  const supportReport = await request("/v1/operations/report?mode=test", "GET", undefined, 200, "support");
  assert(!supportReport.metrics.some((m: any) => m.group === "Commerce"));
  await request("/v1/operations/report?from=2026-02-30", "GET", undefined, 400, "owner");
  await request("/v1/operations/report?from=2027-01-01&to=2026-01-01", "GET", undefined, 400, "owner");
  await request("/v1/operations/report", "POST", { mode: "test", reason: "Verify report export" }, 403, "no-mfa");
  const exported = await request("/v1/operations/report", "POST", { mode: "test", reason: "Verify report export" }, 200, "owner");
  assert(exported.filename.endsWith(".csv")); assert(exported.csv.includes("Verified captured collections"));
  assert(!exported.csv.includes(person("customer").phone));
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(eq(auditEvents.action, "operations-report-exported")))[0]!.n, 1);
  console.log("PASS permission-scoped reporting, live/non-live separation, paise totals, date validation, MFA and audited contact-free CSV export");
  await db.update(adoptionOrders).set({ state: "reserved" }).where(eq(adoptionOrders.id, orderId));
  await request(`/v1/me/adoptions/${orderId}/passport`, "GET", undefined, 409);
  console.log("Eight customer-service and reporting verification groups passed. No live messages, payments or public data changes occurred.");
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
  await pool.end();
}
