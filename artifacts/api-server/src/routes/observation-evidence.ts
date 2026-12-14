import { createHash } from "node:crypto";
import { basename } from "node:path";
import rateLimit from "express-rate-limit";
import sharp from "sharp";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { Router, type IRouter, type Response } from "express";
import {
  auditEvents, db, observationEvidence, platformUsers, workflowRecords,
  type WorkflowRecord,
} from "@workspace/db";
import {
  CompleteObservationEvidenceUploadParams, CompleteObservationEvidenceUploadResponse,
  DownloadObservationEvidenceParams, ListObservationEvidenceParams, ListObservationEvidenceResponse,
  RequestObservationEvidenceUploadBody, RequestObservationEvidenceUploadParams,
  RequestObservationEvidenceUploadResponse, ListAssessmentEvidenceParams, ListAssessmentEvidenceResponse,
  RequestAssessmentEvidenceUploadParams, RequestAssessmentEvidenceUploadBody, RequestAssessmentEvidenceUploadResponse,
  CompleteAssessmentEvidenceUploadParams, CompleteAssessmentEvidenceUploadResponse, DownloadAssessmentEvidenceParams,
} from "@workspace/api-zod";
import { actor, can, identify, PlatformError, requireMfa, visibleScope } from "../lib/platform/access";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import { clearTemporaryObservationEvidenceSource, expirePendingObservationEvidenceUpload } from "../lib/platform/observation-evidence-cleanup";
import { modules } from "../lib/platform/modules";
import { ownOrder } from "../lib/platform/adoption-orders";
import { calendarDate, businessDay } from "../lib/platform/adoption-eligibility";

const router: IRouter = Router();
const storage = new ObjectStorageService();
type EvidenceModuleKey = "updates" | "assessments";
const moduleFor = (key: EvidenceModuleKey) => modules.find(item => item.key === key)!;
const module = moduleFor("updates");
const uploadLimit = rateLimit({ windowMs: 60 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });
const completeLimit = rateLimit({ windowMs: 60 * 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false });

router.use("/v1/workspace/updates/records/:observationId/evidence", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.use("/v1/workspace/assessments/records/:assessmentId/evidence", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.use("/v1/me/adoptions/:id/passport/observations/:observationId/evidence", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.use("/v1/workspace/updates/records/:observationId/evidence/uploads", uploadLimit);
router.use("/v1/workspace/updates/records/:observationId/evidence/:evidenceId/complete", completeLimit);
router.use("/v1/workspace/assessments/records/:assessmentId/evidence/uploads", uploadLimit);
router.use("/v1/workspace/assessments/records/:assessmentId/evidence/:evidenceId/complete", completeLimit);

function safeName(input: string) {
  const name = basename(input.trim()).replace(/[^\p{L}\p{N}._ -]/gu, "").slice(0, 180);
  return name || "field-photo";
}

function privateObservationDestination(observationId: string, evidenceId: string, moduleKey: EvidenceModuleKey) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private field-photo storage is not connected.");
  const prefix = moduleKey === "assessments" ? "assessment-evidence" : "observation-evidence";
  const suffix = `${prefix}/${observationId}/${evidenceId}.webp`;
  const objectPath = `/objects/${suffix}`;
  return { objectPath, file: objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/")) };
}

function evidenceDTO(
  row: typeof observationEvidence.$inferSelect,
  names: Map<string, string>,
  currentUserId: string,
  observationId: string,
  moduleKey: EvidenceModuleKey,
) {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    sourceVersion: row.sourceVersion,
    byteSize: row.byteSize,
    sha256: row.sha256,
    reviewReason: row.reviewReason,
    uploadedByName: names.get(row.uploaderId) ?? "Staff member",
    reviewerName: row.reviewerId ? names.get(row.reviewerId) ?? null : null,
    ownedByMe: row.uploaderId === currentUserId,
    createdAt: row.createdAt,
    reviewedAt: row.reviewedAt,
    fileUrl: row.objectPath && row.sha256
      ? `/api/v1/workspace/${moduleKey}/records/${observationId}/evidence/${row.id}/file`
      : null,
  };
}

async function scopedEvidenceRecord(observationId: string, a: ReturnType<typeof actor>, moduleKey: EvidenceModuleKey): Promise<WorkflowRecord> {
  const module = moduleFor(moduleKey);
  const [record] = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, observationId),
    eq(workflowRecords.module, moduleKey),
    visibleScope(a, module),
  ));
  if (!record) throw new PlatformError(404, moduleKey === "assessments" ? "Agronomy assessment not found." : "Field observation not found.");
  return record;
}
const scopedObservation = (observationId: string, a: ReturnType<typeof actor>) =>
  scopedEvidenceRecord(observationId, a, "updates");

async function approvedObservationSourceVersion(record: WorkflowRecord): Promise<number | null> {
  if (record.module !== "updates" || record.status !== "approved" || !record.treeId ||
      !calendarDate(String(record.data.capturedAt)) || String(record.data.capturedAt) > businessDay()) return null;
  const reviews = await db.select().from(auditEvents).where(and(
    eq(auditEvents.recordId, record.id), eq(auditEvents.module, "updates"),
    eq(auditEvents.action, "transitioned"),
  )).orderBy(desc(auditEvents.createdAt));
  const approval = reviews.find(event =>
    event.actorId !== record.createdBy && event.after?.status === "approved" &&
    event.after?.version === record.version,
  );
  if (!approval || typeof approval.before?.version !== "number") return null;
  const submissionVersion = approval.before.version;
  const submission = reviews.find(event =>
    event.after?.status === "submitted" &&
    event.after?.version === submissionVersion &&
    typeof event.before?.version === "number" &&
    event.after?.version === event.before.version + 1,
  );
  return submission && typeof submission.before?.version === "number" ? submission.before.version : null;
}

async function sendPrivatePhoto(
  res: Response,
  row: typeof observationEvidence.$inferSelect,
) {
  if (!row.objectPath || !row.sha256 || row.status === "pending") {
    throw new PlatformError(404, "Private field photo not found.");
  }
  let file;
  try { file = await storage.getObjectEntityFile(row.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Private field photo not found.");
    throw new PlatformError(503, "Private field-photo storage is temporarily unavailable.");
  }
  let bytes: Buffer;
  try { [bytes] = await file.download(); }
  catch { throw new PlatformError(503, "Private field-photo storage is temporarily unavailable."); }
  if (bytes.length !== row.byteSize || createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
    throw new PlatformError(409, "The stored field photo failed its integrity check.");
  }
  res.set({
    "Content-Type": "image/webp",
    "Content-Disposition": 'inline; filename="field-evidence.webp"',
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  }).send(bytes);
}

function canManageAssessmentEvidence(a: ReturnType<typeof actor>, record: WorkflowRecord) {
  return !!record.farmId && (
    record.assigneeId === a.id ||
    can(a, ["administrator", "super-administrator", "farm-manager"], record.farmId)
  );
}

async function listAssessmentEvidence(assessmentId: string, a: ReturnType<typeof actor>) {
  const record = await scopedEvidenceRecord(assessmentId, a, "assessments");
  const rows = await db.select().from(observationEvidence)
    .where(eq(observationEvidence.observationId, record.id))
    .orderBy(desc(observationEvidence.createdAt));
  const ids = [...new Set(rows.flatMap(row => [row.uploaderId, ...(row.reviewerId ? [row.reviewerId] : [])]))];
  const people = ids.length ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(inArray(platformUsers.id, ids)) : [];
  const names = new Map(people.map(person => [person.id, person.displayName]));
  const editable = ["draft", "rejected"].includes(record.status);
  return ListObservationEvidenceResponse.parse({
    items: rows.map(row => evidenceDTO(row, names, a.id, record.id, "assessments")),
    canUpload: editable && !!record.treeId && canManageAssessmentEvidence(a, record) && a.recentMfa,
    canReview: record.status === "submitted" && a.recentMfa &&
      record.createdBy !== a.id && can(a, moduleFor("assessments").reviewRoles ?? [], record.farmId),
  });
}

async function requestAssessmentEvidence(
  assessmentId: string,
  input: ReturnType<typeof RequestObservationEvidenceUploadBody.parse>,
  a: ReturnType<typeof actor>,
) {
  const record = await scopedEvidenceRecord(assessmentId, a, "assessments");
  if (!record.farmId || !record.treeId || !canManageAssessmentEvidence(a, record)) {
    throw new PlatformError(403, "Only the assigned agronomist or authorized farm staff can add assessment photos.");
  }
  requireMfa(a);
  if (!["draft", "rejected"].includes(record.status)) throw new PlatformError(409, "Photos can only be added to a draft assessment.");
  const [tree] = await db.select({ id: workflowRecords.id }).from(workflowRecords).where(and(
    eq(workflowRecords.id, record.treeId), eq(workflowRecords.module, "trees"), eq(workflowRecords.farmId, record.farmId),
  ));
  if (!tree) throw new PlatformError(409, "The assessment no longer points to a tree in this farm.");
  let uploadUrl: string;
  try { uploadUrl = await storage.getObjectEntityUploadURL(); }
  catch { throw new PlatformError(503, "Private assessment-photo storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421891)`);
    const [current] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, record.id)).for("update");
    if (!current || current.version !== record.version || !["draft", "rejected"].includes(current.status)) {
      throw new PlatformError(409, "This assessment changed. Reload before uploading a photo.");
    }
    const [active] = await tx.select({ total: count() }).from(observationEvidence).where(and(
      eq(observationEvidence.observationId, record.id), eq(observationEvidence.sourceVersion, record.version),
      inArray(observationEvidence.status, ["pending", "ready"]),
    ));
    if (Number(active?.total ?? 0) >= 8) throw new PlatformError(409, "An assessment allows up to 8 photos for each draft version.");
    const [created] = await tx.insert(observationEvidence).values({
      observationId: record.id, sourceVersion: record.version, uploaderId: a.id,
      name: safeName(input.name), sourcePath,
      originalContentType: input.contentType, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private assessment-photo upload.");
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "assessment-evidence-upload-requested", module: "assessments",
      recordId: record.id, reason: "Requested a private agronomy assessment photo upload.",
      after: { evidenceId: created.id, sourceVersion: record.version, size: input.size, contentType: input.contentType },
    });
    return created;
  });
  return RequestObservationEvidenceUploadResponse.parse({ id: row.id, uploadUrl });
}

async function completeAssessmentEvidence(
  assessmentId: string,
  evidenceId: string,
  a: ReturnType<typeof actor>,
) {
  const record = await scopedEvidenceRecord(assessmentId, a, "assessments");
  if (!record.farmId || !canManageAssessmentEvidence(a, record)) {
    throw new PlatformError(403, "Only the assigned agronomist or authorized farm staff can complete this upload.");
  }
  requireMfa(a);
  if (!["draft", "rejected"].includes(record.status)) throw new PlatformError(409, "This assessment no longer accepts photos.");
  const [row] = await db.select().from(observationEvidence).where(and(
    eq(observationEvidence.id, evidenceId), eq(observationEvidence.observationId, record.id),
  ));
  if (!row || row.uploaderId !== a.id) throw new PlatformError(404, "Assessment photo upload not found.");
  if (row.sourceVersion !== record.version) throw new PlatformError(409, "The assessment changed after this photo upload began.");
  if (row.status === "ready") {
    const people = await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
      .from(platformUsers).where(eq(platformUsers.id, row.uploaderId));
    return CompleteObservationEvidenceUploadResponse.parse(
      evidenceDTO(row, new Map(people.map(p => [p.id, p.displayName])), a.id, record.id, "assessments"),
    );
  }
  if (row.status !== "pending") throw new PlatformError(409, "This assessment-photo upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await expirePendingObservationEvidenceUpload(row);
    throw new PlatformError(409, "This upload expired. Choose the photo again.");
  }
  let source;
  try { source = await storage.getObjectEntityFile(row.sourcePath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The photo has not finished uploading.");
    throw new PlatformError(503, "Private assessment-photo storage is temporarily unavailable.");
  }
  let clean: Buffer;
  try {
    const [bytes] = await source.download();
    const decoder = sharp(bytes, { limitInputPixels: 36_000_000, failOn: "error" });
    const header = await decoder.metadata();
    if (!header.format || !["jpeg", "png", "webp"].includes(header.format)) throw new Error("Unsupported image");
    clean = await decoder.rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    if (clean.length > 10_485_760) throw new Error("Sanitized image exceeds size limit");
  } catch {
    const reason = "This file could not be validated as a supported assessment photo. Choose the photo again.";
    await db.transaction(async tx => {
      const [rejected] = await tx.update(observationEvidence).set({ status: "rejected", reviewReason: reason })
        .where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.status, "pending"))).returning();
      if (rejected) await tx.insert(auditEvents).values({
        actorId: a.id, action: "assessment-evidence-upload-rejected", module: "assessments", recordId: record.id,
        reason, before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
      });
    });
    await clearTemporaryObservationEvidenceSource(row.id, row.sourcePath);
    throw new PlatformError(400, "Use a valid JPEG, PNG or WebP photo up to 10 MB and 36 megapixels.");
  }
  const destination = privateObservationDestination(record.id, row.id, "assessments");
  const sha256 = createHash("sha256").update(clean).digest("hex");
  const [reserved] = await db.update(observationEvidence).set({ objectPath: destination.objectPath })
    .where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.status, "pending"))).returning();
  if (!reserved) throw new PlatformError(409, "This assessment-photo upload changed while being processed.");
  try {
    await destination.file.save(clean, {
      resumable: false,
      metadata: { contentType: "image/webp", cacheControl: "private,no-store", metadata: { sha256 } },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    const [existing] = await destination.file.getMetadata().then(result => result).catch(() => [null]);
    if (existing?.contentType !== "image/webp" || existing.metadata?.sha256 !== sha256) {
      throw new PlatformError(503, "We could not store the sanitized assessment photo. Retry the upload.");
    }
  }
  const [ready] = await db.update(observationEvidence).set({
    status: "ready", objectPath: destination.objectPath, byteSize: clean.length, sha256,
  }).where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.status, "pending"))).returning();
  if (!ready) throw new PlatformError(409, "This assessment photo upload changed while being processed.");
  await clearTemporaryObservationEvidenceSource(row.id, row.sourcePath);
  await db.insert(auditEvents).values({
    actorId: a.id, module: "assessments", recordId: record.id,
    action: "assessment-evidence-upload-completed", reason: "Saved sanitized private agronomy assessment evidence.",
    after: { evidenceId: row.id, sourceVersion: record.version, byteSize: clean.length, sha256 },
  });
  return CompleteObservationEvidenceUploadResponse.parse(
    evidenceDTO(ready, new Map([[a.id, a.displayName]]), a.id, record.id, "assessments"),
  );
}

router.get("/v1/workspace/updates/records/:observationId/evidence", async (req, res): Promise<void> => {
  const { observationId } = ListObservationEvidenceParams.parse(req.params);
  const a = actor(req);
  const record = await scopedObservation(observationId, a);
  const rows = await db.select().from(observationEvidence)
    .where(eq(observationEvidence.observationId, record.id))
    .orderBy(desc(observationEvidence.createdAt));
  const ids = [...new Set(rows.flatMap(row => [row.uploaderId, ...(row.reviewerId ? [row.reviewerId] : [])]))];
  const people = ids.length ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(inArray(platformUsers.id, ids)) : [];
  const names = new Map(people.map(person => [person.id, person.displayName]));
  const editable = ["draft", "rejected"].includes(record.status);
  const result = {
    items: rows.map(row => evidenceDTO(row, names, a.id, record.id, "updates")),
    canUpload: editable && !!record.treeId && !!record.farmId && a.recentMfa && can(a, module.createRoles, record.farmId),
    canReview: record.status === "submitted" && a.recentMfa &&
      record.createdBy !== a.id && can(a, module.reviewRoles ?? [], record.farmId),
  };
  res.json(ListObservationEvidenceResponse.parse(result));
});

router.post("/v1/workspace/updates/records/:observationId/evidence/uploads", async (req, res): Promise<void> => {
  const { observationId } = RequestObservationEvidenceUploadParams.parse(req.params);
  const input = RequestObservationEvidenceUploadBody.parse(req.body);
  const a = actor(req);
  const record = await scopedObservation(observationId, a);
  if (!record.farmId || !record.treeId || !can(a, module.createRoles, record.farmId)) {
    throw new PlatformError(403, "You cannot attach field photos to this observation.");
  }
  requireMfa(a);
  if (!["draft", "rejected"].includes(record.status)) throw new PlatformError(409, "Photos can only be added to a draft observation.");
  const [tree] = await db.select({ id: workflowRecords.id }).from(workflowRecords).where(and(
    eq(workflowRecords.id, record.treeId), eq(workflowRecords.module, "trees"), eq(workflowRecords.farmId, record.farmId),
  ));
  if (!tree) throw new PlatformError(409, "The observation no longer points to a tree in this farm.");
  let uploadUrl: string;
  try { uploadUrl = await storage.getObjectEntityUploadURL(); }
  catch { throw new PlatformError(503, "Private field-photo storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421891)`);
    const [current] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, record.id)).for("update");
    if (!current || current.version !== record.version || !["draft", "rejected"].includes(current.status)) {
      throw new PlatformError(409, "This observation changed. Reload before uploading a photo.");
    }
    const [active] = await tx.select({ total: count() }).from(observationEvidence).where(and(
      eq(observationEvidence.observationId, record.id), eq(observationEvidence.sourceVersion, record.version),
      inArray(observationEvidence.status, ["pending", "ready"]),
    ));
    if (Number(active?.total ?? 0) >= 8) throw new PlatformError(409, "An observation allows up to 8 photos for each draft version.");
    const [created] = await tx.insert(observationEvidence).values({
      observationId: record.id, sourceVersion: record.version, uploaderId: a.id,
      name: safeName(input.name), sourcePath,
      originalContentType: input.contentType, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private field-photo upload.");
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "observation-evidence-upload-requested", module: "updates",
      recordId: record.id, reason: "Requested a private field-photo upload.",
      after: { evidenceId: created.id, sourceVersion: record.version, size: input.size, contentType: input.contentType },
    });
    return created;
  });
  res.status(201).json(RequestObservationEvidenceUploadResponse.parse({ id: row.id, uploadUrl }));
});

router.post("/v1/workspace/updates/records/:observationId/evidence/:evidenceId/complete", async (req, res): Promise<void> => {
  const params = CompleteObservationEvidenceUploadParams.parse(req.params);
  const a = actor(req);
  const record = await scopedObservation(params.observationId, a);
  if (!record.farmId || !can(a, module.createRoles, record.farmId)) throw new PlatformError(403, "You cannot complete this photo upload.");
  requireMfa(a);
  if (!["draft", "rejected"].includes(record.status)) throw new PlatformError(409, "This observation no longer accepts photos.");
  const [row] = await db.select().from(observationEvidence).where(and(
    eq(observationEvidence.id, params.evidenceId), eq(observationEvidence.observationId, record.id),
  ));
  if (!row || row.uploaderId !== a.id) throw new PlatformError(404, "Field photo upload not found.");
  if (row.sourceVersion !== record.version) throw new PlatformError(409, "The observation changed after this photo upload began.");
  if (row.status === "ready") {
    const people = await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
      .from(platformUsers).where(eq(platformUsers.id, row.uploaderId));
     res.json(CompleteObservationEvidenceUploadResponse.parse(evidenceDTO(row, new Map(people.map(p => [p.id, p.displayName])), a.id, record.id, "updates")));
    return;
  }
  if (row.status !== "pending") throw new PlatformError(409, "This field-photo upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await expirePendingObservationEvidenceUpload(row);
    throw new PlatformError(409, "This upload expired. Choose the photo again.");
  }
  let source;
  try { source = await storage.getObjectEntityFile(row.sourcePath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The photo has not finished uploading.");
    throw new PlatformError(503, "Private field-photo storage is temporarily unavailable.");
  }
  let clean: Buffer;
  try {
    const [metadata] = await source.getMetadata();
    if (Number(metadata.size) !== row.originalByteSize || Number(metadata.size) > 10_485_760 || metadata.contentType !== row.originalContentType) {
      throw new Error("Upload metadata mismatch");
    }
    const [bytes] = await source.download();
    const decoder = sharp(bytes, { limitInputPixels: 36_000_000, failOn: "error" });
    const header = await decoder.metadata();
    if (!header.format || !["jpeg", "png", "webp"].includes(header.format)) throw new Error("Unsupported image");
    clean = await decoder.rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    if (clean.length > 10_485_760) throw new Error("Sanitized image exceeds size limit");
  } catch {
    const reason = "This file could not be validated as a supported field photo. Choose the photo again.";
    await db.transaction(async tx => {
      const [rejected] = await tx.update(observationEvidence).set({ status: "rejected", reviewReason: reason })
        .where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.status, "pending"))).returning();
      if (rejected) await tx.insert(auditEvents).values({
        actorId: a.id, action: "observation-evidence-upload-rejected", module: "updates", recordId: record.id,
        reason, before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
      });
    });
    await clearTemporaryObservationEvidenceSource(row.id, row.sourcePath);
    throw new PlatformError(400, "Use a valid JPEG, PNG or WebP photo up to 10 MB and 36 megapixels.");
  }
  const destination = privateObservationDestination(record.id, row.id, "updates");
  const sha256 = createHash("sha256").update(clean).digest("hex");
  const [reserved] = await db.update(observationEvidence).set({ objectPath: destination.objectPath })
    .where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.status, "pending"))).returning();
  if (!reserved) throw new PlatformError(409, "This field-photo upload changed while being processed.");
  try {
    await destination.file.save(clean, {
      resumable: false,
      metadata: { contentType: "image/webp", cacheControl: "private,no-store", metadata: { sha256 } },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    const [existing] = await destination.file.getMetadata().then(result => result).catch(() => [null]);
    if (existing?.contentType !== "image/webp" || existing.metadata?.sha256 !== sha256) {
      throw new PlatformError(503, "We could not store the sanitized field photo. Retry the upload.");
    }
  }
  const [ready] = await db.update(observationEvidence).set({
    status: "ready", objectPath: destination.objectPath, byteSize: clean.length, sha256,
  }).where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.status, "pending"))).returning();
  if (!ready) throw new PlatformError(409, "This photo upload changed while being processed.");
  await clearTemporaryObservationEvidenceSource(row.id, row.sourcePath);
  await db.insert(auditEvents).values({
    actorId: a.id, module: "updates", recordId: record.id,
    action: "observation-evidence-upload-completed", reason: "Saved sanitized private field-photo evidence.",
    after: { evidenceId: row.id, sourceVersion: record.version, byteSize: clean.length, sha256 },
  });
  res.json(CompleteObservationEvidenceUploadResponse.parse(evidenceDTO(ready, new Map([[a.id, a.displayName]]), a.id, record.id, "updates")));
});

router.get("/v1/workspace/updates/records/:observationId/evidence/:evidenceId/file", async (req, res): Promise<void> => {
  const params = DownloadObservationEvidenceParams.parse(req.params);
  const a = actor(req);
  const record = await scopedObservation(params.observationId, a);
  const [row] = await db.select().from(observationEvidence).where(and(
    eq(observationEvidence.id, params.evidenceId), eq(observationEvidence.observationId, record.id),
  ));
  if (!row) throw new PlatformError(404, "Private field photo not found.");
  await sendPrivatePhoto(res, row);
});

router.get("/v1/workspace/assessments/records/:assessmentId/evidence", async (req, res): Promise<void> => {
  const { assessmentId } = ListAssessmentEvidenceParams.parse(req.params);
  res.json(ListAssessmentEvidenceResponse.parse(await listAssessmentEvidence(assessmentId, actor(req))));
});
router.post("/v1/workspace/assessments/records/:assessmentId/evidence/uploads", async (req, res): Promise<void> => {
  const { assessmentId } = RequestAssessmentEvidenceUploadParams.parse(req.params);
  const input = RequestAssessmentEvidenceUploadBody.parse(req.body);
  res.status(201).json(RequestAssessmentEvidenceUploadResponse.parse(
    await requestAssessmentEvidence(assessmentId, input, actor(req)),
  ));
});
router.post("/v1/workspace/assessments/records/:assessmentId/evidence/:evidenceId/complete", async (req, res): Promise<void> => {
  const params = CompleteAssessmentEvidenceUploadParams.parse(req.params);
  res.json(CompleteAssessmentEvidenceUploadResponse.parse(
    await completeAssessmentEvidence(params.assessmentId, params.evidenceId, actor(req)),
  ));
});
router.get("/v1/workspace/assessments/records/:assessmentId/evidence/:evidenceId/file", async (req, res): Promise<void> => {
  const params = DownloadAssessmentEvidenceParams.parse(req.params);
  const record = await scopedEvidenceRecord(params.assessmentId, actor(req), "assessments");
  const [row] = await db.select().from(observationEvidence).where(and(
    eq(observationEvidence.id, params.evidenceId), eq(observationEvidence.observationId, record.id),
  ));
  if (!row) throw new PlatformError(404, "Private assessment photo not found.");
  await sendPrivatePhoto(res, row);
});

router.get("/v1/me/adoptions/:id/passport/observations/:observationId/evidence/:evidenceId/file", async (req, res): Promise<void> => {
  const { id, observationId, evidenceId } = req.params;
  const order = await ownOrder(id!, actor(req).id);
  if (order.state !== "active" || !order.activatedAt) throw new PlatformError(404, "Private field photo not found.");
  const [record] = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, observationId!), eq(workflowRecords.module, "updates"),
    eq(workflowRecords.treeId, order.treeId), eq(workflowRecords.status, "approved"),
  ));
  const sourceVersion = record ? await approvedObservationSourceVersion(record) : null;
  if (!record || record.createdAt < order.activatedAt || sourceVersion === null) {
    throw new PlatformError(404, "Private field photo not found.");
  }
  const [row] = await db.select().from(observationEvidence).where(and(
    eq(observationEvidence.id, evidenceId!), eq(observationEvidence.observationId, record.id),
    eq(observationEvidence.status, "approved"), eq(observationEvidence.approvedVersion, record.version),
    eq(observationEvidence.sourceVersion, sourceVersion),
  ));
  if (!row) throw new PlatformError(404, "Private field photo not found.");
  await sendPrivatePhoto(res, row);
});

export default router;
