import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import rateLimit from "express-rate-limit";
import sharp from "sharp";
import { and, count, eq, inArray, sql } from "drizzle-orm";
import {
  db, fieldTaskEvidence, workflowRecords, auditEvents, careOrders,
} from "@workspace/db";
import {
  RequestTaskEvidenceUploadParams, RequestTaskEvidenceUploadBody, RequestTaskEvidenceUploadResponse,
  CompleteTaskEvidenceUploadParams, CompleteTaskEvidenceUploadResponse,
  ListTaskEvidenceParams, ListTaskEvidenceResponse,
  SubmitTaskEvidenceParams, SubmitTaskEvidenceBody, SubmitTaskEvidenceResponse,
  ReviewTaskEvidenceParams, ReviewTaskEvidenceBody, ReviewTaskEvidenceResponse,
  DownloadTaskEvidenceParams,
  VerifyTaskTreeQrScanParams, VerifyTaskTreeQrScanBody, VerifyTaskTreeQrScanResponse,
} from "@workspace/api-zod";
import { identify, actor, can, PlatformError, requireMfa } from "../lib/platform/access";
import { moduleByKey } from "../lib/platform/modules";
import { presentRecord } from "../lib/platform/records";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import { clearTemporaryTaskEvidenceSource, expirePendingTaskEvidenceUpload } from "../lib/platform/field-task-evidence-cleanup";
import { notify } from "../lib/platform/notifications";

const router: IRouter = Router();
const storage = new ObjectStorageService();
const tasks = moduleByKey("tasks")!;

router.use("/v1/workspace/tasks/:taskId/evidence", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
const uploadLimit = rateLimit({ windowMs: 60 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });
const completionLimit = rateLimit({ windowMs: 60 * 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false });
const treeScanLimit = rateLimit({ windowMs: 60 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });
router.use("/v1/workspace/tasks/:taskId/evidence/uploads", uploadLimit);
router.use("/v1/workspace/tasks/:taskId/evidence/:evidenceId/complete", completionLimit);
router.use("/v1/workspace/tasks/:taskId/tree-scan", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.use("/v1/workspace/tasks/:taskId/tree-scan", treeScanLimit);

function taskEvidenceDTO(row: typeof fieldTaskEvidence.$inferSelect, userId: string) {
  return {
    id: row.id, taskId: row.taskId, name: row.name, status: row.status,
    byteSize: row.byteSize ?? row.originalByteSize, createdAt: row.createdAt,
    submissionId: row.submissionId, reviewReason: row.reviewReason,
    ownedByMe: row.uploaderId === userId,
  };
}
function privateDestination(taskId: string, evidenceId: string) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private photo storage is not connected.");
  const suffix = `field-task-evidence/${taskId}/${evidenceId}/${randomUUID()}.webp`;
  const objectPath = `/objects/${suffix}`;
  const file = objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/"));
  return { objectPath, file };
}
async function findAuthorizedTask(user: ReturnType<typeof actor>, taskId: string, rowLock = false) {
  const query = db.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, taskId), eq(workflowRecords.module, "tasks"),
  ));
  const [task] = rowLock ? await query.for("update") : await query;
  if (!task || !task.farmId) throw new PlatformError(404, "Field task not found.");
  const assigned = task.assigneeId === user.id && can(user, ["farm-worker"], task.farmId);
  const reviewer = can(user, tasks.reviewRoles ?? [], task.farmId);
  if (!assigned && !reviewer) throw new PlatformError(404, "Field task not found.");
  return { task, assigned, reviewer };
}
router.post("/v1/workspace/tasks/:taskId/tree-scan", async (req, res): Promise<void> => {
  const { taskId } = VerifyTaskTreeQrScanParams.parse(req.params);
  const input = VerifyTaskTreeQrScanBody.parse(req.body);
  const user = actor(req);
  const result = await db.transaction(async tx => {
    const [task] = await tx.select().from(workflowRecords).where(and(
      eq(workflowRecords.id, taskId), eq(workflowRecords.module, "tasks"),
    )).for("update");
    if (!task || !task.farmId || task.assigneeId !== user.id || !can(user, ["farm-worker"], task.farmId)) {
      throw new PlatformError(404, "Field task not found.");
    }
    if (task.version !== input.taskVersion) throw new PlatformError(409, "This task changed. Refresh before scanning its tree.");
    if (task.status !== "in-progress") throw new PlatformError(409, "Tree scans are only available on in-progress tasks.");
    if (!task.treeId) throw new PlatformError(409, "This task has no assigned tree to verify.");
    const [scannedTree] = await tx.select({ id: workflowRecords.id, farmId: workflowRecords.farmId })
      .from(workflowRecords).where(and(eq(workflowRecords.id, input.scannedTreeId), eq(workflowRecords.module, "trees")));
    const matched = scannedTree?.id === task.treeId && scannedTree.farmId === task.farmId;
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "tasks", recordId: task.id, action: "field-tree-qr-scanned",
      reason: "Scanned a printed tree QR against the assigned field task.",
      after: { taskVersion: task.version, expectedTreeId: task.treeId, scannedTreeId: input.scannedTreeId, matched },
    });
    return { matched, scannedTreeId: input.scannedTreeId, expectedTreeId: task.treeId, taskVersion: task.version };
  });
  res.json(VerifyTaskTreeQrScanResponse.parse(result));
});
router.post("/v1/workspace/tasks/:taskId/evidence/uploads", async (req, res): Promise<void> => {
  const { taskId } = RequestTaskEvidenceUploadParams.parse(req.params);
  const input = RequestTaskEvidenceUploadBody.parse(req.body);
  const user = actor(req);
  const { task, assigned } = await findAuthorizedTask(user, taskId);
  if (!assigned || !can(user, ["farm-worker"], task.farmId) || task.status !== "in-progress") {
    throw new PlatformError(403, "Only the assigned worker can add photos to an in-progress task.");
  }
  if (!task.farmId) throw new PlatformError(409, "This task has no active farm assignment.");
  const name = input.name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 120) || "Field photo";
  let uploadURL: string;
  try { uploadURL = await storage.getObjectEntityUploadURL(); }
  catch { throw new PlatformError(503, "Private photo storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadURL);
  if (!/^\/objects\/uploads\/[a-f0-9-]+$/i.test(sourcePath)) {
    throw new PlatformError(503, "Private photo storage returned an invalid upload location.");
  }
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421891)`);
    const [active] = await tx.select({ total: count() }).from(fieldTaskEvidence).where(and(
      eq(fieldTaskEvidence.taskId, taskId), eq(fieldTaskEvidence.uploaderId, user.id),
      inArray(fieldTaskEvidence.status, ["pending", "ready", "submitted", "approved"]),
    ));
    if (Number(active?.total ?? 0) >= 8) throw new PlatformError(409, "This task allows up to 8 photos in an active submission.");
    const [created] = await tx.insert(fieldTaskEvidence).values({
      taskId, farmId: task.farmId!, uploaderId: user.id, name, sourcePath,
      originalContentType: input.contentType, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private photo upload.");
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "tasks", recordId: taskId, action: "field-evidence-upload-requested",
      reason: "Requested a private field photo upload.", after: { evidenceId: created.id, size: input.size, contentType: input.contentType },
    });
    return created;
  });
  res.status(201).json(RequestTaskEvidenceUploadResponse.parse({ id: row.id, uploadUrl: uploadURL }));
});

router.post("/v1/workspace/tasks/:taskId/evidence/:evidenceId/complete", async (req, res): Promise<void> => {
  const { taskId, evidenceId } = CompleteTaskEvidenceUploadParams.parse(req.params);
  const user = actor(req);
  const { task, assigned } = await findAuthorizedTask(user, taskId);
  if (!assigned || task.status !== "in-progress") throw new PlatformError(403, "Only the assigned worker can finish this task photo upload.");
  const [row] = await db.select().from(fieldTaskEvidence).where(and(
    eq(fieldTaskEvidence.id, evidenceId), eq(fieldTaskEvidence.taskId, taskId),
  ));
  if (!row || row.uploaderId !== user.id) throw new PlatformError(404, "Photo upload not found.");
  if (row.status === "ready" || row.status === "submitted" || row.status === "approved") {
    res.json(CompleteTaskEvidenceUploadResponse.parse(taskEvidenceDTO(row, user.id)));
    return;
  }
  if (row.status !== "pending") throw new PlatformError(409, "This upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    const expired = await expirePendingTaskEvidenceUpload({ id: row.id, taskId: row.taskId, sourcePath: row.sourcePath });
    if (!expired) {
      const [current] = await db.select().from(fieldTaskEvidence).where(eq(fieldTaskEvidence.id, row.id));
      if (current && ["ready", "submitted", "approved"].includes(current.status)) {
        res.json(CompleteTaskEvidenceUploadResponse.parse(taskEvidenceDTO(current, user.id)));
        return;
      }
    }
    throw new PlatformError(409, "This upload expired. Choose the photo again.");
  }
  let source;
  try { source = await storage.getObjectEntityFile(row.sourcePath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The photo has not finished uploading.");
    throw new PlatformError(503, "Private photo storage is temporarily unavailable.");
  }
  let clean: Buffer;
  try {
    const [metadata] = await source.getMetadata();
    if (Number(metadata.size) !== row.originalByteSize || Number(metadata.size) > 10_485_760 || metadata.contentType !== row.originalContentType) {
      throw new Error("Photo metadata does not match the upload request");
    }
    const [bytes] = await source.download();
    const decoder = sharp(bytes, { limitInputPixels: 36_000_000, failOn: "error" });
    const header = await decoder.metadata();
    if (!header.format || !["jpeg", "png", "webp"].includes(header.format)) throw new Error("Unsupported photo type");
    clean = await decoder.rotate().resize({ width: 2400, height: 2400, fit: "inside", withoutEnlargement: true }).webp({ quality: 85 }).toBuffer();
    if (clean.length > 10_485_760) throw new Error("Processed photo exceeds size limit");
  } catch {
    const reason = "This file could not be validated as a supported image. Choose the photo again.";
    await db.transaction(async tx => {
      const [rejected] = await tx.update(fieldTaskEvidence).set({
        status: "rejected", reviewReason: reason,
      }).where(and(
        eq(fieldTaskEvidence.id, row.id), eq(fieldTaskEvidence.status, "pending"),
      )).returning();
      if (rejected) {
        await tx.insert(auditEvents).values({
          actorId: user.id, module: "tasks", recordId: taskId,
          action: "field-evidence-upload-rejected", reason,
          before: { status: "pending" }, after: { evidenceId, status: "rejected" },
        });
      }
    });
    await clearTemporaryTaskEvidenceSource(row.id, row.sourcePath);
    throw new PlatformError(400, "Use a valid JPEG, PNG or WebP photo up to 10 MB and 36 megapixels.");
  }
  const destination = privateDestination(taskId, evidenceId);
  try {
    await destination.file.save(clean, {
      resumable: false,
      metadata: { contentType: "image/webp", cacheControl: "private,no-store" },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    throw new PlatformError(503, "We could not store the sanitized photo. Please retry.");
  }
  const [ready] = await db.update(fieldTaskEvidence).set({
    status: "ready", objectPath: destination.objectPath, byteSize: clean.length,
  }).where(and(eq(fieldTaskEvidence.id, evidenceId), eq(fieldTaskEvidence.status, "pending"))).returning();
  if (!ready) {
    await destination.file.delete({ ignoreNotFound: true }).catch(() => undefined);
    const [current] = await db.select().from(fieldTaskEvidence).where(eq(fieldTaskEvidence.id, evidenceId));
    if (current?.status === "ready") {
      res.json(CompleteTaskEvidenceUploadResponse.parse(taskEvidenceDTO(current, user.id)));
      return;
    }
    throw new PlatformError(409, "This photo upload changed while being processed.");
  }
  await clearTemporaryTaskEvidenceSource(row.id, row.sourcePath);
  res.json(CompleteTaskEvidenceUploadResponse.parse(taskEvidenceDTO(ready, user.id)));
});

router.get("/v1/workspace/tasks/:taskId/evidence", async (req, res): Promise<void> => {
  const { taskId } = ListTaskEvidenceParams.parse(req.params);
  const user = actor(req);
  const { task, assigned, reviewer } = await findAuthorizedTask(user, taskId);
  const items = await db.select().from(fieldTaskEvidence)
    .where(eq(fieldTaskEvidence.taskId, taskId)).orderBy(fieldTaskEvidence.createdAt);
  res.json(ListTaskEvidenceResponse.parse({
    items: items.map(row => taskEvidenceDTO(row, user.id)),
    canUpload: assigned && task.status === "in-progress",
    canReview: reviewer && task.status === "evidence-submitted"
      && typeof task.data.evidenceSubmissionId === "string"
      && task.createdBy !== user.id && task.assigneeId !== user.id
      && items.every(row => row.submissionId !== task.data.evidenceSubmissionId || row.uploaderId !== user.id),
  }));
});

router.post("/v1/workspace/tasks/:taskId/evidence", async (req, res): Promise<void> => {
  const { taskId } = SubmitTaskEvidenceParams.parse(req.params);
  const body = SubmitTaskEvidenceBody.parse(req.body);
  const user = actor(req);
  const submissionId = randomUUID();
  const result = await db.transaction(async tx => {
    const [task] = await tx.select().from(workflowRecords).where(and(
      eq(workflowRecords.id, taskId), eq(workflowRecords.module, "tasks"),
    )).for("update");
    if (!task || task.assigneeId !== user.id || !can(user, ["farm-worker"], task.farmId)) {
      throw new PlatformError(404, "Assigned field task not found.");
    }
    if (task.version !== body.version) throw new PlatformError(409, "This task changed. Reload before submitting evidence.");
    if (task.status !== "in-progress") throw new PlatformError(409, "Only in-progress tasks can submit evidence.");
    const uniqueIds: string[] = [...new Set(body.evidenceIds as string[])];
    if (uniqueIds.length !== body.evidenceIds.length) throw new PlatformError(400, "Remove duplicate photos before submitting.");
    const evidence = await tx.select().from(fieldTaskEvidence).where(and(
      eq(fieldTaskEvidence.taskId, taskId), inArray(fieldTaskEvidence.id, uniqueIds),
    )).for("update");
    if (evidence.length !== uniqueIds.length || evidence.some(row =>
      row.uploaderId !== user.id || row.status !== "ready" || !row.objectPath || row.farmId !== task.farmId,
    )) throw new PlatformError(409, "Submit only your completed private photo uploads for this task.");
    await tx.update(fieldTaskEvidence).set({ status: "submitted", submissionId, submittedAt: new Date() })
      .where(inArray(fieldTaskEvidence.id, uniqueIds));
    const data = { ...task.data, evidenceIds: uniqueIds.join(","), evidenceSubmissionId: submissionId, completionNotes: body.reason.trim() };
    const [updated] = await tx.update(workflowRecords).set({
      status: "evidence-submitted", data, version: task.version + 1, updatedAt: new Date(),
    }).where(and(eq(workflowRecords.id, task.id), eq(workflowRecords.version, task.version))).returning();
    if (!updated) throw new PlatformError(409, "This task changed. Reload before submitting evidence.");
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "tasks", recordId: task.id, action: "field-evidence-submitted",
      reason: body.reason.trim(), before: { version: task.version, status: task.status },
      after: { version: updated.version, status: updated.status, submissionId, evidenceCount: evidence.length },
    });
    return { updated, evidence };
  });
  const visibleTask = presentRecord(user, tasks, result.updated);
  const visibleEvidence = result.evidence.map(row => taskEvidenceDTO({ ...row, status: "submitted", submissionId }, user.id));
  res.json(SubmitTaskEvidenceResponse.parse({ task: visibleTask, evidence: visibleEvidence }));
});

router.post("/v1/workspace/tasks/:taskId/evidence/review", async (req, res): Promise<void> => {
  const { taskId } = ReviewTaskEvidenceParams.parse(req.params);
  const body = ReviewTaskEvidenceBody.parse(req.body);
  const user = actor(req);
  requireMfa(user);
  const result = await db.transaction(async tx => {
    const [task] = await tx.select().from(workflowRecords).where(and(
      eq(workflowRecords.id, taskId), eq(workflowRecords.module, "tasks"),
    )).for("update");
    if (!task || !task.farmId || !can(user, tasks.reviewRoles ?? [], task.farmId)) {
      throw new PlatformError(404, "Field task not found.");
    }
    if (task.version !== body.version) throw new PlatformError(409, "This task changed. Reload before reviewing evidence.");
    if (task.status !== "evidence-submitted" || task.data.evidenceSubmissionId !== body.submissionId) {
      throw new PlatformError(409, "This evidence submission is no longer awaiting review.");
    }
    if (task.createdBy === user.id || task.assigneeId === user.id) {
      throw new PlatformError(403, "The task creator and assigned worker cannot independently review this task.");
    }
    const evidence = await tx.select().from(fieldTaskEvidence).where(and(
      eq(fieldTaskEvidence.taskId, task.id), eq(fieldTaskEvidence.submissionId, body.submissionId),
    )).for("update");
    if (!evidence.length || evidence.some(row => row.status !== "submitted" || !row.objectPath || row.uploaderId === user.id)) {
      throw new PlatformError(409, "An independent reviewer must review a complete submission from another worker.");
    }
    const approved = body.decision === "approve";
    await tx.update(fieldTaskEvidence).set({
      status: approved ? "approved" : "rejected",
      reviewedBy: user.id, reviewedAt: new Date(), reviewReason: body.reason.trim(),
    }).where(and(
      eq(fieldTaskEvidence.taskId, task.id), eq(fieldTaskEvidence.submissionId, body.submissionId),
    ));
    const data: Record<string, unknown> = {
      ...task.data,
      evidenceIds: Array.isArray(task.data.evidenceIds) ? task.data.evidenceIds.join(",") : String(task.data.evidenceIds ?? ""),
      completionNotes: body.reason.trim(),
    };
    delete data.evidenceSubmissionId;
    const [updated] = await tx.update(workflowRecords).set({
      status: approved ? "completed" : "in-progress",
      data, version: task.version + 1, updatedAt: new Date(),
    }).where(and(eq(workflowRecords.id, task.id), eq(workflowRecords.version, task.version))).returning();
    if (!updated) throw new PlatformError(409, "This task changed. Reload before reviewing evidence.");
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "tasks", recordId: task.id,
      action: approved ? "field-evidence-approved" : "field-evidence-rejected",
      reason: body.reason.trim(), before: { version: task.version, status: task.status, submissionId: body.submissionId },
      after: { version: updated.version, status: updated.status, evidenceCount: evidence.length },
    });
    const careOrderId = typeof task.data.careOrderId === "string" ? task.data.careOrderId : undefined;
    if (careOrderId) {
      const [careOrder] = await tx.select().from(careOrders).where(eq(careOrders.id, careOrderId)).for("update");
      if (careOrder) {
        await tx.update(careOrders).set({
          state: approved ? "verified" : "in-progress",
          verifiedAt: approved ? new Date() : careOrder.verifiedAt,
          updatedAt: new Date(),
        }).where(eq(careOrders.id, careOrder.id));
        if (approved) await notify(tx, {
          userId: careOrder.customerId, eventKey: `care:${careOrder.id}:verified`,
          title: "Care application verified",
          body: "The farm team’s application evidence has passed an independent review.",
          titleTa: "பராமரிப்பு பயன்பாடு சரிபார்க்கப்பட்டது",
          bodyTa: "பண்ணைக் குழுவின் பயன்பாட்டு ஆதாரம் சுயாதீனமாக ஆய்வு செய்யப்பட்டு உறுதிப்படுத்தப்பட்டது.",
          href: "/portal/care", templateKey: "care-verified",
        });
      }
    }
    return { updated, evidence };
  });
  const response = {
    task: presentRecord(user, tasks, result.updated),
    evidence: result.evidence.map(row => taskEvidenceDTO({
      ...row, status: body.decision === "approve" ? "approved" : "rejected",
      reviewedBy: user.id, reviewReason: body.reason.trim(), reviewedAt: new Date(),
    }, user.id)),
  };
  res.json(ReviewTaskEvidenceResponse.parse(response));
});

router.get("/v1/workspace/tasks/:taskId/evidence/:evidenceId/file", async (req, res, next): Promise<void> => {
  const { taskId, evidenceId } = DownloadTaskEvidenceParams.parse(req.params);
  const user = actor(req);
  await findAuthorizedTask(user, taskId);
  const [row] = await db.select().from(fieldTaskEvidence).where(and(
    eq(fieldTaskEvidence.taskId, taskId), eq(fieldTaskEvidence.id, evidenceId),
  ));
  if (!row || !row.objectPath || row.status === "pending") throw new PlatformError(404, "Private photo not found.");
  let file;
  try { file = await storage.getObjectEntityFile(row.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Private photo not found.");
    throw new PlatformError(503, "Private photo storage is temporarily unavailable.");
  }
  res.set({
    "Content-Type": "image/webp", "Content-Disposition": 'inline; filename="field-evidence.webp"',
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  const stream = file.createReadStream();
  stream.on("error", error => { if (res.headersSent) res.destroy(error); else next(error); });
  stream.pipe(res);
});

export default router;
