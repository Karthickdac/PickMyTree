import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import sharp from "sharp";
import { and, count, eq } from "drizzle-orm";
import {
  db, pool, auditEvents, inventoryBatchEvidence, inventoryBatches, inventoryMovements, platformUsers, roleGrants, workflowRecords,
} from "@workspace/db";
import inventory from "../src/routes/inventory-ledger";
import workspace from "../src/routes/platform-workspace";
import { PlatformError } from "../src/lib/platform/errors";
import { operationsReport } from "../src/lib/platform/reports";
import { ObjectStorageService } from "../src/lib/objectStorage";
import { cleanupExpiredInventoryEvidenceUploads, EXPIRED_INVENTORY_UPLOAD_REASON } from "../src/lib/platform/inventory-evidence-cleanup";

// All fixtures live in a disposable PostgreSQL schema. This does not create a
// real farm purchase, recommend a treatment, change public product data or apply stock.
const schema = `verification_${randomUUID().replaceAll("-", "")}`;
const admin = await pool.connect();
const priorOptions = pool.options.options;
const tables = await admin.query<{ tablename: string }>("SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename ~ '^pat_[a-z0-9_]+$'");
await admin.query(`CREATE SCHEMA "${schema}"`);
for (const { tablename } of tables.rows) await admin.query(`CREATE TABLE "${schema}"."${tablename}" (LIKE public."${tablename}" INCLUDING ALL)`);
pool.options.options = `${priorOptions ?? ""} -c search_path=${schema},public`.trim();
assert.equal((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema);

const farmId = randomUUID(), otherFarmId = randomUUID(), treeId = randomUUID(), productId = randomUUID();
const people = [
  { key: "receiver", role: "farm-manager", scope: farmId, mfa: true },
  { key: "reviewer", role: "farm-manager", scope: farmId, mfa: true },
  { key: "worker", role: "farm-worker", scope: farmId, mfa: true },
  { key: "unassigned-worker", role: "farm-worker", scope: farmId, mfa: true },
  { key: "other-farm", role: "farm-manager", scope: otherFarmId, mfa: true },
  { key: "no-mfa", role: "farm-manager", scope: farmId, mfa: false },
].map((item, index) => ({ ...item, id: randomUUID(), subject: `sms|inventory-${schema}-${index}`, phone: `+91900000400${index}` }));
const person = (key: string) => people.find(item => item.key === key)!;
const app = express(); app.use(express.json());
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
app.use("/api", inventory, workspace);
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
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const yesterdayDate = new Date(`${today}T00:00:00.000Z`); yesterdayDate.setUTCDate(yesterdayDate.getUTCDate() - 1);
const yesterday = yesterdayDate.toISOString().slice(0, 10);

async function request(path: string, method = "GET", body?: unknown, expected = 200, who = "receiver"): Promise<any> {
  const response = await fetch(base + path, {
    method, headers: { "Content-Type": "application/json", "x-isolated-persona": who },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json();
  assert.equal(response.status, expected, `${method} ${path}: expected ${expected}, got ${response.status}: ${JSON.stringify(result)}`);
  return result;
}
async function uploadBatchPhoto(batchId: string, name = "Supplier batch label.jpg", who = "receiver") {
  const photo = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#286342" } }).jpeg().toBuffer();
  const path = `/v1/inventory/batches/${batchId}/evidence/uploads`;
  const upload = await request(path, "POST", { name, size: photo.length, contentType: "image/jpeg" }, 201, who);
  assert((await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: photo })).ok);
  const result = await request(`/v1/inventory/batches/${batchId}/evidence/${upload.id}/complete`, "POST", undefined, 200, who);
  assert.match(result.sha256, /^[a-f0-9]{64}$/);
  return result;
}
const body = (batchNumber: string, overrides: Record<string, unknown> = {}) => ({
  farmId, productId, batchNumber, supplier: "Orchard Inputs Co.", receivedDate: today,
  expiresDate: "2030-01-01", unit: "g", receivedUnits: 1000, sourceReference: "INVOICE-INV-21", ...overrides,
});
const action = (reason: string, evidenceReference = "SOURCE-INV-21") => ({ reason, evidenceReference });

try {
  for (const item of people) {
    await db.insert(platformUsers).values({
      id: item.id, authId: `https://verification.invalid/|${item.subject}`, displayName: item.key, profile: { language: "en" },
    });
    await db.insert(roleGrants).values({
      userId: item.id, role: item.role, scope: item.scope, grantedBy: item.id, reason: "Isolated inventory ledger verification",
    });
  }
  const taskId = randomUUID(), recommendationId = randomUUID(), draftProductId = randomUUID();
  const expiredTaskId = randomUUID(), expiredRecommendationId = randomUUID();
  await db.insert(workflowRecords).values([
    { id: farmId, module: "farms", title: "Assigned orchard", status: "approved", data: {} },
    { id: otherFarmId, module: "farms", title: "Separate orchard", status: "approved", data: {} },
    { id: treeId, module: "trees", farmId, title: "Mango tree", status: "available", data: { treeCode: "PAT-MAN-001" } },
    { id: productId, module: "products", title: "Approved care product", status: "approved", data: {
      approvedUse: "Use only as directed by a qualified agronomist.", approvedUseCodes: "SOIL-CARE\nPEST-CONTROL", safety: "SAFETY-SOURCE-21",
    } },
    { id: draftProductId, module: "products", title: "Draft product", status: "draft", data: { approvedUseCodes: "SOIL-CARE" } },
    { id: recommendationId, module: "recommendations", title: "Approved soil care", status: "approved", farmId, treeId,
      data: { productId, approvedUseCode: "SOIL-CARE", quantityUnits: 1000, unit: "g" } },
    { id: taskId, module: "tasks", title: "Apply approved soil care", status: "in-progress", farmId, treeId, assigneeId: person("worker").id,
      data: { recommendationId } },
    { id: expiredRecommendationId, module: "recommendations", title: "Second approved soil care", status: "approved", farmId, treeId,
      data: { productId, approvedUseCode: "SOIL-CARE", quantityUnits: 100, unit: "g" } },
    { id: expiredTaskId, module: "tasks", title: "Second application task", status: "in-progress", farmId, treeId, assigneeId: person("worker").id,
      data: { recommendationId: expiredRecommendationId } },
  ]);
  const lookups = await request("/v1/inventory/lookups");
  assert.equal(lookups.farms.length, 1); assert.equal(lookups.products.length, 1);
  assert.deepEqual(lookups.products[0].approvedUseCodes, ["SOIL-CARE", "PEST-CONTROL"]);
  assert.equal(lookups.canReceive, true); assert.equal(lookups.canApply, true);
  const workerLookups = await request("/v1/inventory/lookups", "GET", undefined, 200, "worker");
  assert.equal(workerLookups.canReceive, false); assert.equal(workerLookups.canApply, true);
  await request("/v1/inventory/batches", "POST", body("NO-MFA"), 403, "no-mfa");
  await request("/v1/inventory/batches", "POST", body("DRAFT-PRODUCT", { productId: draftProductId }), 409);
  await request("/v1/inventory/batches", "POST", body("BAD-DATE", { expiresDate: yesterday }), 400);
  await request("/v1/inventory/batches", "POST", body("OUTSIDE-FARM", { farmId: otherFarmId }), 403);

  const received = await request("/v1/inventory/batches", "POST", body("SUPPLIER-LOT-1"), 201);
  const batchId = received.item.id;
  assert.equal(received.item.state, "quarantined");
  assert.equal(received.item.remainingUnits, 1000);
  assert.equal(received.item.movements.length, 1);
  await request("/v1/inventory/batches", "POST", body("SUPPLIER-LOT-1"), 409);
  await request(`/v1/inventory/batches/${batchId}`, "GET", undefined, 404, "other-farm");
  await request(`/v1/inventory/batches/${batchId}/release`, "POST", action("Check supplier invoice and product label."), 403, "receiver");
  await request(`/v1/inventory/batches/${batchId}/release`, "POST", action("No evidence attached yet."), 409, "reviewer");
  const batchProof = await uploadBatchPhoto(batchId);
  const privateBatchPhoto = await fetch(`${base}/v1/inventory/batches/${batchId}/evidence/${batchProof.id}/file`, {
    headers: { "x-isolated-persona": "receiver" },
  });
  assert.equal(privateBatchPhoto.status, 200);
  assert.equal(privateBatchPhoto.headers.get("content-type"), "image/webp");
  assert.equal(createHash("sha256").update(Buffer.from(await privateBatchPhoto.arrayBuffer())).digest("hex"), batchProof.sha256);
  const deniedBatchPhoto = await fetch(`${base}/v1/inventory/batches/${batchId}/evidence/${batchProof.id}/file`, {
    headers: { "x-isolated-persona": "other-farm" },
  });
  assert.equal(deniedBatchPhoto.status, 404);
  const expiredPhotoBytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#e07b22" } }).jpeg().toBuffer();
  const expiredUpload = await request(`/v1/inventory/batches/${batchId}/evidence/uploads`, "POST", {
    name: "Expired supplier photo.jpg", size: expiredPhotoBytes.length, contentType: "image/jpeg",
  }, 201);
  assert((await fetch(expiredUpload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: expiredPhotoBytes })).ok);
  const [expiredRow] = await db.select({ sourcePath: inventoryBatchEvidence.sourcePath })
    .from(inventoryBatchEvidence).where(eq(inventoryBatchEvidence.id, expiredUpload.id));
  await db.update(inventoryBatchEvidence).set({ createdAt: new Date(Date.now() - 31 * 60_000) })
    .where(eq(inventoryBatchEvidence.id, expiredUpload.id));
  assert.equal((await cleanupExpiredInventoryEvidenceUploads()).expired, 1);
  const [expiredEvidence] = await db.select().from(inventoryBatchEvidence).where(eq(inventoryBatchEvidence.id, expiredUpload.id));
  assert.equal(expiredEvidence?.status, "rejected");
  assert.equal(expiredEvidence?.reviewReason, EXPIRED_INVENTORY_UPLOAD_REASON);
  assert.equal(expiredEvidence?.sourcePath, "");
  await assert.rejects(new ObjectStorageService().getObjectEntityFile(expiredRow!.sourcePath).then(file => file.download()));
  const released = await request(`/v1/inventory/batches/${batchId}/release`, "POST", action("Check supplier invoice and product label."), 200, "reviewer");
  assert.equal(released.item.state, "available"); assert.equal(released.item.movements[1].sequence, 2);
  assert.equal(released.item.evidence.find((item: any) => item.id === batchProof.id)?.status, "released");
  console.log("PASS farm scope, MFA, approved-product checks, supplier receipt quarantine and independent release");

  const key = randomUUID();
  const application = { taskId, recommendationId, approvedUseCode: "SOIL-CARE", units: 300, idempotencyKey: key,
    reason: "Applied the approved dose to the assigned tree.", evidenceReference: "TASK-PHOTO-REF-1" };
  const applied = await request(`/v1/inventory/batches/${batchId}/applications`, "POST", application, 201, "worker");
  assert.equal(applied.item.remainingUnits, 700); assert.equal(applied.item.movements.at(-1).deltaUnits, -300);
  const replay = await request(`/v1/inventory/batches/${batchId}/applications`, "POST", application, 200, "worker");
  assert.equal(replay.item.remainingUnits, 700); assert.equal(replay.item.movements.length, 3);
  await request(`/v1/inventory/batches/${batchId}/applications`, "POST", { ...application, units: 301 }, 409, "worker");
  await request(`/v1/inventory/batches/${batchId}/applications`, "POST", { ...application, idempotencyKey: randomUUID(), approvedUseCode: "UNLISTED" }, 409, "worker");
  await request(`/v1/inventory/batches/${batchId}/applications`, "POST", { ...application, idempotencyKey: randomUUID(), units: 701 }, 409, "worker");
  await request(`/v1/inventory/batches/${batchId}/applications`, "POST", { ...application, idempotencyKey: randomUUID() }, 403, "unassigned-worker");
  const depleted = await request(`/v1/inventory/batches/${batchId}/applications`, "POST", {
    ...application, idempotencyKey: randomUUID(), units: 700,
  }, 201, "worker");
  assert.equal(depleted.item.state, "depleted"); assert.equal(depleted.item.remainingUnits, 0);
  console.log("PASS approved-use/task/recommendation matching, exact stock deduction, idempotent retries and over-application blocks");

  const adjustmentBatch = await request("/v1/inventory/batches", "POST", body("SUPPLIER-LOT-2"), 201);
  await uploadBatchPhoto(adjustmentBatch.item.id, "Supplier receipt 2.jpg");
  await request(`/v1/inventory/batches/${adjustmentBatch.item.id}/adjustments`, "POST", { ...action("Verified spillage during storage."), deltaUnits: 100 }, 400, "receiver");
  const adjusted = await request(`/v1/inventory/batches/${adjustmentBatch.item.id}/adjustments`, "POST", { ...action("Verified spillage during storage."), deltaUnits: -100 }, 200, "receiver");
  assert.equal(adjusted.item.remainingUnits, 900);
  await request(`/v1/inventory/batches/${adjustmentBatch.item.id}/adjustments`, "POST", { ...action("Loss exceeds available stock."), deltaUnits: -901 }, 409, "receiver");
  await request(`/v1/inventory/batches/${adjustmentBatch.item.id}/release`, "POST", action("Review the second supplier invoice."), 200, "reviewer");
  const recalled = await request(`/v1/inventory/batches/${adjustmentBatch.item.id}/recalls`, "POST", action("Supplier announced a quality recall."), 200, "receiver");
  assert.equal(recalled.item.state, "recalled");
  await request(`/v1/inventory/batches/${adjustmentBatch.item.id}/applications`, "POST", {
    ...application, recommendationId: expiredRecommendationId, taskId: expiredTaskId, idempotencyKey: randomUUID(), units: 10,
  }, 409, "worker");
  console.log("PASS append-only loss adjustment, recall lockout and immutable movement sequence");

  const expiryBatch = await request("/v1/inventory/batches", "POST", body("SUPPLIER-LOT-3"), 201);
  await uploadBatchPhoto(expiryBatch.item.id, "Supplier receipt 3.jpg");
  await request(`/v1/inventory/batches/${expiryBatch.item.id}/release`, "POST", action("Review third supplier invoice."), 200, "reviewer");
  await db.update(inventoryBatches).set({ receivedDate: yesterday, expiresDate: yesterday }).where(eq(inventoryBatches.id, expiryBatch.item.id));
  await request(`/v1/inventory/batches/${expiryBatch.item.id}/applications`, "POST", {
    ...application, taskId: expiredTaskId, recommendationId: expiredRecommendationId,
    idempotencyKey: randomUUID(), units: 10,
  }, 409, "worker");
  await request("/v1/workspace/batches/records", "POST", { title: "Bypass ledger", data: {} }, 409);
  await request("/v1/inventory/batches?farmId=" + otherFarmId, "GET", undefined, 403, "receiver");
  assert.equal((await db.select({ n: count() }).from(inventoryMovements).where(eq(inventoryMovements.batchId, batchId)))[0]!.n, 4);
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(and(eq(auditEvents.recordId, batchId), eq(auditEvents.module, "inventory-batches"))))[0]!.n, 9);
  const inventoryReport = await operationsReport({
    id: person("receiver").id, authId: "verification", displayName: "Receiver", profile: {},
    grants: [{ role: "farm-manager", scope: farmId }], recentMfa: true,
  }, { mode: "live", from: today, to: today });
  assert.equal(inventoryReport.metrics.find(metric => metric.key === "inventory-application-g")?.value, 1000);
  assert.equal(inventoryReport.metrics.find(metric => metric.key === "inventory-recalls")?.value, 1);
  console.log("PASS expired-stock block, generic-editor bypass prevention, audit trail and no overdrawn inventory");
  console.log("PASS supplier-batch photos are private, fingerprinted, farm-scoped, required for release and cleaned on expiry");
  console.log("PASS date-filtered farm-scoped inventory usage and recall report metrics");
  console.log("Inventory ledger verification passed in an isolated private schema; no real stock was received or applied.");
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  const paths = await db.select({
    sourcePath: inventoryBatchEvidence.sourcePath, objectPath: inventoryBatchEvidence.objectPath,
  }).from(inventoryBatchEvidence).catch(() => []);
  const storage = new ObjectStorageService();
  for (const path of new Set(paths.flatMap(item => [item.sourcePath, item.objectPath].filter((value): value is string => !!value)))) {
    await storage.getObjectEntityFile(path).then(file => file.delete({ ignoreNotFound: true })).catch(() => undefined);
  }
  pool.options.options = priorOptions ?? "";
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
}
