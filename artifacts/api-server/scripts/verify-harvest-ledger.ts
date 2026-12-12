import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import { and, count, eq } from "drizzle-orm";
import { db, pool, auditEvents, harvestLots, harvestLotRevisions, harvestLotReviews, platformUsers, roleGrants, workflowRecords } from "@workspace/db";
import harvest from "../src/routes/harvest-ledger";
import workspace from "../src/routes/platform-workspace";
import { PlatformError } from "../src/lib/platform/errors";

// Isolated-schema ledger checks. Nothing is written to the public catalogue,
// live payment ledger or customer harvest entitlements.
const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const priorOptions = pool.options.options;
const tables = await admin.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'");
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of tables.rows) await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
pool.options.options = `${priorOptions ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);

const farmId = randomUUID(), otherFarmId = randomUUID(), treeId = randomUUID(), otherTreeId = randomUUID();
const people = [
  { key: "operator", role: "harvest-operator", scope: farmId, mfa: true },
  { key: "manager", role: "farm-manager", scope: farmId, mfa: true },
  { key: "second-manager", role: "farm-manager", scope: farmId, mfa: true },
  { key: "no-mfa", role: "farm-manager", scope: farmId, mfa: false },
  { key: "other-farm", role: "harvest-operator", scope: otherFarmId, mfa: true },
  { key: "customer", role: "customer", scope: "", mfa: false },
].map((person, index) => ({ ...person, id: randomUUID(), subject: `sms|harvest-${schema}-${index}`, phone: `+91900000300${index}` }));
const person = (key: string) => people.find(item => item.key === key)!;

const app = express();
app.use(express.json());
app.use((req, _res, next) => {
  const current = people.find(item => item.key === req.get("x-isolated-persona"));
  if (current) {
    req.oidc = { isAuthenticated: () => true, user: { sub: current.subject }, idTokenClaims: {
      iss: "https://verification.invalid/", sub: current.subject,
      amr: current.mfa ? ["sms", "mfa"] : ["sms"], auth_time: Math.floor(Date.now() / 1000),
    } } as never;
    req.patSession = { mobileIdentity: { subject: current.subject, phone: current.phone } };
  }
  next();
});
app.use("/api", harvest, workspace);
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (!(error instanceof PlatformError) && error?.name !== "ZodError") console.error(error);
  res.status(error instanceof PlatformError ? error.status : error?.name === "ZodError" ? 400 : 500)
    .json({ error: error instanceof PlatformError ? error.message : "Invalid request" });
};
app.use(errors);
const server = app.listen(0, "127.0.0.1");
await new Promise<void>(resolve => server.once("listening", resolve));
const address = server.address(); assert(address && typeof address !== "string");
const base = `http://127.0.0.1:${address.port}/api`;

async function request(path: string, method = "GET", body?: unknown, expected = 200, who = "operator"): Promise<any> {
  const response = await fetch(base + path, {
    method, headers: { "Content-Type": "application/json", "x-isolated-persona": who },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, got ${response.status}: ${JSON.stringify(result)}`);
  return result;
}

function measurement(overrides: Record<string, unknown> = {}) {
  return {
    grossGrams: 10000, rejectedGrams: 1000, retainedGrams: 9000,
    measurementMethod: "calibrated-scale", methodReference: "Scale bay 2",
    calibrationReference: "CAL-2026-02", evidenceReference: "WEIGH-TICKET-118",
    gradeBreakdown: [{ grade: "A", grams: 7000 }, { grade: "B", grams: 2000 }],
    lossBreakdown: [{ category: "Blemished", grams: 600, reason: "Fruit had visible bruising." },
      { category: "Field loss", grams: 400, reason: "Fruit was damaged during collection." }],
    ...overrides,
  };
}
function lotInput(lotCode = "LOT-001", overrides: Record<string, unknown> = {}) {
  return {
    farmId, treeId, lotCode, season: "2026-main", harvestDate: "2026-03-15",
    measurement: measurement(), ...overrides,
  };
}

try {
  for (const item of people) {
    await db.insert(platformUsers).values({
      id: item.id, authId: `https://verification.invalid/|${item.subject}`, displayName: item.key, profile: { language: "en" },
    });
    if (item.role !== "customer") await db.insert(roleGrants).values({
      userId: item.id, role: item.role, scope: item.scope, grantedBy: item.id, reason: "Isolated harvest ledger verification",
    });
  }
  await db.insert(workflowRecords).values([
    { id: farmId, module: "farms", title: "Assigned orchard", status: "listed", data: {} },
    { id: treeId, module: "trees", farmId, title: "Mango tree 1", status: "available", data: { treeCode: "PAT-MAN-001" } },
    { id: otherFarmId, module: "farms", title: "Other orchard", status: "listed", data: {} },
    { id: otherTreeId, module: "trees", farmId: otherFarmId, title: "Mango tree 2", status: "available", data: { treeCode: "PAT-MAN-002" } },
  ]);
  await request("/v1/harvest/lots", "GET", undefined, 401, "");
  const lookups = await request("/v1/harvest/lookups");
  assert.equal(lookups.farms.length, 1); assert.equal(lookups.farms[0].id, farmId);
  assert.equal(lookups.canCreate, true); assert.equal(lookups.canReview, false);
  await request("/v1/harvest/lots", "POST", lotInput("NO-MFA"), 403, "no-mfa");
  await request("/v1/harvest/lots", "POST", lotInput("BAD-SUM", { measurement: measurement({ retainedGrams: 8000 }) }), 400);
  await request("/v1/harvest/lots", "POST", lotInput("FUTURE", { harvestDate: "2027-01-01" }), 400);
  await request("/v1/harvest/lots", "POST", lotInput("OTHER-TREE", { treeId: otherTreeId }), 400);

  const created = await request("/v1/harvest/lots", "POST", lotInput(), 201);
  const id = created.item.id;
  assert.equal(created.item.state, "draft"); assert.equal(created.item.currentRevision, 1);
  await request("/v1/harvest/lots", "POST", lotInput(), 409);
  const page = await request("/v1/harvest/lots?farmId=" + farmId);
  assert.equal(page.total, 1); assert.equal(page.items[0].measurement.retainedGrams, 9000);
  await request(`/v1/harvest/lots/${id}`, "GET", undefined, 404, "other-farm");
  await request("/v1/workspace/harvest/records", "POST", { title: "Bypass", data: {} }, 409);

  await request(`/v1/harvest/lots/${id}/submit`, "POST", { revision: 1, reason: "Measurement recorded for review." });
  await request(`/v1/harvest/lots/${id}/review`, "POST", { revision: 1, decision: "verified", reason: "Checked scale ticket and grade totals." }, 403, "operator");
  await request(`/v1/harvest/lots/${id}/review`, "POST", { revision: 1, decision: "verified", reason: "Checked scale ticket and grade totals." }, 403, "no-mfa");
  await request(`/v1/harvest/lots/${id}/review`, "POST", { revision: 1, decision: "verified", reason: "Checked scale ticket and grade totals." }, 200, "manager");
  let summary = await request(`/v1/harvest/summary?treeId=${treeId}&season=2026-main`);
  assert.equal(summary.verifiedLotCount, 1); assert.equal(summary.grossGrams, 10000);
  assert.equal(summary.rejectedGrams, 1000); assert.equal(summary.retainedGrams, 9000);
  assert.deepEqual(summary.gradeBreakdown, [{ grade: "A", grams: 7000 }, { grade: "B", grams: 2000 }]);
  console.log("PASS scoped measured capture, exact grade/loss balances, MFA, independent review, and verified-only reconciliation");

  const correction = { revision: 1, reason: "Verified against the corrected weigh ticket.", measurement: measurement({
    grossGrams: 12000, rejectedGrams: 1000, retainedGrams: 11000,
    gradeBreakdown: [{ grade: "A", grams: 8000 }, { grade: "B", grams: 3000 }],
  }) };
  const corrected = await request(`/v1/harvest/lots/${id}/corrections`, "POST", correction, 201);
  assert.equal(corrected.item.currentRevision, 2); assert.equal(corrected.item.state, "draft");
  assert.equal(corrected.item.revisions.length, 2); assert.equal(corrected.item.reviews[0].sequence, 1);
  summary = await request(`/v1/harvest/summary?treeId=${treeId}&season=2026-main`);
  assert.equal(summary.verifiedLotCount, 0); assert.equal(summary.grossGrams, 0);
  await request(`/v1/harvest/lots/${id}/submit`, "POST", { revision: 1, reason: "Stale revision must fail." }, 409);
  await request(`/v1/harvest/lots/${id}/submit`, "POST", { revision: 2, reason: "Corrected measurement ready for review." });
  await request(`/v1/harvest/lots/${id}/review`, "POST", { revision: 2, decision: "verified", reason: "Rechecked the corrected ticket and grade sums." }, 200, "manager");
  summary = await request(`/v1/harvest/summary?treeId=${treeId}&season=2026-main`);
  assert.equal(summary.verifiedLotCount, 1); assert.equal(summary.grossGrams, 12000);
  assert.equal(summary.retainedGrams, 11000);
  const detail = await request(`/v1/harvest/lots/${id}`);
  assert.equal(detail.item.reviews[1].sequence, 2); assert.equal(detail.item.reviews[1].revision, 2);
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(and(eq(auditEvents.recordId, id), eq(auditEvents.module, "harvest-lots"))))[0]!.n, 6);
  assert.equal((await db.select({ n: count() }).from(harvestLotRevisions).where(eq(harvestLotRevisions.lotId, id)))[0]!.n, 2);
  assert.equal((await db.select({ n: count() }).from(harvestLotReviews).where(eq(harvestLotReviews.lotId, id)))[0]!.n, 2);
  assert.equal((await db.select({ n: count() }).from(harvestLots).where(eq(harvestLots.id, id)))[0]!.n, 1);
  console.log("PASS append-only correction, superseded total removal, monotonic review sequence and corrected-total reconciliation");

  const rejected = await request("/v1/harvest/lots", "POST", lotInput("LOT-002"), 201);
  await request(`/v1/harvest/lots/${rejected.item.id}/submit`, "POST", { revision: 1, reason: "Submit separate lot for review." }, 200, "manager");
  await request(`/v1/harvest/lots/${rejected.item.id}/review`, "POST", { revision: 1, decision: "rejected", reason: "The source reference does not match the lot." }, 403, "manager");
  await request(`/v1/harvest/lots/${rejected.item.id}/review`, "POST", { revision: 1, decision: "rejected", reason: "The source reference does not match the lot." }, 403, "operator");
  await request(`/v1/harvest/lots/${rejected.item.id}/review`, "POST", { revision: 1, decision: "rejected", reason: "The source reference does not match the lot." }, 200, "second-manager");
  summary = await request(`/v1/harvest/summary?treeId=${treeId}&season=2026-main`);
  assert.equal(summary.verifiedLotCount, 1); assert.equal(summary.grossGrams, 12000);
  await request(`/v1/harvest/lots/${rejected.item.id}/review`, "POST", { revision: 1, decision: "verified", reason: "Duplicate review must fail." }, 409, "manager");
  await request("/v1/harvest/lots?farmId=" + otherFarmId, "GET", undefined, 200, "other-farm");
  await request("/v1/harvest/lots?farmId=" + otherFarmId, "GET", undefined, 403, "operator");
  console.log("PASS rejection remains outside reconciled totals and farm assignment prevents cross-scope access");
  console.log("Harvest ledger verification passed in an isolated private schema; no live farm or customer data changed.");
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  pool.options.options = priorOptions ?? "";
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
}
