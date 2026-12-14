import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler } from "express";
import sharp from "sharp";
import { and, asc, count, eq } from "drizzle-orm";
import {
  db, pool, adoptionApprovals, adoptionOrders, auditEvents, fieldTaskEvidence, giftAllocations, giftCampaigns,
  customerNotifications, giftCertificates, giftHarvestAllocations, giftOrders, harvestAllocations, harvestAllocationRuns,
  harvestFulfilmentEvidence, harvestLotEvidence, harvestLots, harvestLotRevisions, harvestLotReviews, platformUsers, roleGrants, workflowRecords,
} from "@workspace/db";
import harvest from "../src/routes/harvest-ledger";
import harvestFulfilment from "../src/routes/harvest-fulfilment";
import fieldTaskEvidenceRouter from "../src/routes/field-task-evidence";
import workspace from "../src/routes/platform-workspace";
import account from "../src/routes/platform-account";
import treeGifts from "../src/routes/tree-gifts";
import { PlatformError } from "../src/lib/platform/errors";
import { operationsReport } from "../src/lib/platform/reports";
import { ObjectNotFoundError, ObjectStorageService } from "../src/lib/objectStorage";
import { cleanupExpiredTaskEvidenceUploads, EXPIRED_TASK_UPLOAD_REASON } from "../src/lib/platform/field-task-evidence-cleanup";
import { cleanupExpiredHarvestEvidenceUploads, EXPIRED_HARVEST_UPLOAD_REASON } from "../src/lib/platform/harvest-evidence-cleanup";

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
const allocationTreeId = randomUUID(), giftTreeId = randomUUID(), testOnlyTreeId = randomUUID(), saleTreeId = randomUUID(), sameDayTreeId = randomUUID();
const people = [
  { key: "operator", role: "harvest-operator", scope: farmId, mfa: true },
  { key: "manager", role: "farm-manager", scope: farmId, mfa: true },
  { key: "second-manager", role: "farm-manager", scope: farmId, mfa: true },
  { key: "no-mfa", role: "farm-manager", scope: farmId, mfa: false },
  { key: "worker-a", role: "farm-worker", scope: farmId, mfa: true },
  { key: "worker-b", role: "farm-worker", scope: farmId, mfa: true },
  { key: "worker-other-farm", role: "farm-worker", scope: otherFarmId, mfa: true },
  { key: "other-farm", role: "harvest-operator", scope: otherFarmId, mfa: true },
  { key: "customer", role: "customer", scope: "", mfa: false },
  { key: "customer-two", role: "customer", scope: "", mfa: false },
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
app.use("/api", fieldTaskEvidenceRouter, harvest, harvestFulfilment, workspace, account, treeGifts);
const errors: ErrorRequestHandler = (error, _req, res, _next) => {
  if (!(error instanceof PlatformError) && error?.name !== "ZodError") console.error(error);
  if (error?.name === "ZodError") console.error(error.issues);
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
async function uploadHarvestPhoto(lotId: string, revision: number, name = "Harvest proof.jpg", who = "operator") {
  const photo = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#e07b22" } }).jpeg().toBuffer();
  const path = `/v1/harvest/lots/${lotId}/revisions/${revision}/evidence/uploads`;
  const upload = await request(path, "POST", { name, size: photo.length, contentType: "image/jpeg" }, 201, who);
  const put = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: photo });
  assert(put.ok, "The harvest proof signed URL must accept the photo.");
  return request(`/v1/harvest/lots/${lotId}/revisions/${revision}/evidence/${upload.id}/complete`, "POST", undefined, 200, who);
}
async function uploadFulfilmentPhoto(fulfilmentId: string, action: string, who = "second-manager") {
  const photo = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#438150" } }).png().toBuffer();
  const upload = await request(`/v1/harvest/fulfilments/${fulfilmentId}/evidence/uploads`, "POST", {
    name: "Delivery proof.png", size: photo.length, contentType: "image/png", action,
  }, 201, who);
  const put = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/png" }, body: photo });
  assert(put.ok, "The fulfilment proof signed URL must accept the photo.");
  return request(`/v1/harvest/fulfilments/${fulfilmentId}/evidence/${upload.id}/complete`, "POST", undefined, 200, who);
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
    { id: allocationTreeId, module: "trees", farmId, title: "Mango tree 3", status: "available", data: { treeCode: "PAT-MAN-003" } },
    { id: giftTreeId, module: "trees", farmId, title: "Mango tree 7", status: "available", data: { treeCode: "PAT-MAN-007" } },
    { id: testOnlyTreeId, module: "trees", farmId, title: "Mango tree 4", status: "available", data: { treeCode: "PAT-MAN-004" } },
    { id: saleTreeId, module: "trees", farmId, title: "Mango tree 5", status: "available", data: { treeCode: "PAT-MAN-005" } },
    { id: sameDayTreeId, module: "trees", farmId, title: "Mango tree 6", status: "available", data: { treeCode: "PAT-MAN-006" } },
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
  await request(`/v1/harvest/lots/${id}/submit`, "POST", { revision: 1, reason: "Try to submit without a proof photo." }, 409);
  const proofPhoto = await uploadHarvestPhoto(id, 1);
  assert.equal(proofPhoto.status, "ready");
  assert.match(proofPhoto.sha256, /^[a-f0-9]{64}$/);
  const lotWithProof = await request(`/v1/harvest/lots/${id}`);
  assert.equal(lotWithProof.item.revisions[0].evidence[0].status, "ready");
  const privateHarvestPhoto = await fetch(`${base}/v1/harvest/lots/${id}/evidence/${proofPhoto.id}/file`, {
    headers: { "x-isolated-persona": "operator" },
  });
  assert.equal(privateHarvestPhoto.status, 200);
  assert.equal(privateHarvestPhoto.headers.get("content-type"), "image/webp");
  assert.equal(privateHarvestPhoto.headers.get("cache-control"), "private, no-store");
  const servedPhoto = Buffer.from(await privateHarvestPhoto.arrayBuffer());
  assert.equal(createHash("sha256").update(servedPhoto).digest("hex"), proofPhoto.sha256);
  const deniedHarvestPhoto = await fetch(`${base}/v1/harvest/lots/${id}/evidence/${proofPhoto.id}/file`, {
    headers: { "x-isolated-persona": "other-farm" },
  });
  assert.equal(deniedHarvestPhoto.status, 404);
  const invalidPhoto = Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>");
  const invalidUpload = await request(`/v1/harvest/lots/${id}/revisions/1/evidence/uploads`, "POST", {
    name: "invalid.png", size: invalidPhoto.length, contentType: "image/png",
  }, 201);
  assert((await fetch(invalidUpload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/png" }, body: invalidPhoto })).ok);
  await request(`/v1/harvest/lots/${id}/revisions/1/evidence/${invalidUpload.id}/complete`, "POST", undefined, 400);
  const expiredHarvestBytes = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#286342" } }).jpeg().toBuffer();
  const staleUpload = await request(`/v1/harvest/lots/${id}/revisions/1/evidence/uploads`, "POST", {
    name: "expired-proof.jpg", size: expiredHarvestBytes.length, contentType: "image/jpeg",
  }, 201);
  assert((await fetch(staleUpload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: expiredHarvestBytes })).ok);
  const [staleEvidenceRow] = await db.select({ sourcePath: harvestLotEvidence.sourcePath })
    .from(harvestLotEvidence).where(eq(harvestLotEvidence.id, staleUpload.id));
  await db.update(harvestLotEvidence).set({ createdAt: new Date(Date.now() - 31 * 60_000) })
    .where(eq(harvestLotEvidence.id, staleUpload.id));
  const harvestCleanup = await cleanupExpiredHarvestEvidenceUploads();
  assert.equal(harvestCleanup.expired, 1);
  const [expiredHarvestPhoto] = await db.select().from(harvestLotEvidence).where(eq(harvestLotEvidence.id, staleUpload.id));
  assert.equal(expiredHarvestPhoto?.status, "rejected");
  assert.equal(expiredHarvestPhoto?.reviewReason, EXPIRED_HARVEST_UPLOAD_REASON);
  assert.equal(expiredHarvestPhoto?.sourcePath, "");
  await assert.rejects(
    new ObjectStorageService().getObjectEntityFile(staleEvidenceRow!.sourcePath).then(file => file.download()),
  );
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(and(
    eq(auditEvents.recordId, id), eq(auditEvents.action, "harvest-evidence-upload-expired"),
  )))[0]!.n, 1);
  console.log("PASS harvest proof photos are required, privately sanitized, farm-scoped, fingerprinted, and stale uploads are cleaned");
  await request("/v1/harvest/lots", "POST", lotInput(), 409);
  const page = await request("/v1/harvest/lots?farmId=" + farmId);
  assert.equal(page.total, 1); assert.equal(page.items[0].measurement.retainedGrams, 9000);
  await request(`/v1/harvest/lots/${id}`, "GET", undefined, 404, "other-farm");
  await request("/v1/workspace/harvest/records", "POST", { title: "Bypass", data: {} }, 409);
  const workerRoster = await request(`/v1/workspace/task-assignees?farmId=${farmId}`, "GET", undefined, 200, "manager");
  assert.deepEqual(workerRoster.items.map((item: any) => item.id).sort(), [person("worker-a").id, person("worker-b").id].sort());
  await request(`/v1/workspace/task-assignees?farmId=${farmId}`, "GET", undefined, 403, "worker-a");
  const taskBody = (assigneeId: string) => ({ title: "Irrigate Mango tree 1", farmId, treeId,
    data: { farmId, treeId, assigneeId, category: "irrigation", dueDate: "2026-03-17", instructions: "Record the assigned irrigation check." } });
  await request("/v1/workspace/tasks/records", "POST", taskBody(person("worker-other-farm").id), 400, "manager");
  const task = await request("/v1/workspace/tasks/records", "POST", taskBody(person("worker-a").id), 201, "manager");
  let workerTasks = await request("/v1/workspace/tasks/records", "GET", undefined, 200, "worker-a");
  assert.equal(workerTasks.total, 1); assert.equal(workerTasks.items[0].assigneeId, undefined);
  assert.equal(workerTasks.items[0].allowedTransitions.includes("assigned"), false);
  assert.equal((await request("/v1/workspace/tasks/records", "GET", undefined, 200, "worker-b")).total, 0);
  const assigned = await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: task.version, reason: "Assign the checked irrigation task.", status: "assigned",
  }, 200, "manager");
  const accepted = await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: assigned.version, reason: "Worker accepted the assigned task.", status: "accepted",
  }, 200, "worker-a");
  await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: accepted.version, reason: "Worker cannot rewrite supervisor instructions.", data: { instructions: "Changed instructions." },
  }, 403, "worker-a");
  const reassigned = await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: accepted.version, reason: "Reassign task to another farm worker.", data: { assigneeId: person("worker-b").id },
  }, 200, "manager");
  assert.equal(reassigned.assigneeId, undefined);
  workerTasks = await request("/v1/workspace/tasks/records", "GET", undefined, 200, "worker-a");
  assert.equal(workerTasks.total, 0);
  workerTasks = await request("/v1/workspace/tasks/records", "GET", undefined, 200, "worker-b");
  assert.equal(workerTasks.total, 1);
  const started = await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: reassigned.version, reason: "Worker started the assigned field task.", status: "in-progress",
  }, 200, "worker-b");
  assert.equal(started.status, "in-progress");
  await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: started.version, reason: "Completion requires reviewed task photos.", status: "completed",
  }, 409, "worker-b");
  await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: started.version, reason: "Evidence references cannot be entered as text.", data: { evidenceIds: "FAKE-REF" },
  }, 409, "manager");
  const stalePhoto = Buffer.from(await sharp({ create: { width: 24, height: 24, channels: 3, background: "#12764b" } }).jpeg().toBuffer());
  const abandonedUpload = await request(`/v1/workspace/tasks/${task.id}/evidence/uploads`, "POST", {
    name: "Abandoned task photo.jpg", size: stalePhoto.length, contentType: "image/jpeg",
  }, 201, "worker-b");
  assert((await fetch(abandonedUpload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: stalePhoto })).ok);
  const [abandonedRow] = await db.select().from(fieldTaskEvidence).where(eq(fieldTaskEvidence.id, abandonedUpload.id));
  const abandonedSourcePath = abandonedRow.sourcePath;
  await db.update(fieldTaskEvidence).set({ createdAt: new Date(Date.now() - 31 * 60_000) }).where(eq(fieldTaskEvidence.id, abandonedRow.id));
  const cleanupResult = await cleanupExpiredTaskEvidenceUploads();
  assert(cleanupResult.expired >= 1);
  const [cleanedAbandoned] = await db.select().from(fieldTaskEvidence).where(eq(fieldTaskEvidence.id, abandonedRow.id));
  assert.equal(cleanedAbandoned.status, "rejected");
  assert.equal(cleanedAbandoned.reviewReason, EXPIRED_TASK_UPLOAD_REASON);
  assert.equal(cleanedAbandoned.sourcePath, "");
  await assert.rejects(new ObjectStorageService().getObjectEntityFile(abandonedSourcePath), error => error instanceof ObjectNotFoundError);
  assert.equal((await db.select().from(auditEvents).where(and(
    eq(auditEvents.recordId, task.id), eq(auditEvents.action, "field-evidence-upload-expired"),
  ))).length, 1);
  console.log("PASS expired temporary photo is audited, deleted from object storage, and retained only as a rejected record");
  const uploadTaskPhoto = async (name: string) => {
    const photo = await sharp({ create: { width: 32, height: 32, channels: 3, background: "#12764b" } }).jpeg().toBuffer();
    const upload = await request(`/v1/workspace/tasks/${task.id}/evidence/uploads`, "POST", {
      name, size: photo.length, contentType: "image/jpeg",
    }, 201, "worker-b");
    const put = await fetch(upload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: photo });
    assert(put.ok, "The private signed upload URL must accept the photo.");
    return request(`/v1/workspace/tasks/${task.id}/evidence/${upload.id}/complete`, "POST", undefined, 200, "worker-b");
  };
  const evidenceA = await uploadTaskPhoto("Irrigation check.jpg");
  assert.equal(evidenceA.status, "ready");
  const workerEvidenceList = await request(`/v1/workspace/tasks/${task.id}/evidence`, "GET", undefined, 200, "worker-b");
  assert.equal(workerEvidenceList.canUpload, true);
  const privatePhoto = await fetch(`${base}/v1/workspace/tasks/${task.id}/evidence/${evidenceA.id}/file`, {
    headers: { "x-isolated-persona": "worker-b" },
  });
  assert.equal(privatePhoto.status, 200);
  assert.equal(privatePhoto.headers.get("content-type"), "image/webp");
  assert.equal(privatePhoto.headers.get("cache-control"), "private, no-store");
  const deniedPhoto = await fetch(`${base}/v1/workspace/tasks/${task.id}/evidence/${evidenceA.id}/file`, {
    headers: { "x-isolated-persona": "worker-other-farm" },
  });
  assert.equal(deniedPhoto.status, 404);
  const malicious = Buffer.from("<svg xmlns=\"http://www.w3.org/2000/svg\"><script>alert(1)</script></svg>");
  const maliciousUpload = await request(`/v1/workspace/tasks/${task.id}/evidence/uploads`, "POST", {
    name: "not-a-photo.png", size: malicious.length, contentType: "image/png",
  }, 201, "worker-b");
  assert((await fetch(maliciousUpload.uploadUrl, { method: "PUT", headers: { "Content-Type": "image/png" }, body: malicious })).ok);
  await request(`/v1/workspace/tasks/${task.id}/evidence/${maliciousUpload.id}/complete`, "POST", undefined, 400, "worker-b");
  const submittedA = await request(`/v1/workspace/tasks/${task.id}/evidence`, "POST", {
    version: started.version, reason: "Completed the irrigation check and recorded the tree condition.",
    evidenceIds: [evidenceA.id],
  }, 200, "worker-b");
  assert.equal(submittedA.task.status, "evidence-submitted");
  assert.equal(submittedA.evidence[0].status, "submitted");
  assert.equal(submittedA.evidence[0].ownedByMe, true);
  assert.equal((await request(`/v1/workspace/tasks/${task.id}/evidence`, "GET", undefined, 200, "manager")).canReview, false);
  assert.equal((await request(`/v1/workspace/tasks/${task.id}/evidence`, "GET", undefined, 200, "second-manager")).canReview, true);
  await request(`/v1/workspace/tasks/records/${task.id}`, "PATCH", {
    version: submittedA.task.version, reason: "Submitted evidence must be reviewed first.", data: { instructions: "Rewrite the instructions." },
  }, 409, "manager");
  await request(`/v1/workspace/tasks/${task.id}/evidence/review`, "POST", {
    version: submittedA.task.version, submissionId: submittedA.evidence[0].submissionId,
    decision: "approve", reason: "Creator cannot independently approve this work.",
  }, 403, "manager");
  const returned = await request(`/v1/workspace/tasks/${task.id}/evidence/review`, "POST", {
    version: submittedA.task.version, submissionId: submittedA.evidence[0].submissionId,
    decision: "reject", reason: "The irrigation record needs a clearer photo of the tree base.",
  }, 200, "second-manager");
  assert.equal(returned.task.status, "in-progress");
  assert.equal(returned.evidence[0].status, "rejected");
  assert.equal(typeof returned.task.data.evidenceIds, "string");
  assert.equal(returned.task.data.evidenceSubmissionId, undefined);
  const evidenceB = await uploadTaskPhoto("Irrigation check retake.jpg");
  const submittedB = await request(`/v1/workspace/tasks/${task.id}/evidence`, "POST", {
    version: returned.task.version, reason: "Retook the required photo and confirmed the task.",
    evidenceIds: [evidenceB.id],
  }, 200, "worker-b");
  const completedTask = await request(`/v1/workspace/tasks/${task.id}/evidence/review`, "POST", {
    version: submittedB.task.version, submissionId: submittedB.evidence[0].submissionId,
    decision: "approve", reason: "The photo confirms the task and required inspection details.",
  }, 200, "second-manager");
  assert.equal(completedTask.task.status, "completed");
  assert.equal(completedTask.evidence[0].status, "approved");
  const visibleEvidence = await request(`/v1/workspace/tasks/${task.id}/evidence`, "GET", undefined, 200, "worker-b");
  assert.equal(visibleEvidence.items.length, 4);
  assert.equal(visibleEvidence.canUpload, false);
  assert.equal(visibleEvidence.canReview, false);
  assert.equal((await request(`/v1/workspace/tasks/${task.id}/evidence`, "GET", undefined, 404, "worker-other-farm")).error, "Field task not found.");
  console.log("PASS real private photo upload/sanitization, farm access, rejection, independent review, and task completion");
  const otherFarmTasks = await request("/v1/workspace/tasks/records", "GET", undefined, 200, "worker-other-farm");
  assert.equal(otherFarmTasks.total, 0);
  console.log("PASS field-task assignment validates farm-worker scope, supports safe reassignment and hides unassigned work");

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
  await uploadHarvestPhoto(id, 2, "Corrected weigh ticket photo.jpg");
  await request(`/v1/harvest/lots/${id}/submit`, "POST", { revision: 2, reason: "Corrected measurement ready for review." });
  await request(`/v1/harvest/lots/${id}/review`, "POST", { revision: 2, decision: "verified", reason: "Rechecked the corrected ticket and grade sums." }, 200, "manager");
  summary = await request(`/v1/harvest/summary?treeId=${treeId}&season=2026-main`);
  assert.equal(summary.verifiedLotCount, 1); assert.equal(summary.grossGrams, 12000);
  assert.equal(summary.retainedGrams, 11000);
  const report = await operationsReport({
    id: person("manager").id, authId: "verification", displayName: "Manager", profile: {},
    grants: [{ role: "farm-manager", scope: farmId }], recentMfa: true,
  }, { mode: "live", from: "2026-03-15", to: "2026-03-15" });
  assert.equal(report.metrics.find(metric => metric.key === "harvest-lots-verified")?.value, 1);
  assert.equal(report.metrics.find(metric => metric.key === "harvest-retained-grams")?.value, 11000);
  const detail = await request(`/v1/harvest/lots/${id}`);
  assert.equal(detail.item.reviews[1].sequence, 2); assert.equal(detail.item.reviews[1].revision, 2);
  assert.equal((await db.select({ n: count() }).from(auditEvents).where(and(eq(auditEvents.recordId, id), eq(auditEvents.module, "harvest-lots"))))[0]!.n, 14);
  assert.equal((await db.select({ n: count() }).from(harvestLotRevisions).where(eq(harvestLotRevisions.lotId, id)))[0]!.n, 2);
  assert.equal((await db.select({ n: count() }).from(harvestLotReviews).where(eq(harvestLotReviews.lotId, id)))[0]!.n, 2);
  assert.equal((await db.select({ n: count() }).from(harvestLots).where(eq(harvestLots.id, id)))[0]!.n, 1);
  console.log("PASS append-only correction, superseded total removal, monotonic review sequence and corrected-total reconciliation");
  console.log("PASS date-filtered farm-scoped harvest report uses the current verified revision only");

  const rejected = await request("/v1/harvest/lots", "POST", lotInput("LOT-002"), 201);
  await uploadHarvestPhoto(rejected.item.id, 1, "Rejected lot proof.jpg");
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

  const schemeConfiguration = (targetTree: string, allocationType: "fixed-quantity" | "harvest-share" | "sale-proceeds", quantity: number | null, sharePercent: number, maxAdopters: number, fulfilmentMethods = ["pickup"]) => ({
    description: "Verified harvest entitlement", species: "Mango", variety: "Neelum", farmId, treeIds: [targetTree],
    durationMonths: 12, feePaise: 988800, taxBps: 0, allocationType, quantity,
    unit: "kg", sharePercent, maxAdopters, enrollmentStart: null, enrollmentEnd: null,
    season: "2026-main", roundingRule: "down", qualityGrades: "A, B", lossRules: "Measured losses excluded",
    fulfilmentMethods, deliveryFeePaise: 0, deliveryRegions: "", fulfilmentPolicy: "",
    inclusions: "", exclusions: "", risks: "", shortfallPolicy: "", cancellationPolicy: "",
    renewalPolicy: "", agreementVersion: "v1", terms: "Use only actual verified harvest.",
    legalReviewReference: "REVIEW-2026-01",
  });
  async function approvedScheme(targetTree: string, name: string, configuration: ReturnType<typeof schemeConfiguration>) {
    assert.ok(configuration.treeIds.includes(targetTree));
    const schemeId = randomUUID(), approvalId = randomUUID();
    await db.insert(workflowRecords).values({
      id: schemeId, module: "schemes", title: name, status: "approved",
      data: { configuration },
    });
    await db.insert(adoptionApprovals).values({
      id: approvalId, recordId: schemeId, sourceVersion: 1, kind: "schemes", decision: "approve",
      reviewerId: person("second-manager").id, reason: "Isolated verified scheme approval.",
      evidenceReference: "SCHEME-APPROVAL-01", snapshot: { name, configuration },
    });
    return { schemeId, approvalId };
  }
  async function paidOrder(targetTree: string, customerKey: string, approvalId: string, mode = "live", fulfilment = "pickup", capacityBps = 5000, activatedAt?: Date) {
    const customer = person(customerKey), now = new Date("2026-03-15T00:00:00+05:30");
    const orderId = randomUUID();
    await db.insert(adoptionOrders).values({
      id: orderId, customerId: customer.id, treeId: targetTree, approvalId, idempotencyKey: randomUUID(),
      state: "active", mode, capacityBps, feePaise: 988800, taxPaise: 0, deliveryFeePaise: 0, totalPaise: 988800,
      fulfilment, customerName: customer.key, verifiedPhone: customer.phone,
      treeSnapshot: { name: "Verified test tree", treeCode: "PAT-VERIFY-003" },
      agreement: {
        id: randomUUID(), schemeId: approvalId, name: "Verified test plan", version: 1,
        feePaise: 988800, taxBps: 0, deliveryFeePaise: 0, durationMonths: 12,
        benefit: "Verified measured harvest", fulfilmentMethods: [fulfilment],
        deliveryRegions: "", fulfilmentPolicy: "Fulfilment is handled separately.",
        risks: "Yield varies.", shortfallPolicy: "Refer to saved terms.",
        cancellationPolicy: "Refer to saved terms.", terms: "Test terms.",
        agreementVersion: "v1", inclusions: "", exclusions: "",
      },
      expiresAt: new Date(now.getTime() + 600000), activatedAt: activatedAt ?? new Date(now.getTime() - 86400000),
      endsAt: new Date(now.getTime() + 365 * 86400000),
    });
    return orderId;
  }
  async function createVerifiedLot(targetTree: string, code: string, harvestTime?: string) {
    const createdLot = await request("/v1/harvest/lots", "POST", lotInput(code, {
      treeId: targetTree, measurement: measurement({ harvestTime: harvestTime ?? null }),
    }), 201);
    await uploadHarvestPhoto(createdLot.item.id, 1, `${code}.jpg`);
    await request(`/v1/harvest/lots/${createdLot.item.id}/submit`, "POST", { revision: 1, reason: "Submit verified lot for review." }, 200, "operator");
    await request(`/v1/harvest/lots/${createdLot.item.id}/review`, "POST", { revision: 1, decision: "verified", reason: "Checked measured lot and grade reconciliation." }, 200, "manager");
    return createdLot.item.id as string;
  }

  const fixed = await approvedScheme(allocationTreeId, "Fixed harvest box", schemeConfiguration(allocationTreeId, "fixed-quantity", 2, 50, 2));
  const share = await approvedScheme(allocationTreeId, "Half harvest share", schemeConfiguration(allocationTreeId, "harvest-share", null, 50, 2));
  const fixedTest = await approvedScheme(testOnlyTreeId, "Test-only fixed plan", schemeConfiguration(testOnlyTreeId, "fixed-quantity", 2, 50, 2));
  const sale = await approvedScheme(saleTreeId, "Sale proceeds plan", schemeConfiguration(saleTreeId, "sale-proceeds", null, 100, 1, ["sale-settlement"]));
  const sameDay = await approvedScheme(sameDayTreeId, "Same-day plan", schemeConfiguration(sameDayTreeId, "harvest-share", null, 50, 2));
  const giftFixed = await approvedScheme(giftTreeId, "Gift harvest box", schemeConfiguration(giftTreeId, "fixed-quantity", 2, 50, 2));
  const fixedOrderId = await paidOrder(allocationTreeId, "customer", fixed.approvalId);
  const shareOrderId = await paidOrder(allocationTreeId, "customer-two", share.approvalId);
  await paidOrder(testOnlyTreeId, "customer", fixedTest.approvalId, "test");
  await paidOrder(saleTreeId, "customer", sale.approvalId, "live", "sale-settlement", 10000);
  await paidOrder(sameDayTreeId, "customer-two", sameDay.approvalId, "live", "pickup", 5000, new Date("2026-03-15T12:00:00+05:30"));
  const giftCampaignId = randomUUID(), giftOrderId = randomUUID(), giftPaidAt = new Date("2026-03-14T10:00:00+05:30");
  const giftAgreement = {
    id: giftFixed.approvalId, schemeId: giftFixed.schemeId, name: "Gift harvest box", version: 1,
    feePaise: 988800, taxBps: 0, deliveryFeePaise: 0, durationMonths: 12,
    benefit: "2 kg of measured mango harvest", fulfilmentMethods: ["delivery"], deliveryRegions: "",
    fulfilmentPolicy: "Recipient chooses fulfilment after claiming.", risks: "Yield varies.",
    shortfallPolicy: "Refer to saved terms.", cancellationPolicy: "Refer to saved terms.",
    terms: "Use only actual verified harvest.", agreementVersion: "v1", inclusions: "", exclusions: "",
  };
  const giftConfiguration = schemeConfiguration(giftTreeId, "fixed-quantity", 2, 50, 2);
  await db.insert(giftCampaigns).values({
    id: giftCampaignId, schemeId: giftFixed.schemeId, allocationMode: "yield-pool",
    title: "Mango Harvest Gift", occasion: "Celebration", message: "", minQuantity: 1, maxQuantity: 10,
    redemptionDays: 90, published: 1, version: 1, createdBy: person("manager").id,
  });
  await db.insert(giftOrders).values({
    id: giftOrderId, campaignId: giftCampaignId, customerId: person("customer").id, idempotencyKey: randomUUID(),
    customerName: "Gift purchaser", verifiedPhone: person("customer").phone, quantity: 2, mode: "live", state: "active",
    totalPaise: 1977600, unitFeePaise: 988800, unitTaxPaise: 0,
    campaignSnapshot: {
      title: "Mango Harvest Gift", version: 1, occasion: "Celebration", message: "",
      allocationMode: "yield-pool", schemeConfiguration: giftConfiguration,
    },
    agreement: giftAgreement, providerOrderId: `gift-order-${giftOrderId}`, paymentId: `gift-payment-${giftOrderId}`,
    expiresAt: new Date(giftPaidAt.getTime() - 60000), paidAt: giftPaidAt,
    endsAt: new Date("2027-03-14T10:00:00+05:30"), redeemUntil: new Date("2026-06-12T10:00:00+05:30"),
  });
  await db.insert(giftAllocations).values({
    orderId: giftOrderId, treeId: giftTreeId, approvalId: giftFixed.approvalId, slots: 2,
    capacityBps: 10000, certificateSequenceStart: null,
  });
  await db.insert(giftCertificates).values([1, 2].map(sequence => ({
    orderId: giftOrderId, sequence,
    entitlementSnapshot: { allocationMode: "yield-pool", benefit: giftAgreement.benefit },
    tokenHash: createHash("sha256").update(`gift-harvest-${schema}-${sequence}`).digest("hex"),
    encryptedToken: `encrypted-gift-${sequence}`,
  })));

  const allocationLot = await createVerifiedLot(allocationTreeId, "LOT-ALLOC-01");
  await request(`/v1/harvest/lots/${allocationLot}/allocate`, "POST", { reason: "Verified paid scheme terms and measured harvest." }, 403, "operator");
  await request(`/v1/harvest/lots/${allocationLot}/allocate`, "POST", { reason: "Verified paid scheme terms and measured harvest." }, 403, "no-mfa");
  const allocation = await request(`/v1/harvest/lots/${allocationLot}/allocate`, "POST", { reason: "Verified paid scheme terms and measured harvest." }, 201, "second-manager");
  assert.equal(allocation.eligibleOrderCount, 2); assert.equal(allocation.allocationCount, 2);
  assert.equal(allocation.allocatedGrams, 6500); assert.equal(allocation.unallocatedGrams, 2500);
  assert.equal(allocation.items.find((item: any) => item.orderId === fixedOrderId)?.allocatedGrams, 2000);
  assert.equal(allocation.items.find((item: any) => item.orderId === shareOrderId)?.allocatedGrams, 4500);
  const fixedAllocation = allocation.items.find((item: any) => item.orderId === fixedOrderId)!;
  const allocationNotice = await db.select().from(customerNotifications)
    .where(eq(customerNotifications.eventKey, `harvest-allocation:${fixedAllocation.id}`));
  assert.equal(allocationNotice.length, 1);
  assert.match(allocationNotice[0]!.body, /2,000 g/);
  const pickupPackage = await request("/v1/harvest/fulfilments", "POST", {
    allocationType: "adoption", allocationId: fixedAllocation.id,
    quantityGrams: 2000, packageReference: "ADP-PICKUP-01", reason: "Pack the adopter's measured harvest share.",
  }, 201, "second-manager");
  const packedNotice = await db.select().from(customerNotifications)
    .where(eq(customerNotifications.userId, person("customer").id));
  assert(packedNotice.some(item => item.title === "Your harvest package is packed" && item.body.includes("ADP-PICKUP-01")));
  await request(`/v1/harvest/fulfilments/${pickupPackage.item.id}/transition`, "POST", {
    action: "ready", reason: "Pickup package passed its weight check.",
  }, 200, "second-manager");
  const collected = await request(`/v1/harvest/fulfilments/${pickupPackage.item.id}/transition`, "POST", {
    action: "collected", reason: "Adopter collected the prepared package.",
    evidenceReference: "PICKUP-SIGN-001",
  }, 200, "second-manager");
  const statusNotices = await db.select().from(customerNotifications)
    .where(eq(customerNotifications.userId, person("customer").id));
  assert(statusNotices.some(item => item.title === "Your harvest package is ready"));
  assert(statusNotices.some(item => item.title === "Your harvest package is collected"));
  assert.equal(collected.item.status, "collected");
  const replay = await request(`/v1/harvest/lots/${allocationLot}/allocate`, "POST", { reason: "Retry the same verified harvest allocation." }, 200, "second-manager");
  assert.equal(replay.runId, allocation.runId); assert.equal(replay.created, false); assert.equal(replay.items.length, 2);
  await request(`/v1/harvest/lots/${allocationLot}/corrections`, "POST", correction, 409, "manager");
  const allocationDetail = await request(`/v1/harvest/lots/${allocationLot}`);
  assert.equal(allocationDetail.item.allocationRun.allocationCount, 2);
  const allocationsPage = await request(`/v1/harvest/allocations?farmId=${farmId}&treeId=${allocationTreeId}&season=2026-main`, "GET", undefined, 200, "manager");
  assert.equal(allocationsPage.total, 2);
  const fixedCustomerDashboard = await request("/v1/me/dashboard", "GET", undefined, 200, "customer");
  const shareCustomerDashboard = await request("/v1/me/dashboard", "GET", undefined, 200, "customer-two");
  assert.equal(fixedCustomerDashboard.harvests.length, 1); assert.equal(fixedCustomerDashboard.harvests[0].data.allocatedGrams, 2000);
  assert.equal(shareCustomerDashboard.harvests.length, 1); assert.equal(shareCustomerDashboard.harvests[0].data.allocatedGrams, 4500);
  assert.equal((await db.select().from(harvestAllocationRuns).where(eq(harvestAllocationRuns.lotId, allocationLot))).length, 1);
  assert.equal((await db.select().from(harvestAllocations).where(eq(harvestAllocations.orderId, fixedOrderId)))[0]?.entitlementGrams, 2000);
  const allocationReport = await operationsReport({
    id: person("manager").id, authId: "verification", displayName: "Manager", profile: {},
    grants: [{ role: "farm-manager", scope: farmId }], recentMfa: true,
  }, { mode: "live", from: "2026-03-15", to: "2026-03-15" });
  assert.equal(allocationReport.metrics.find(metric => metric.key === "harvest-customer-allocations")?.value, 2);
  assert.equal(allocationReport.metrics.find(metric => metric.key === "harvest-allocated-grams")?.value, 6500);
  const testReport = await operationsReport({
    id: person("manager").id, authId: "verification", displayName: "Manager", profile: {},
    grants: [{ role: "farm-manager", scope: farmId }], recentMfa: true,
  }, { mode: "test", from: "2026-03-15", to: "2026-03-15" });
  assert.equal(testReport.metrics.some(metric => metric.key === "harvest-allocated-grams"), false);

  const giftLot = await createVerifiedLot(giftTreeId, "LOT-GIFT-ALLOC-01");
  const giftRun = await request(`/v1/harvest/lots/${giftLot}/allocate`, "POST", {
    reason: "Allocate the verified harvest to each paid gift certificate.",
  }, 201, "second-manager");
  assert.equal(giftRun.eligibleOrderCount, 0);
  assert.equal(giftRun.eligibleGiftCertificateCount, 2);
  assert.equal(giftRun.allocationCount, 2);
  assert.equal(giftRun.allocatedGrams, 4000);
  assert.equal(giftRun.unallocatedGrams, 5000);
  assert.deepEqual(giftRun.giftItems.map((item: any) => item.allocatedGrams), [2000, 2000]);
  assert.equal((await db.select().from(giftAllocations).where(eq(giftAllocations.orderId, giftOrderId)))[0]?.certificateSequenceStart, 1);
  assert.equal((await db.select().from(giftHarvestAllocations).where(eq(giftHarvestAllocations.giftOrderId, giftOrderId))).length, 2);
  const firstGiftCertificate = (await db.select().from(giftCertificates).where(eq(giftCertificates.orderId, giftOrderId))
    .orderBy(asc(giftCertificates.sequence)))[0]!;
  await db.update(giftCertificates).set({
    claimedBy: person("customer").id, claimedAt: new Date("2026-03-15T10:00:00+05:30"),
    recipientName: "Gift recipient", fulfilment: "delivery",
  }).where(eq(giftCertificates.id, firstGiftCertificate.id));
  const myGifts = await request("/v1/me/gifts", "GET", undefined, 200, "customer");
  assert.equal(myGifts.length, 1);
  assert.equal(myGifts[0].allocations.length, 1);
  assert.equal(myGifts[0].allocations[0].allocatedGrams, 2000);
  assert.equal(myGifts[0].allocations[0].certificateSequence, 1);
  const claimedGiftAllocation = giftRun.giftItems.find((item: any) => item.certificateSequence === 1)!;
  const giftPackage = await request("/v1/harvest/fulfilments", "POST", {
    allocationType: "gift", allocationId: claimedGiftAllocation.id,
    quantityGrams: 2000, packageReference: "GFT-PACK-01", reason: "Pack the claimed recipient's measured harvest.",
  }, 201, "second-manager");
  assert.equal(giftPackage.item.status, "packed");
  await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/evidence/uploads`, "POST", {
    name: "No MFA.png", size: 24, contentType: "image/png", action: "packing",
  }, 403, "no-mfa");
  const fulfillmentPhoto = await uploadFulfilmentPhoto(giftPackage.item.id, "packing");
  assert.equal(fulfillmentPhoto.status, "ready");
  assert.match(fulfillmentPhoto.sha256, /^[a-f0-9]{64}$/);
  const fulfillmentEvidence = await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/evidence`, "GET");
  assert.equal(fulfillmentEvidence.items[0].id, fulfillmentPhoto.id);
  assert.match(fulfillmentEvidence.items[0].fileUrl, /\/evidence\/.+\/file$/);
  const privateFulfilmentPhoto = await fetch(`${base}/v1/harvest/fulfilments/${giftPackage.item.id}/evidence/${fulfillmentPhoto.id}/file`, {
    headers: { "x-isolated-persona": "second-manager" },
  });
  assert.equal(privateFulfilmentPhoto.status, 200);
  assert.equal(privateFulfilmentPhoto.headers.get("content-type"), "image/webp");
  assert.equal(privateFulfilmentPhoto.headers.get("cache-control"), "private, no-store");
  assert.equal(createHash("sha256").update(Buffer.from(await privateFulfilmentPhoto.arrayBuffer())).digest("hex"), fulfillmentPhoto.sha256);
  await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/evidence`, "GET", undefined, 403, "customer");
  await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/evidence/${fulfillmentPhoto.id}/file`, "GET", undefined, 403, "other-farm");
  await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/transition`, "POST", {
    action: "ready", reason: "Quality and package weight checked.",
  }, 200, "second-manager");
  await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/transition`, "POST", {
    action: "dispatch", reason: "Dispatch requires carrier and tracking details.",
  }, 400, "second-manager");
  const dispatched = await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/transition`, "POST", {
    action: "dispatch", reason: "Handed package to the recorded carrier.",
    carrierName: "Farm Carrier", trackingReference: "TRACK-1001",
  }, 200, "second-manager");
  assert.equal(dispatched.item.status, "dispatched");
  await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/transition`, "POST", {
    action: "delivered", reason: "Delivery needs a proof reference.",
  }, 400, "second-manager");
  const delivered = await request(`/v1/harvest/fulfilments/${giftPackage.item.id}/transition`, "POST", {
    action: "delivered", reason: "Carrier confirmed delivery to recipient.",
    evidenceReference: "POD-IMAGE-1001",
  }, 200, "second-manager");
  assert.equal(delivered.item.status, "delivered");
  const myShipments = await request("/v1/me/harvest-fulfilments", "GET", undefined, 200, "customer");
  assert.equal(myShipments.total, 2);
  assert.equal(myShipments.items.find((item: any) => item.trackingReference === "TRACK-1001")?.status, "delivered");
  assert.equal(JSON.stringify(myShipments).includes(person("customer").phone), false);
  await request(`/v1/me/harvest-fulfilments/${giftPackage.item.id}/receipt`, "POST", undefined, 404, "customer-two");
  const received = await request(`/v1/me/harvest-fulfilments/${giftPackage.item.id}/receipt`, "POST", undefined, 200, "customer");
  assert.equal(received.item.status, "received");
  await request(`/v1/me/harvest-fulfilments/${giftPackage.item.id}/receipt`, "POST", undefined, 200, "customer");
  const pickupReceipt = await request(`/v1/me/harvest-fulfilments/${pickupPackage.item.id}/receipt`, "POST", undefined, 200, "customer");
  assert.equal(pickupReceipt.item.status, "received");
  const fulfilmentReport = await operationsReport({
    id: person("manager").id, authId: "verification", displayName: "Manager", profile: {},
    grants: [{ role: "farm-manager", scope: farmId }], recentMfa: true,
  }, { mode: "live" });
  const fulfilmentMetric = (key: string) => fulfilmentReport.metrics.find(metric => metric.key === key)?.value;
  assert.equal(fulfilmentMetric("fulfilment-packed"), 2);
  assert.equal(fulfilmentMetric("fulfilment-ready"), 2);
  assert.equal(fulfilmentMetric("fulfilment-dispatched"), 1);
  assert.equal(fulfilmentMetric("fulfilment-delivered"), 1);
  assert.equal(fulfilmentMetric("fulfilment-collected"), 1);
  assert.equal(fulfilmentMetric("fulfilment-customer-receipts"), 2);
  assert.equal(fulfilmentMetric("fulfilment-open-exceptions"), 0);
  const unrelatedFarmReport = await operationsReport({
    id: person("other-farm").id, authId: "verification", displayName: "Other farm manager", profile: {},
    grants: [{ role: "farm-manager", scope: otherFarmId }], recentMfa: true,
  }, { mode: "live" });
  assert.equal(unrelatedFarmReport.metrics.find(metric => metric.key === "fulfilment-packed")?.value, 0);
  assert.match(fulfilmentReport.limitations.join(" "), /not independent carrier confirmation/i);
  await request("/v1/harvest/fulfilments", "POST", {
    allocationType: "gift", allocationId: claimedGiftAllocation.id,
    quantityGrams: 1, packageReference: "GFT-PACK-02", reason: "Prevent packaging above the saved entitlement.",
  }, 409, "second-manager");
  const giftCapReport = await operationsReport({
    id: person("manager").id, authId: "verification", displayName: "Manager", profile: {},
    grants: [{ role: "farm-manager", scope: farmId }], recentMfa: true,
  }, { mode: "live", from: "2026-03-15", to: "2026-03-15" });
  assert.equal(giftCapReport.metrics.find(metric => metric.key === "harvest-customer-allocations")?.value, 4);
  assert.equal(giftCapReport.metrics.find(metric => metric.key === "harvest-allocated-grams")?.value, 10500);
  await db.update(giftOrders).set({ campaignSnapshot: {
    title: "Mango Harvest Gift", version: 1, occasion: "Celebration", message: "", allocationMode: "yield-pool",
  } }).where(eq(giftOrders.id, giftOrderId));
  const giftNextLot = await createVerifiedLot(giftTreeId, "LOT-GIFT-ALLOC-02");
  const cappedGiftRun = await request(`/v1/harvest/lots/${giftNextLot}/allocate`, "POST", {
    reason: "Confirm each gift certificate's fixed quantity is capped across harvests.",
  }, 201, "second-manager");
  assert.equal(cappedGiftRun.eligibleGiftCertificateCount, 2);
  assert.equal(cappedGiftRun.allocationCount, 0);
  assert.equal(cappedGiftRun.allocatedGrams, 0);
  console.log("PASS gift harvest is allocated to each paid QR, visible after claim and capped, then tracked through packing, delivery and customer receipt");

  const nextLot = await createVerifiedLot(allocationTreeId, "LOT-ALLOC-02");
  const nextAllocation = await request(`/v1/harvest/lots/${nextLot}/allocate`, "POST", { reason: "Allocate the next verified harvest under remaining terms." }, 201, "second-manager");
  assert.equal(nextAllocation.items.some((item: any) => item.orderId === fixedOrderId), false);
  assert.equal(nextAllocation.items.find((item: any) => item.orderId === shareOrderId)?.allocatedGrams, 4500);
  assert.equal(nextAllocation.allocatedGrams, 4500); assert.equal(nextAllocation.unallocatedGrams, 4500);
  assert.equal((await db.select().from(harvestAllocations).where(eq(harvestAllocations.orderId, fixedOrderId))).reduce((sum, item) => sum + item.allocatedGrams, 0), 2000);
  console.log("PASS verified-harvest allocation applies exact approved fixed/share terms, whole-gram rounding and fixed entitlement caps");
  console.log("PASS allocation metrics are harvest-date/farm scoped and never leak into test-mode reports");
  console.log("PASS allocation run is idempotent, farm-scoped, MFA-protected, correction-locked and visible only in each customer's dashboard");

  const testOnlyLot = await createVerifiedLot(testOnlyTreeId, "LOT-TEST-ONLY");
  const testOnlyRun = await request(`/v1/harvest/lots/${testOnlyLot}/allocate`, "POST", { reason: "Confirm test-mode orders are excluded from live yield." }, 201, "second-manager");
  assert.equal(testOnlyRun.eligibleOrderCount, 0); assert.equal(testOnlyRun.allocationCount, 0); assert.equal(testOnlyRun.allocatedGrams, 0);
  const testOnlyReplay = await request(`/v1/harvest/lots/${testOnlyLot}/allocate`, "POST", { reason: "Retry the test-only harvest processing." }, 200, "second-manager");
  assert.equal(testOnlyReplay.created, false); assert.equal(testOnlyReplay.runId, testOnlyRun.runId);
  await request(`/v1/harvest/lots/${testOnlyLot}/corrections`, "POST", correction, 409, "manager");
  const saleLot = await createVerifiedLot(saleTreeId, "LOT-SALE-SETTLEMENT");
  await request(`/v1/harvest/lots/${saleLot}/allocate`, "POST", { reason: "Sale proceeds need separate approved settlement rules." }, 409, "second-manager");
  assert.equal((await db.select().from(harvestAllocationRuns).where(eq(harvestAllocationRuns.lotId, saleLot))).length, 0);
  const sameDayLot = await createVerifiedLot(sameDayTreeId, "LOT-SAME-DAY-ORDER");
  await request(`/v1/harvest/lots/${sameDayLot}/allocate`, "POST", { reason: "Same-day order time is ambiguous for a date-only harvest record." }, 409, "second-manager");
  const timedLot = await createVerifiedLot(sameDayTreeId, "LOT-SAME-DAY-TIMED", "13:00");
  const timedRun = await request(`/v1/harvest/lots/${timedLot}/allocate`, "POST", { reason: "Use the recorded India-local harvest time to verify the plan window." }, 201, "second-manager");
  assert.equal(timedRun.eligibleOrderCount, 1); assert.equal(timedRun.allocatedGrams, 4500);
  console.log("PASS test-mode orders never receive live harvest; sale-settlement and same-day timing ambiguity block allocation");
  console.log("Harvest ledger verification passed in an isolated private schema; no live farm or customer data changed.");
} finally {
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  const uploaded = await db.select({ sourcePath: fieldTaskEvidence.sourcePath, objectPath: fieldTaskEvidence.objectPath }).from(fieldTaskEvidence).catch(() => []);
  const harvestUploaded = await db.select({
    sourcePath: harvestLotEvidence.sourcePath, objectPath: harvestLotEvidence.objectPath,
  }).from(harvestLotEvidence).catch(() => []);
  const storage = new ObjectStorageService();
  for (const path of new Set([
    ...uploaded.flatMap(item => [item.sourcePath, item.objectPath]),
    ...harvestUploaded.flatMap(item => [item.sourcePath, item.objectPath]),
  ].filter((value): value is string => !!value))) {
    await storage.getObjectEntityFile(path).then(file => file.delete({ ignoreNotFound: true })).catch(() => undefined);
  }
  pool.options.options = priorOptions ?? "";
  await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
  admin.release();
}
