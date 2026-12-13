import { createHash } from "node:crypto";
import { Router, type IRouter, type Response } from "express";
import rateLimit from "express-rate-limit";
import { PDFDocument } from "pdf-lib";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  auditEvents, db, farmAuthorityEvidence, platformUsers, workflowRecords,
} from "@workspace/db";
import {
  CompleteFarmAuthorityDocumentUploadParams, CompleteFarmAuthorityDocumentUploadResponse,
  DownloadFarmAuthorityDocumentParams, ListFarmAuthorityDocumentsParams, ListFarmAuthorityDocumentsResponse,
  RequestFarmAuthorityDocumentUploadBody, RequestFarmAuthorityDocumentUploadParams, RequestFarmAuthorityDocumentUploadResponse,
  ReviewFarmAuthorityDocumentParams, ReviewFarmAuthorityDocumentBody, ReviewFarmAuthorityDocumentResponse,
} from "@workspace/api-zod";
import { actor, can, identify, PlatformError, requireMfa } from "../lib/platform/access";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import { clearTemporaryFarmAuthoritySource, expirePendingFarmAuthorityUpload } from "../lib/platform/farm-authority-evidence-cleanup";

const router: IRouter = Router();
const storage = new ObjectStorageService();
const limit = rateLimit({ windowMs: 60 * 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
router.use("/v1/workspace/farms/records/:farmId/authority-documents", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); next();
});
router.use("/v1/workspace/farms/records/:farmId/authority-documents/uploads", limit);

async function farmRecord(farmId: string, user: ReturnType<typeof actor>) {
  const [farm] = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, farmId), eq(workflowRecords.module, "farms"),
  ));
  if (!farm || !can(user, ["administrator", "super-administrator", "farm-manager"], farm.id)) {
    throw new PlatformError(404, "Farm record not found.");
  }
  return farm;
}
function destination(farmId: string, evidenceId: string) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private farm-document storage is not connected.");
  const suffix = `farm-authority-documents/${farmId}/${evidenceId}.pdf`;
  return { objectPath: `/objects/${suffix}`, file: objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/")) };
}
function safeName(input: string) {
  return input.trim().split(/[\\/]/).at(-1)?.replace(/[^\p{L}\p{N}._ -]/gu, "").slice(0, 180) || "farm-authority-document.pdf";
}
function dto(row: typeof farmAuthorityEvidence.$inferSelect, userId: string, canReview: boolean) {
  return {
    id: row.id, name: row.name, status: row.status, sourceVersion: row.sourceVersion, byteSize: row.byteSize,
    sha256: row.sha256, reviewReason: row.reviewReason, reviewerName: null, ownedByMe: row.uploaderId === userId,
    createdAt: row.createdAt, reviewedAt: row.reviewedAt,
    fileUrl: row.objectPath && row.sha256 ? `/api/v1/workspace/farms/records/${row.farmId}/authority-documents/${row.id}/file` : null,
    canReview,
  };
}
async function sendPrivatePdf(res: Response, row: typeof farmAuthorityEvidence.$inferSelect) {
  if (!row.objectPath || !row.sha256 || !["ready", "approved", "rejected"].includes(row.status)) {
    throw new PlatformError(404, "Private farm authority document not found.");
  }
  let file;
  try { file = await storage.getObjectEntityFile(row.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Private farm authority document not found.");
    throw new PlatformError(503, "Private farm-document storage is temporarily unavailable.");
  }
  let bytes: Buffer;
  try { [bytes] = await file.download(); } catch { throw new PlatformError(503, "Private farm-document storage is temporarily unavailable."); }
  if (bytes.length !== row.byteSize || createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
    throw new PlatformError(409, "The stored farm authority document failed its integrity check.");
  }
  res.set({ "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="farm-authority-document.pdf"',
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }).send(bytes);
}

router.get("/v1/workspace/farms/records/:farmId/authority-documents", async (req, res): Promise<void> => {
  const { farmId } = ListFarmAuthorityDocumentsParams.parse(req.params);
  const user = actor(req), farm = await farmRecord(farmId, user);
  const rows = await db.select().from(farmAuthorityEvidence).where(eq(farmAuthorityEvidence.farmId, farm.id))
    .orderBy(desc(farmAuthorityEvidence.createdAt));
  const reviewer = user.recentMfa && can(user, ["administrator", "super-administrator"], farm.id);
  res.json(ListFarmAuthorityDocumentsResponse.parse({
    items: rows.map(row => dto(row, user.id, reviewer && row.status === "ready" && row.sourceVersion === farm.version && row.uploaderId !== user.id)),
    canUpload: user.recentMfa && can(user, ["administrator", "super-administrator", "farm-manager"], farm.id) && farm.status !== "archived",
    canReview: reviewer && rows.some(row => row.status === "ready" && row.sourceVersion === farm.version && row.uploaderId !== user.id),
  }));
});

router.post("/v1/workspace/farms/records/:farmId/authority-documents/uploads", async (req, res): Promise<void> => {
  const { farmId } = RequestFarmAuthorityDocumentUploadParams.parse(req.params);
  const input = RequestFarmAuthorityDocumentUploadBody.parse(req.body);
  const user = actor(req), farm = await farmRecord(farmId, user);
  requireMfa(user);
  if (farm.status === "archived") throw new PlatformError(409, "Restore the farm before adding authority evidence.");
  let uploadUrl: string;
  try { uploadUrl = await storage.getObjectEntityUploadURL(); } catch { throw new PlatformError(503, "Private farm-document storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  const row = await db.transaction(async tx => {
    const [current] = await tx.select().from(workflowRecords).where(and(eq(workflowRecords.id, farm.id), eq(workflowRecords.module, "farms"))).for("update");
    if (!current || current.version !== farm.version || current.status === "archived") throw new PlatformError(409, "The farm changed. Reload before uploading authority evidence.");
    const [created] = await tx.insert(farmAuthorityEvidence).values({
      farmId: farm.id, sourceVersion: farm.version, uploaderId: user.id, name: safeName(input.name),
      sourcePath, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private farm document.");
    await tx.insert(auditEvents).values({ actorId: user.id, module: "farms", recordId: farm.id, action: "farm-authority-upload-requested",
      reason: "Requested a private executed farm authority-document upload.", after: { evidenceId: created.id, sourceVersion: farm.version, size: input.size } });
    return created;
  });
  res.status(201).json(RequestFarmAuthorityDocumentUploadResponse.parse({ id: row.id, uploadUrl }));
});

router.post("/v1/workspace/farms/records/:farmId/authority-documents/:evidenceId/complete", async (req, res): Promise<void> => {
  const params = CompleteFarmAuthorityDocumentUploadParams.parse(req.params);
  const user = actor(req), farm = await farmRecord(params.farmId, user);
  requireMfa(user);
  const [row] = await db.select().from(farmAuthorityEvidence).where(and(eq(farmAuthorityEvidence.id, params.evidenceId), eq(farmAuthorityEvidence.farmId, farm.id)));
  if (!row || row.uploaderId !== user.id) throw new PlatformError(404, "Farm authority upload not found.");
  if (row.sourceVersion !== farm.version) throw new PlatformError(409, "The farm changed after this upload began.");
  if (row.status === "ready") { res.json(CompleteFarmAuthorityDocumentUploadResponse.parse(dto(row, user.id, false))); return; }
  if (row.status !== "pending") throw new PlatformError(409, "This authority-document upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await expirePendingFarmAuthorityUpload(row);
    throw new PlatformError(409, "This upload expired. Choose the PDF again.");
  }
  let bytes: Buffer;
  try {
    const source = await storage.getObjectEntityFile(row.sourcePath);
    const [metadata] = await source.getMetadata();
    if (Number(metadata.size) !== row.originalByteSize || Number(metadata.size) > 20_971_520 || metadata.contentType !== "application/pdf") throw new Error("Upload metadata mismatch");
    [bytes] = await source.download();
    if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-")) || !bytes.subarray(Math.max(0, bytes.length - 2048)).includes(Buffer.from("%%EOF"))) throw new Error("Invalid PDF");
    const document = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: false });
    if (document.getPageCount() < 1 || document.getPageCount() > 300) throw new Error("Invalid page count");
  } catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The PDF has not finished uploading.");
    throw new PlatformError(400, "Upload a readable, unencrypted PDF up to 20 MB and 300 pages.");
  }
  const target = destination(farm.id, row.id), sha256 = createHash("sha256").update(bytes).digest("hex");
  await db.update(farmAuthorityEvidence).set({ objectPath: target.objectPath })
    .where(and(eq(farmAuthorityEvidence.id, row.id), eq(farmAuthorityEvidence.status, "pending")));
  try { await target.file.save(bytes, { resumable: false, metadata: { contentType: "application/pdf", cacheControl: "private,no-store", metadata: { sha256 } }, preconditionOpts: { ifGenerationMatch: 0 } }); }
  catch {
    const [existing] = await target.file.getMetadata().then(result => result).catch(() => [null]);
    if (existing?.contentType !== "application/pdf" || existing.metadata?.sha256 !== sha256) throw new PlatformError(503, "Could not store the private farm document. Retry.");
  }
  const [ready] = await db.update(farmAuthorityEvidence).set({ status: "ready", objectPath: target.objectPath, byteSize: bytes.length, sha256 })
    .where(and(eq(farmAuthorityEvidence.id, row.id), eq(farmAuthorityEvidence.status, "pending"))).returning();
  if (!ready) throw new PlatformError(409, "This upload changed while being processed.");
  await clearTemporaryFarmAuthoritySource(row.id, row.sourcePath);
  await db.insert(auditEvents).values({ actorId: user.id, module: "farms", recordId: farm.id, action: "farm-authority-upload-completed",
    reason: "Saved a private farm authority PDF with a verified integrity fingerprint.", after: { evidenceId: row.id, sourceVersion: farm.version, sha256, byteSize: bytes.length } });
  res.json(CompleteFarmAuthorityDocumentUploadResponse.parse(dto(ready, user.id, false)));
});

router.post("/v1/workspace/farms/records/:farmId/authority-documents/:evidenceId/review", async (req, res): Promise<void> => {
  const params = ReviewFarmAuthorityDocumentParams.parse(req.params), input = ReviewFarmAuthorityDocumentBody.parse(req.body);
  const user = actor(req), farm = await farmRecord(params.farmId, user);
  requireMfa(user);
  if (!can(user, ["administrator", "super-administrator"], farm.id)) throw new PlatformError(403, "An administrator must independently review farm authority evidence.");
  const reviewed = await db.transaction(async tx => {
    const [currentFarm] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, farm.id)).for("update");
    const [row] = await tx.select().from(farmAuthorityEvidence).where(and(eq(farmAuthorityEvidence.id, params.evidenceId), eq(farmAuthorityEvidence.farmId, farm.id))).for("update");
    if (!currentFarm || !row || row.status !== "ready" || row.sourceVersion !== currentFarm.version || input.sourceVersion !== currentFarm.version) throw new PlatformError(409, "This farm document is stale or no longer reviewable.");
    if (row.uploaderId === user.id) throw new PlatformError(403, "A different administrator must review the uploaded authority document.");
    const [saved] = await tx.update(farmAuthorityEvidence).set({
      status: input.decision === "approve" ? "approved" : "rejected",
      approvedVersion: input.decision === "approve" ? currentFarm.version : null,
      reviewerId: user.id, reviewReason: input.reason.trim(), reviewedAt: new Date(),
    }).where(and(eq(farmAuthorityEvidence.id, row.id), eq(farmAuthorityEvidence.status, "ready"))).returning();
    if (!saved) throw new PlatformError(409, "This farm document changed during review.");
    await tx.insert(auditEvents).values({ actorId: user.id, module: "farms", recordId: farm.id,
      action: `farm-authority-${input.decision}`, reason: input.reason.trim(),
      before: { evidenceId: row.id, status: row.status, sourceVersion: row.sourceVersion },
      after: { evidenceId: row.id, status: saved.status, approvedVersion: saved.approvedVersion } });
    return saved;
  });
  res.json(ReviewFarmAuthorityDocumentResponse.parse(dto(reviewed, user.id, false)));
});

router.get("/v1/workspace/farms/records/:farmId/authority-documents/:evidenceId/file", async (req, res): Promise<void> => {
  const params = DownloadFarmAuthorityDocumentParams.parse(req.params), user = actor(req);
  const farm = await farmRecord(params.farmId, user);
  const [row] = await db.select().from(farmAuthorityEvidence).where(and(eq(farmAuthorityEvidence.id, params.evidenceId), eq(farmAuthorityEvidence.farmId, farm.id)));
  if (!row) throw new PlatformError(404, "Private farm authority document not found.");
  await sendPrivatePdf(res, row);
});

export default router;
