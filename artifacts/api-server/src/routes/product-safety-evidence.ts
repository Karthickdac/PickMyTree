import { createHash } from "node:crypto";
import { Router, type IRouter, type Response } from "express";
import rateLimit from "express-rate-limit";
import { PDFDocument } from "pdf-lib";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import {
  auditEvents, db, platformUsers, productSafetyEvidence, workflowRecords,
  type WorkflowRecord,
} from "@workspace/db";
import {
  CompleteProductSafetyDocumentUploadParams, CompleteProductSafetyDocumentUploadResponse,
  DownloadProductSafetyDocumentParams, ListProductSafetyDocumentsParams, ListProductSafetyDocumentsResponse,
  RequestProductSafetyDocumentUploadBody, RequestProductSafetyDocumentUploadParams,
  RequestProductSafetyDocumentUploadResponse,
} from "@workspace/api-zod";
import { actor, can, identify, PlatformError, requireMfa, visibleScope } from "../lib/platform/access";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import { clearTemporaryProductSafetySource, expirePendingProductSafetyUpload } from "../lib/platform/product-safety-evidence-cleanup";
import { modules } from "../lib/platform/modules";

const router: IRouter = Router();
const storage = new ObjectStorageService();
const module = modules.find(item => item.key === "products")!;
const uploadLimit = rateLimit({ windowMs: 60 * 60_000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false });
const completeLimit = rateLimit({ windowMs: 60 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });

router.use("/v1/workspace/products/records/:productId/safety-documents", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.use("/v1/workspace/products/records/:productId/safety-documents/uploads", uploadLimit);
router.use("/v1/workspace/products/records/:productId/safety-documents/:evidenceId/complete", completeLimit);

function safeName(input: string) {
  const name = input.trim().split(/[\\/]/).at(-1)?.replace(/[^\p{L}\p{N}._ -]/gu, "").slice(0, 180);
  return name || "safety-document.pdf";
}

function privateProductSafetyDestination(productId: string, evidenceId: string) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private product-document storage is not connected.");
  const suffix = `product-safety-documents/${productId}/${evidenceId}.pdf`;
  const objectPath = `/objects/${suffix}`;
  return { objectPath, file: objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/")) };
}

function evidenceDTO(
  row: typeof productSafetyEvidence.$inferSelect,
  names: Map<string, string>,
  currentUserId: string,
  productId: string,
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
      ? `/api/v1/workspace/products/records/${productId}/safety-documents/${row.id}/file`
      : null,
  };
}

async function scopedProduct(productId: string, user: ReturnType<typeof actor>): Promise<WorkflowRecord> {
  const [record] = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, productId), eq(workflowRecords.module, "products"), visibleScope(user, module),
  ));
  if (!record) throw new PlatformError(404, "Product record not found.");
  return record;
}

async function sendPrivatePdf(res: Response, row: typeof productSafetyEvidence.$inferSelect) {
  if (!row.objectPath || !row.sha256 || row.status === "pending") throw new PlatformError(404, "Private product document not found.");
  let file;
  try { file = await storage.getObjectEntityFile(row.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Private product document not found.");
    throw new PlatformError(503, "Private product-document storage is temporarily unavailable.");
  }
  let bytes: Buffer;
  try { [bytes] = await file.download(); }
  catch { throw new PlatformError(503, "Private product-document storage is temporarily unavailable."); }
  if (bytes.length !== row.byteSize || createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
    throw new PlatformError(409, "The stored product document failed its integrity check.");
  }
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": 'attachment; filename="product-safety-document.pdf"',
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  }).send(bytes);
}

router.get("/v1/workspace/products/records/:productId/safety-documents", async (req, res): Promise<void> => {
  const { productId } = ListProductSafetyDocumentsParams.parse(req.params);
  const user = actor(req), record = await scopedProduct(productId, user);
  const rows = await db.select().from(productSafetyEvidence)
    .where(eq(productSafetyEvidence.productId, record.id)).orderBy(desc(productSafetyEvidence.createdAt));
  const ids = [...new Set(rows.flatMap(row => [row.uploaderId, ...(row.reviewerId ? [row.reviewerId] : [])]))];
  const people = ids.length ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(inArray(platformUsers.id, ids)) : [];
  const names = new Map(people.map(person => [person.id, person.displayName]));
  res.json(ListProductSafetyDocumentsResponse.parse({
    items: rows.map(row => evidenceDTO(row, names, user.id, record.id)),
    canUpload: ["draft", "rejected"].includes(record.status) && user.recentMfa && can(user, module.createRoles, record.farmId),
    canReview: record.status === "submitted" && user.recentMfa && record.createdBy !== user.id &&
      can(user, module.reviewRoles ?? [], record.farmId),
  }));
});

router.post("/v1/workspace/products/records/:productId/safety-documents/uploads", async (req, res): Promise<void> => {
  const { productId } = RequestProductSafetyDocumentUploadParams.parse(req.params);
  const input = RequestProductSafetyDocumentUploadBody.parse(req.body);
  const user = actor(req), record = await scopedProduct(productId, user);
  if (!can(user, module.createRoles, record.farmId)) throw new PlatformError(403, "You cannot attach safety documents to this product.");
  requireMfa(user);
  if (!["draft", "rejected"].includes(record.status)) throw new PlatformError(409, "Safety documents can only be added to a product draft.");
  const active = await db.select({ id: productSafetyEvidence.id }).from(productSafetyEvidence).where(and(
    eq(productSafetyEvidence.productId, record.id), eq(productSafetyEvidence.sourceVersion, record.version),
    inArray(productSafetyEvidence.status, ["pending", "ready"]),
  ));
  if (active.length >= 8) throw new PlatformError(409, "A product version allows up to eight safety-document PDFs.");
  let uploadUrl: string;
  try { uploadUrl = await storage.getObjectEntityUploadURL(); }
  catch { throw new PlatformError(503, "Private product-document storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421891)`);
    const [current] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, record.id)).for("update");
    if (!current || current.version !== record.version || !["draft", "rejected"].includes(current.status)) {
      throw new PlatformError(409, "This product changed. Reload before uploading a safety document.");
    }
    const [activeNow] = await tx.select({ total: count() }).from(productSafetyEvidence).where(and(
      eq(productSafetyEvidence.productId, record.id), eq(productSafetyEvidence.sourceVersion, record.version),
      inArray(productSafetyEvidence.status, ["pending", "ready"]),
    ));
    if (Number(activeNow?.total ?? 0) >= 8) throw new PlatformError(409, "A product version allows up to eight safety-document PDFs.");
    const [created] = await tx.insert(productSafetyEvidence).values({
      productId: record.id, sourceVersion: record.version, uploaderId: user.id,
      name: safeName(input.name), sourcePath, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private product-document upload.");
    await tx.insert(auditEvents).values({
      actorId: user.id, action: "product-safety-upload-requested", module: "products", recordId: record.id,
      reason: "Requested a private product safety-document upload.",
      after: { evidenceId: created.id, sourceVersion: record.version, size: input.size },
    });
    return created;
  });
  res.status(201).json(RequestProductSafetyDocumentUploadResponse.parse({ id: row.id, uploadUrl }));
});

router.post("/v1/workspace/products/records/:productId/safety-documents/:evidenceId/complete", async (req, res): Promise<void> => {
  const params = CompleteProductSafetyDocumentUploadParams.parse(req.params);
  const user = actor(req), record = await scopedProduct(params.productId, user);
  if (!can(user, module.createRoles, record.farmId)) throw new PlatformError(403, "You cannot complete this safety-document upload.");
  requireMfa(user);
  if (!["draft", "rejected"].includes(record.status)) throw new PlatformError(409, "This product no longer accepts safety documents.");
  const [row] = await db.select().from(productSafetyEvidence).where(and(
    eq(productSafetyEvidence.id, params.evidenceId), eq(productSafetyEvidence.productId, record.id),
  ));
  if (!row || row.uploaderId !== user.id) throw new PlatformError(404, "Product safety-document upload not found.");
  if (row.sourceVersion !== record.version) throw new PlatformError(409, "The product changed after this document upload began.");
  if (row.status === "ready") {
    const names = new Map([[user.id, user.displayName]]);
    res.json(CompleteProductSafetyDocumentUploadResponse.parse(evidenceDTO(row, names, user.id, record.id)));
    return;
  }
  if (row.status !== "pending") throw new PlatformError(409, "This safety-document upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await expirePendingProductSafetyUpload(row);
    throw new PlatformError(409, "This upload expired. Choose the PDF again.");
  }
  let source;
  try { source = await storage.getObjectEntityFile(row.sourcePath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The PDF has not finished uploading.");
    throw new PlatformError(503, "Private product-document storage is temporarily unavailable.");
  }
  let bytes: Buffer;
  try {
    const [metadata] = await source.getMetadata();
    if (Number(metadata.size) !== row.originalByteSize || Number(metadata.size) > 20_971_520 ||
        metadata.contentType !== "application/pdf") throw new Error("Upload metadata mismatch");
    [bytes] = await source.download();
    if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-")) ||
        !bytes.subarray(Math.max(0, bytes.length - 2048)).includes(Buffer.from("%%EOF"))) throw new Error("Invalid PDF structure");
    const document = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: false });
    if (document.getPageCount() < 1 || document.getPageCount() > 300) throw new Error("PDF page count is outside limits");
  } catch {
    const reason = "This file could not be validated as a readable PDF safety document. Choose the PDF again.";
    await db.transaction(async tx => {
      const [rejected] = await tx.update(productSafetyEvidence).set({ status: "rejected", reviewReason: reason })
        .where(and(eq(productSafetyEvidence.id, row.id), eq(productSafetyEvidence.status, "pending"))).returning();
      if (rejected) await tx.insert(auditEvents).values({
        actorId: user.id, action: "product-safety-upload-rejected", module: "products", recordId: record.id,
        reason, before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
      });
    });
    await clearTemporaryProductSafetySource(row.id, row.sourcePath);
    throw new PlatformError(400, "Upload a readable, unencrypted PDF up to 20 MB and 300 pages.");
  }
  const destination = privateProductSafetyDestination(record.id, row.id);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const [reserved] = await db.update(productSafetyEvidence).set({ objectPath: destination.objectPath })
    .where(and(eq(productSafetyEvidence.id, row.id), eq(productSafetyEvidence.status, "pending"))).returning();
  if (!reserved) throw new PlatformError(409, "This safety-document upload changed while being processed.");
  try {
    await destination.file.save(bytes, {
      resumable: false,
      metadata: { contentType: "application/pdf", cacheControl: "private,no-store", metadata: { sha256 } },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    const [existing] = await destination.file.getMetadata().then(result => result).catch(() => [null]);
    if (existing?.contentType !== "application/pdf" || existing.metadata?.sha256 !== sha256) {
      throw new PlatformError(503, "We could not store the private safety document. Retry the upload.");
    }
  }
  const [ready] = await db.update(productSafetyEvidence).set({
    status: "ready", objectPath: destination.objectPath, byteSize: bytes.length, sha256,
  }).where(and(eq(productSafetyEvidence.id, row.id), eq(productSafetyEvidence.status, "pending"))).returning();
  if (!ready) throw new PlatformError(409, "This safety-document upload changed while being processed.");
  await clearTemporaryProductSafetySource(row.id, row.sourcePath);
  await db.insert(auditEvents).values({
    actorId: user.id, module: "products", recordId: record.id,
    action: "product-safety-upload-completed", reason: "Saved an exact private PDF source with a verified fingerprint.",
    after: { evidenceId: row.id, sourceVersion: record.version, byteSize: bytes.length, sha256 },
  });
  res.json(CompleteProductSafetyDocumentUploadResponse.parse(evidenceDTO(ready, new Map([[user.id, user.displayName]]), user.id, record.id)));
});

router.get("/v1/workspace/products/records/:productId/safety-documents/:evidenceId/file", async (req, res): Promise<void> => {
  const params = DownloadProductSafetyDocumentParams.parse(req.params);
  const user = actor(req), record = await scopedProduct(params.productId, user);
  const [row] = await db.select().from(productSafetyEvidence).where(and(
    eq(productSafetyEvidence.id, params.evidenceId), eq(productSafetyEvidence.productId, record.id),
  ));
  if (!row) throw new PlatformError(404, "Private product safety document not found.");
  await sendPrivatePdf(res, row);
});

export default router;
