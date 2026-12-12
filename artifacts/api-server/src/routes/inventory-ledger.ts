import { createHash, randomUUID } from "node:crypto";
import rateLimit from "express-rate-limit";
import sharp from "sharp";
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  db, auditEvents, inventoryBatchEvidence, inventoryBatches, inventoryMovements, platformUsers, workflowRecords,
} from "@workspace/db";
import {
  AdjustInventoryBatchBody, AdjustInventoryBatchParams, AdjustInventoryBatchResponse,
  ApplyInventoryBatchBody, ApplyInventoryBatchParams, ApplyInventoryBatchResponse,
  GetInventoryBatchParams, GetInventoryBatchResponse,
  ListInventoryBatchesQueryParams, ListInventoryBatchesResponse, ListInventoryLookupsResponse,
  ReceiveInventoryBatchBody, ReceiveInventoryBatchResponse, RecallInventoryBatchBody,
  RecallInventoryBatchParams, RecallInventoryBatchResponse, ReleaseInventoryBatchBody,
  ReleaseInventoryBatchParams, ReleaseInventoryBatchResponse, RequestInventoryBatchEvidenceUploadParams,
  RequestInventoryBatchEvidenceUploadBody, RequestInventoryBatchEvidenceUploadResponse,
  CompleteInventoryBatchEvidenceUploadParams, CompleteInventoryBatchEvidenceUploadResponse,
  DownloadInventoryBatchEvidenceParams,
} from "@workspace/api-zod";
import { actor, can, identify, isAdmin, PlatformError, requireMfa, type Actor } from "../lib/platform/access";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import { clearTemporaryInventoryEvidenceSource, expirePendingInventoryEvidenceUpload } from "../lib/platform/inventory-evidence-cleanup";

const router: IRouter = Router();
const storage = new ObjectStorageService();
const READ_ROLES = ["administrator", "super-administrator", "farm-manager", "farm-worker", "agronomist"];
const RECEIVE_ROLES = ["administrator", "super-administrator", "farm-manager"];
const APPLY_ROLES = ["administrator", "super-administrator", "farm-manager", "farm-worker"];
const batchEvidenceUploadLimit = rateLimit({ windowMs: 60 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });
const batchEvidenceCompleteLimit = rateLimit({ windowMs: 60 * 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false });
type InventoryTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

router.use("/v1/inventory", identify, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.use("/v1/inventory/batches/:batchId/evidence/uploads", batchEvidenceUploadLimit);
router.use("/v1/inventory/batches/:batchId/evidence/:evidenceId/complete", batchEvidenceCompleteLimit);

function scopedToFarm(a: Actor, roles: string[], farmId: string) {
  return can(a, roles, farmId);
}
function allowedFarmIds(a: Actor, roles: string[]) {
  if (isAdmin(a)) return null;
  return [...new Set(a.grants.filter(grant => roles.includes(grant.role) && grant.scope !== "*").map(grant => grant.scope))];
}
function todayIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function dayString(value: Date | string) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}
function productUseCodes(record: typeof workflowRecords.$inferSelect | undefined) {
  if (!record || record.module !== "products" || record.status !== "approved") return [];
  const value = record.data.approvedUseCodes;
  if (typeof value !== "string") return [];
  return [...new Set(value.split(/[\n,;]+/).map(code => code.trim().toUpperCase()).filter(code => /^[A-Z0-9][A-Z0-9_-]{1,79}$/.test(code)))];
}
function postgresErrorCode(error: unknown) {
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    if ("code" in current && typeof current.code === "string") return current.code;
    current = "cause" in current ? current.cause : undefined;
  }
  return undefined;
}
function recordFarmAllowed(a: Actor, roles: string[], record: typeof workflowRecords.$inferSelect) {
  return !!record.farmId && scopedToFarm(a, roles, record.farmId);
}
function requireApprovedProduct(product: typeof workflowRecords.$inferSelect | undefined) {
  const codes = productUseCodes(product);
  if (!product || product.status !== "approved" || !codes.length) {
    throw new PlatformError(409, "Choose an approved product with explicit approved-use codes.");
  }
  return { product, codes };
}
async function validateApprovedProduct(productId: string) {
  const [product] = await db.select().from(workflowRecords)
    .where(and(eq(workflowRecords.id, productId), eq(workflowRecords.module, "products")));
  return requireApprovedProduct(product);
}
async function validateApprovedProductInTx(productId: string, tx: InventoryTx) {
  const [product] = await tx.select().from(workflowRecords)
    .where(and(eq(workflowRecords.id, productId), eq(workflowRecords.module, "products"))).for("share");
  return requireApprovedProduct(product);
}

function privateInventoryEvidenceDestination(batchId: string, evidenceId: string) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private inventory-photo storage is not connected.");
  const suffix = `inventory-batch-evidence/${batchId}/${evidenceId}.webp`;
  const objectPath = `/objects/${suffix}`;
  const file = objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/"));
  return { objectPath, file };
}

function inventoryEvidenceDTO(
  row: typeof inventoryBatchEvidence.$inferSelect,
  names: Map<string, string>,
  currentUserId?: string,
) {
  return {
    id: row.id, name: row.name, status: row.status,
    byteSize: row.byteSize, sha256: row.sha256, reviewReason: row.reviewReason,
    uploadedByName: names.get(row.uploaderId) ?? "Staff member",
    reviewerName: row.reviewerId ? names.get(row.reviewerId) ?? null : null,
    ownedByMe: row.uploaderId === currentUserId,
    createdAt: row.createdAt, reviewedAt: row.reviewedAt,
  };
}

function assertBatchScope(a: Actor, batch: typeof inventoryBatches.$inferSelect | undefined, roles: string[]) {
  if (!batch || !scopedToFarm(a, roles, batch.farmId)) throw new PlatformError(404, "Inventory batch not found.");
  return batch;
}
async function batchForActor(a: Actor, batchId: string, roles: string[]) {
  const [batch] = await db.select().from(inventoryBatches).where(eq(inventoryBatches.id, batchId));
  return assertBatchScope(a, batch, roles);
}
async function lockedBatchForActor(a: Actor, batchId: string, roles: string[], tx: InventoryTx) {
  const [batch] = await tx.select().from(inventoryBatches).where(eq(inventoryBatches.id, batchId)).for("update");
  return assertBatchScope(a, batch, roles);
}
async function getBatchSummary(batch: typeof inventoryBatches.$inferSelect, related?: {
  records: Map<string, typeof workflowRecords.$inferSelect>;
  users: Map<string, string>;
}) {
  const recordIds = [batch.farmId, batch.productId];
  const userIds = [batch.receivedBy, ...(batch.releasedBy ? [batch.releasedBy] : [])];
  const [records, users] = related ? [undefined, undefined] : await Promise.all([
    db.select().from(workflowRecords).where(inArray(workflowRecords.id, recordIds)),
    db.select({ id: platformUsers.id, displayName: platformUsers.displayName }).from(platformUsers).where(inArray(platformUsers.id, userIds)),
  ]);
  const recordById = related?.records ?? new Map(records!.map(record => [record.id, record]));
  const userById = related?.users ?? new Map(users!.map(user => [user.id, user.displayName]));
  const farm = recordById.get(batch.farmId), product = recordById.get(batch.productId);
  const receivedByName = userById.get(batch.receivedBy);
  const releasedByName = batch.releasedBy ? userById.get(batch.releasedBy) ?? null : null;
  if (!farm || !product || !receivedByName) throw new PlatformError(500, "Inventory batch source history is incomplete.");
  return {
    id: batch.id, farmId: batch.farmId, farmName: farm.title, productId: batch.productId,
    productName: product.title, approvedUseCodes: productUseCodes(product),
    batchNumber: batch.batchNumber, supplier: batch.supplier, receivedDate: batch.receivedDate,
    expiresDate: batch.expiresDate, unit: batch.unit, receivedUnits: batch.receivedUnits,
    remainingUnits: batch.remainingUnits, state: batch.state, sourceReference: batch.sourceReference,
    receivedByName, releasedByName, createdAt: batch.createdAt, updatedAt: batch.updatedAt,
  };
}
async function listBatchSummaries(batches: (typeof inventoryBatches.$inferSelect)[]) {
  if (!batches.length) return [];
  const recordIds = [...new Set(batches.flatMap(batch => [batch.farmId, batch.productId]))];
  const userIds = [...new Set(batches.flatMap(batch => [batch.receivedBy, ...(batch.releasedBy ? [batch.releasedBy] : [])]))];
  const [records, users] = await Promise.all([
    db.select().from(workflowRecords).where(inArray(workflowRecords.id, recordIds)),
    db.select({ id: platformUsers.id, displayName: platformUsers.displayName }).from(platformUsers).where(inArray(platformUsers.id, userIds)),
  ]);
  return Promise.all(batches.map(batch => getBatchSummary(batch, {
    records: new Map(records.map(record => [record.id, record])),
    users: new Map(users.map(user => [user.id, user.displayName])),
  })));
}
async function getDetail(batchId: string, currentUserId?: string) {
  const [batch] = await db.select().from(inventoryBatches).where(eq(inventoryBatches.id, batchId));
  if (!batch) throw new PlatformError(404, "Inventory batch not found.");
  const [summary, movements, evidence] = await Promise.all([
    getBatchSummary(batch),
    db.select().from(inventoryMovements).where(eq(inventoryMovements.batchId, batchId)).orderBy(asc(inventoryMovements.sequence)),
    db.select().from(inventoryBatchEvidence).where(eq(inventoryBatchEvidence.batchId, batchId)).orderBy(asc(inventoryBatchEvidence.createdAt)),
  ]);
  const actorIds = [...new Set([
    ...movements.map(item => item.actorId),
    ...evidence.map(item => item.uploaderId),
    ...evidence.flatMap(item => item.reviewerId ? [item.reviewerId] : []),
  ])];
  const names = actorIds.length ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(inArray(platformUsers.id, actorIds)) : [];
  const namesById = new Map(names.map(user => [user.id, user.displayName]));
  return {
    ...summary,
    evidence: evidence.map(item => inventoryEvidenceDTO(item, namesById, currentUserId)),
    movements: movements.map(item => ({
      id: item.id, sequence: item.sequence, type: item.type, deltaUnits: item.deltaUnits,
      taskId: item.taskId, recommendationId: item.recommendationId, reason: item.reason,
      evidenceReference: item.evidenceReference, actorName: namesById.get(item.actorId) ?? "Staff member",
      createdAt: item.createdAt,
    })),
  };
}
async function appendMovement(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  batch: typeof inventoryBatches.$inferSelect,
  a: Actor,
  data: { type: "received" | "released" | "adjustment" | "application" | "recall"; deltaUnits: number; reason: string; evidenceReference: string; taskId?: string; recommendationId?: string; idempotencyKey?: string },
  patch: Partial<typeof inventoryBatches.$inferInsert> = {},
) {
  const sequence = batch.movementSequence + 1;
  const [updated] = await tx.update(inventoryBatches).set({
    ...patch, movementSequence: sequence, updatedAt: new Date(),
  }).where(and(eq(inventoryBatches.id, batch.id), eq(inventoryBatches.movementSequence, batch.movementSequence))).returning();
  if (!updated) throw new PlatformError(409, "Batch changed. Reload its current stock before retrying.");
  await tx.insert(inventoryMovements).values({
    batchId: batch.id, sequence, type: data.type, deltaUnits: data.deltaUnits,
    taskId: data.taskId ?? null, recommendationId: data.recommendationId ?? null,
    idempotencyKey: data.idempotencyKey ?? null, reason: data.reason,
    evidenceReference: data.evidenceReference, actorId: a.id,
  });
  await tx.insert(auditEvents).values({
    actorId: a.id, module: "inventory-batches", recordId: batch.id, action: `inventory-${data.type}`,
    reason: data.reason, before: { state: batch.state, remainingUnits: batch.remainingUnits, sequence: batch.movementSequence },
    after: { state: updated!.state, remainingUnits: updated!.remainingUnits, sequence },
  });
  return updated!;
}

router.get("/v1/inventory/lookups", async (req, res): Promise<void> => {
  const a = actor(req);
  if (!a.grants.some(grant => READ_ROLES.includes(grant.role))) throw new PlatformError(403, "You do not have access to inventory.");
  const farmIds = allowedFarmIds(a, READ_ROLES);
  const [farms, products] = await Promise.all([
    db.select({ id: workflowRecords.id, name: workflowRecords.title }).from(workflowRecords)
      .where(and(eq(workflowRecords.module, "farms"), farmIds ? inArray(workflowRecords.id, farmIds) : sql`true`))
      .orderBy(asc(workflowRecords.title)),
    db.select().from(workflowRecords).where(and(eq(workflowRecords.module, "products"), eq(workflowRecords.status, "approved")))
      .orderBy(asc(workflowRecords.title)),
  ]);
  res.json(ListInventoryLookupsResponse.parse({
    farms, products: products.map(product => ({
      id: product.id, name: product.title, approvedUseCodes: productUseCodes(product),
      safetyReference: String(product.data.safety ?? ""),
    })).filter(product => product.approvedUseCodes.length > 0),
    canReceive: a.recentMfa && a.grants.some(grant => RECEIVE_ROLES.includes(grant.role)),
    canReview: a.recentMfa && a.grants.some(grant => RECEIVE_ROLES.includes(grant.role)),
    canApply: a.recentMfa && a.grants.some(grant => APPLY_ROLES.includes(grant.role)),
  }));
});

router.get("/v1/inventory/batches", async (req, res): Promise<void> => {
  const a = actor(req), query = ListInventoryBatchesQueryParams.parse(req.query);
  if (!a.grants.some(grant => READ_ROLES.includes(grant.role))) throw new PlatformError(403, "You do not have access to inventory.");
  if (query.farmId && !scopedToFarm(a, READ_ROLES, query.farmId)) throw new PlatformError(403, "That farm is outside your assigned inventory scope.");
  const farmIds = allowedFarmIds(a, READ_ROLES), page = query.page ?? 1, pageSize = 25;
  const where = and(
    farmIds ? inArray(inventoryBatches.farmId, farmIds) : sql`true`,
    query.farmId ? eq(inventoryBatches.farmId, query.farmId) : undefined,
    query.state ? eq(inventoryBatches.state, query.state) : undefined,
    query.search ? or(ilike(inventoryBatches.batchNumber, `%${query.search}%`), ilike(inventoryBatches.supplier, `%${query.search}%`)) : undefined,
  );
  const [rows, totals] = await Promise.all([
    db.select().from(inventoryBatches).where(where).orderBy(desc(inventoryBatches.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(inventoryBatches).where(where),
  ]);
  res.json(ListInventoryBatchesResponse.parse({
    items: await listBatchSummaries(rows), total: totals[0]?.n ?? 0, page, pageSize,
  }));
});

router.post("/v1/inventory/batches", async (req, res): Promise<void> => {
  const a = actor(req), body = ReceiveInventoryBatchBody.parse(req.body);
  requireMfa(a);
  if (!scopedToFarm(a, RECEIVE_ROLES, body.farmId)) throw new PlatformError(403, "A farm-scoped manager or administrator must receive stock.");
  const receivedDate = dayString(body.receivedDate), expiresDate = dayString(body.expiresDate), today = todayIndia();
  if (receivedDate > today || expiresDate < receivedDate || expiresDate < today) throw new PlatformError(400, "Use a valid received date and a batch that has not expired.");
  const { product } = await validateApprovedProduct(body.productId);
  const [farm] = await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, body.farmId), eq(workflowRecords.module, "farms")));
  if (!farm) throw new PlatformError(404, "Farm not found.");
  try {
    const batchId = await db.transaction(async tx => {
      const [batch] = await tx.insert(inventoryBatches).values({
        farmId: body.farmId, productId: body.productId, batchNumber: body.batchNumber.trim(),
        supplier: body.supplier.trim(), receivedDate, expiresDate, unit: body.unit,
        receivedUnits: body.receivedUnits, remainingUnits: body.receivedUnits,
        state: "quarantined", sourceReference: body.sourceReference.trim(), receivedBy: a.id,
      }).returning();
      if (!batch) throw new PlatformError(500, "Could not record the received batch.");
      await tx.insert(inventoryMovements).values({
        batchId: batch.id, sequence: 1, type: "received", deltaUnits: body.receivedUnits,
        reason: "Received into quarantine pending independent release.",
        evidenceReference: body.sourceReference.trim(), actorId: a.id,
      });
      await tx.insert(auditEvents).values({
        actorId: a.id, module: "inventory-batches", recordId: batch.id, action: "inventory-received",
        reason: "Supplier batch recorded into quarantine", after: { productId: product.id, farmId: farm.id, units: body.receivedUnits, unit: body.unit },
      });
      return batch.id;
    });
    res.status(201).json(ReceiveInventoryBatchResponse.parse({ item: await getDetail(batchId, a.id) }));
  } catch (error) {
    if (postgresErrorCode(error) === "23505") throw new PlatformError(409, "That supplier batch number already exists for this farm.");
    throw error;
  }
});

router.get("/v1/inventory/batches/:batchId", async (req, res): Promise<void> => {
  const a = actor(req), { batchId } = GetInventoryBatchParams.parse(req.params);
  await batchForActor(a, batchId, READ_ROLES);
  res.json(GetInventoryBatchResponse.parse({ item: await getDetail(batchId, a.id) }));
});

router.post("/v1/inventory/batches/:batchId/evidence/uploads", async (req, res): Promise<void> => {
  const params = RequestInventoryBatchEvidenceUploadParams.parse(req.params);
  const input = RequestInventoryBatchEvidenceUploadBody.parse(req.body);
  const a = actor(req), batch = await batchForActor(a, params.batchId, RECEIVE_ROLES);
  requireMfa(a);
  if (batch.state !== "quarantined") throw new PlatformError(409, "Add receipt photos only while the batch is quarantined.");
  let uploadUrl: string;
  try { uploadUrl = await storage.getObjectEntityUploadURL(); }
  catch { throw new PlatformError(503, "Private inventory-photo storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  if (!/^\/objects\/uploads\/[a-f0-9-]+$/i.test(sourcePath)) {
    throw new PlatformError(503, "Private inventory-photo storage returned an invalid upload location.");
  }
  const name = input.name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 180) || "Supplier batch photo";
  const row = await db.transaction(async tx => {
    const [locked] = await tx.select().from(inventoryBatches).where(eq(inventoryBatches.id, batch.id)).for("update");
    if (!locked || locked.state !== "quarantined") throw new PlatformError(409, "This batch no longer accepts receipt photos.");
    const [active] = await tx.select({ total: count() }).from(inventoryBatchEvidence).where(and(
      eq(inventoryBatchEvidence.batchId, batch.id), inArray(inventoryBatchEvidence.status, ["pending", "ready"]),
    ));
    if (Number(active?.total ?? 0) >= 8) throw new PlatformError(409, "A batch allows up to 8 receipt photos.");
    const [created] = await tx.insert(inventoryBatchEvidence).values({
      batchId: batch.id, uploaderId: a.id, name, sourcePath,
      originalContentType: input.contentType, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private inventory-photo upload.");
    await tx.insert(auditEvents).values({
      actorId: a.id, module: "inventory-batches", recordId: batch.id,
      action: "inventory-evidence-upload-requested", reason: "Requested a private supplier-batch photo.",
      after: { evidenceId: created.id, size: input.size, contentType: input.contentType },
    });
    return created;
  });
  res.status(201).json(RequestInventoryBatchEvidenceUploadResponse.parse({ id: row.id, uploadUrl }));
});

router.post("/v1/inventory/batches/:batchId/evidence/:evidenceId/complete", async (req, res): Promise<void> => {
  const params = CompleteInventoryBatchEvidenceUploadParams.parse(req.params);
  const a = actor(req), batch = await batchForActor(a, params.batchId, RECEIVE_ROLES);
  requireMfa(a);
  if (batch.state !== "quarantined") throw new PlatformError(409, "This batch no longer accepts receipt photos.");
  const [row] = await db.select().from(inventoryBatchEvidence).where(and(
    eq(inventoryBatchEvidence.id, params.evidenceId), eq(inventoryBatchEvidence.batchId, batch.id),
  ));
  if (!row || row.uploaderId !== a.id) throw new PlatformError(404, "Inventory photo upload not found.");
  const [uploader] = await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(eq(platformUsers.id, row.uploaderId));
  const names = new Map(uploader ? [[uploader.id, uploader.displayName]] : []);
  if (row.status === "ready") {
    res.json(CompleteInventoryBatchEvidenceUploadResponse.parse(inventoryEvidenceDTO(row, names, a.id)));
    return;
  }
  if (row.status !== "pending") throw new PlatformError(409, "This inventory photo upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await expirePendingInventoryEvidenceUpload(row);
    throw new PlatformError(409, "This upload expired. Choose the photo again.");
  }
  let source;
  try { source = await storage.getObjectEntityFile(row.sourcePath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The photo has not finished uploading.");
    throw new PlatformError(503, "Private inventory-photo storage is temporarily unavailable.");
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
    const reason = "This file could not be validated as a supported supplier photo. Choose the photo again.";
    await db.transaction(async tx => {
      const [rejected] = await tx.update(inventoryBatchEvidence).set({ status: "rejected", reviewReason: reason })
        .where(and(eq(inventoryBatchEvidence.id, row.id), eq(inventoryBatchEvidence.status, "pending"))).returning();
      if (rejected) await tx.insert(auditEvents).values({
        actorId: a.id, module: "inventory-batches", recordId: batch.id,
        action: "inventory-evidence-upload-rejected", reason,
        before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
      });
    });
    await clearTemporaryInventoryEvidenceSource(row.id, row.sourcePath);
    throw new PlatformError(400, "Use a valid JPEG, PNG or WebP photo up to 10 MB and 36 megapixels.");
  }
  const destination = privateInventoryEvidenceDestination(batch.id, row.id);
  const sha256 = createHash("sha256").update(clean).digest("hex");
  const [reserved] = await db.update(inventoryBatchEvidence).set({ objectPath: destination.objectPath })
    .where(and(eq(inventoryBatchEvidence.id, row.id), eq(inventoryBatchEvidence.status, "pending"))).returning();
  if (!reserved) throw new PlatformError(409, "This inventory photo upload changed while being processed.");
  try {
    await destination.file.save(clean, {
      resumable: false, metadata: { contentType: "image/webp", cacheControl: "private,no-store", metadata: { sha256 } },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    let existing;
    try { [existing] = await destination.file.getMetadata(); } catch { /* The original save did not create a final object. */ }
    if (existing?.contentType !== "image/webp" || existing.metadata?.sha256 !== sha256) {
      throw new PlatformError(503, "We could not store the sanitized supplier photo. Retry the upload.");
    }
  }
  const [ready] = await db.update(inventoryBatchEvidence).set({
    status: "ready", objectPath: destination.objectPath, byteSize: clean.length, sha256,
  }).where(and(eq(inventoryBatchEvidence.id, row.id), eq(inventoryBatchEvidence.status, "pending"))).returning();
  if (!ready) {
    const [current] = await db.select().from(inventoryBatchEvidence).where(eq(inventoryBatchEvidence.id, row.id));
    if (current?.status === "ready") {
      res.json(CompleteInventoryBatchEvidenceUploadResponse.parse(inventoryEvidenceDTO(current, names, a.id)));
      return;
    }
    throw new PlatformError(409, "This photo upload changed while being processed.");
  }
  await clearTemporaryInventoryEvidenceSource(row.id, row.sourcePath);
  await db.insert(auditEvents).values({
    actorId: a.id, module: "inventory-batches", recordId: batch.id,
    action: "inventory-evidence-upload-completed", reason: "Saved sanitized private supplier-batch photo.",
    after: { evidenceId: row.id, byteSize: clean.length, sha256 },
  });
  res.json(CompleteInventoryBatchEvidenceUploadResponse.parse(inventoryEvidenceDTO(ready, names, a.id)));
});

router.get("/v1/inventory/batches/:batchId/evidence/:evidenceId/file", async (req, res): Promise<void> => {
  const params = DownloadInventoryBatchEvidenceParams.parse(req.params);
  const a = actor(req);
  await batchForActor(a, params.batchId, READ_ROLES);
  const [row] = await db.select().from(inventoryBatchEvidence).where(and(
    eq(inventoryBatchEvidence.id, params.evidenceId), eq(inventoryBatchEvidence.batchId, params.batchId),
  ));
  if (!row || !row.objectPath || row.status === "pending") throw new PlatformError(404, "Private supplier photo not found.");
  let file;
  try { file = await storage.getObjectEntityFile(row.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Private supplier photo not found.");
    throw new PlatformError(503, "Private inventory-photo storage is temporarily unavailable.");
  }
  let bytes: Buffer;
  try { [bytes] = await file.download(); }
  catch { throw new PlatformError(503, "Private inventory-photo storage is temporarily unavailable."); }
  if (!row.sha256 || bytes.length !== row.byteSize || createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
    throw new PlatformError(409, "The stored supplier photo failed its integrity check.");
  }
  res.set({
    "Content-Type": "image/webp", "Content-Disposition": 'inline; filename="supplier-batch-evidence.webp"',
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  res.status(200).send(bytes);
});

router.post("/v1/inventory/batches/:batchId/release", async (req, res): Promise<void> => {
  const a = actor(req), { batchId } = ReleaseInventoryBatchParams.parse(req.params), body = ReleaseInventoryBatchBody.parse(req.body);
  requireMfa(a);
  const [updated] = await db.transaction(async tx => {
    const batch = await lockedBatchForActor(a, batchId, RECEIVE_ROLES, tx);
    if (batch.state !== "quarantined") throw new PlatformError(409, "Only a quarantined batch can be released.");
    if (batch.receivedBy === a.id) throw new PlatformError(403, "A different authorized manager must independently release this receipt.");
    if (batch.expiresDate < todayIndia()) throw new PlatformError(409, "Expired stock cannot be released for use.");
    const evidence = await tx.select().from(inventoryBatchEvidence).where(and(
      eq(inventoryBatchEvidence.batchId, batch.id),
      inArray(inventoryBatchEvidence.status, ["pending", "ready"]),
    )).for("update");
    if (evidence.some(item => item.status === "pending") || !evidence.some(item =>
      item.status === "ready" && item.objectPath && item.sha256,
    )) {
      throw new PlatformError(409, "Attach at least one validated private supplier photo before release.");
    }
    const { product } = await validateApprovedProductInTx(batch.productId, tx);
    const changed = await appendMovement(tx, batch, a, {
      type: "released", deltaUnits: 0, reason: body.reason.trim(), evidenceReference: body.evidenceReference.trim(),
    }, { state: "available", releasedBy: a.id });
    await tx.update(inventoryBatchEvidence).set({
      status: "released", reviewerId: a.id, reviewedAt: new Date(), reviewReason: body.reason.trim(),
    }).where(and(eq(inventoryBatchEvidence.batchId, batch.id), eq(inventoryBatchEvidence.status, "ready")));
    await tx.insert(auditEvents).values({
      actorId: a.id, module: "inventory-batches", recordId: batch.id,
      action: "inventory-evidence-reviewed", reason: body.reason.trim(),
      after: { evidenceIds: evidence.filter(item => item.status === "ready").map(item => item.id), result: "released" },
    });
    if (!product) throw new PlatformError(409, "Product approval is not current.");
    return [changed];
  });
  res.json(ReleaseInventoryBatchResponse.parse({ item: await getDetail(updated!.id, a.id) }));
});

router.post("/v1/inventory/batches/:batchId/adjustments", async (req, res): Promise<void> => {
  const a = actor(req), { batchId } = AdjustInventoryBatchParams.parse(req.params), body = AdjustInventoryBatchBody.parse(req.body);
  requireMfa(a);
  if (body.deltaUnits >= 0) throw new PlatformError(400, "Use a new receipt for added stock; adjustments can only record verified losses.");
  const [updated] = await db.transaction(async tx => {
    const batch = await lockedBatchForActor(a, batchId, RECEIVE_ROLES, tx);
    if (["recalled", "depleted"].includes(batch.state)) throw new PlatformError(409, "Recalled or depleted stock cannot be adjusted.");
    const remainingUnits = batch.remainingUnits + body.deltaUnits;
    if (remainingUnits < 0) throw new PlatformError(409, "An adjustment cannot reduce stock below zero.");
    const changed = await appendMovement(tx, batch, a, {
      type: "adjustment", deltaUnits: body.deltaUnits, reason: body.reason.trim(), evidenceReference: body.evidenceReference.trim(),
    }, { remainingUnits, state: remainingUnits === 0 ? "depleted" : batch.state });
    return [changed];
  });
  res.json(AdjustInventoryBatchResponse.parse({ item: await getDetail(updated!.id, a.id) }));
});

router.post("/v1/inventory/batches/:batchId/recalls", async (req, res): Promise<void> => {
  const a = actor(req), { batchId } = RecallInventoryBatchParams.parse(req.params), body = RecallInventoryBatchBody.parse(req.body);
  requireMfa(a);
  const [updated] = await db.transaction(async tx => {
    const batch = await lockedBatchForActor(a, batchId, RECEIVE_ROLES, tx);
    if (batch.state === "recalled" || batch.state === "depleted") throw new PlatformError(409, "This batch is already recalled or depleted.");
    const changed = await appendMovement(tx, batch, a, {
      type: "recall", deltaUnits: 0, reason: body.reason.trim(), evidenceReference: body.evidenceReference.trim(),
    }, { state: "recalled" });
    return [changed];
  });
  res.json(RecallInventoryBatchResponse.parse({ item: await getDetail(updated!.id, a.id) }));
});

router.post("/v1/inventory/batches/:batchId/applications", async (req, res): Promise<void> => {
  const a = actor(req), { batchId } = ApplyInventoryBatchParams.parse(req.params), body = ApplyInventoryBatchBody.parse(req.body);
  requireMfa(a);
  let result: readonly [typeof inventoryBatches.$inferSelect, boolean];
  try {
    result = await db.transaction(async tx => {
      const batch = await lockedBatchForActor(a, batchId, APPLY_ROLES, tx);
      const [existing] = await tx.select().from(inventoryMovements).where(eq(inventoryMovements.idempotencyKey, body.idempotencyKey));
      if (existing) {
        if (existing.batchId !== batch.id || existing.taskId !== body.taskId || existing.recommendationId !== body.recommendationId ||
          existing.deltaUnits !== -body.units) throw new PlatformError(409, "This application key was already used for different inventory data.");
        return [batch, false] as const;
      }
      if (batch.state !== "available") throw new PlatformError(409, "Only independently released stock can be applied.");
      if (batch.expiresDate < todayIndia()) throw new PlatformError(409, "Expired stock cannot be applied.");
      if (body.units > batch.remainingUnits) throw new PlatformError(409, "There is not enough released stock for this application.");
      const [task] = await tx.select().from(workflowRecords)
        .where(and(eq(workflowRecords.id, body.taskId), eq(workflowRecords.module, "tasks"))).for("update");
      if (!task || !recordFarmAllowed(a, APPLY_ROLES, task) || task.farmId !== batch.farmId || !task.treeId) {
        throw new PlatformError(404, "Assigned field task not found.");
      }
      if (task.status !== "in-progress" || task.data.recommendationId !== body.recommendationId) {
        throw new PlatformError(409, "The task must be in progress and linked to this approved recommendation.");
      }
      if (a.grants.some(grant => grant.role === "farm-worker") && task.assigneeId !== a.id) {
        throw new PlatformError(403, "Farm workers can apply stock only on their own assigned tasks.");
      }
      const [recommendation] = await tx.select().from(workflowRecords)
        .where(and(eq(workflowRecords.id, body.recommendationId), eq(workflowRecords.module, "recommendations"))).for("update");
      if (!recommendation || recommendation.status !== "approved" || !recordFarmAllowed(a, APPLY_ROLES, recommendation) ||
        recommendation.farmId !== batch.farmId || recommendation.treeId !== task.treeId ||
        recommendation.data.productId !== batch.productId ||
        String(recommendation.data.approvedUseCode ?? "").trim().toUpperCase() !== body.approvedUseCode.trim().toUpperCase()) {
        throw new PlatformError(409, "Application must match the current approved recommendation, product, farm, tree and use code.");
      }
      const { codes } = await validateApprovedProductInTx(batch.productId, tx);
      if (!codes.includes(body.approvedUseCode.trim().toUpperCase())) throw new PlatformError(409, "The product is not approved for this use code.");
      if (recommendation.data.unit !== batch.unit) throw new PlatformError(409, "Application and recommendation units do not match this stock batch.");
      const allowedUnits = Number(recommendation.data.quantityUnits);
      if (!Number.isSafeInteger(allowedUnits) || allowedUnits <= 0) throw new PlatformError(409, "The approved recommendation does not contain a valid exact quantity.");
      const priorApplications = await tx.select({ deltaUnits: inventoryMovements.deltaUnits })
        .from(inventoryMovements).where(and(
          eq(inventoryMovements.recommendationId, recommendation.id),
          eq(inventoryMovements.type, "application"),
        ));
      const previouslyApplied = priorApplications.reduce((sum, movement) => sum - movement.deltaUnits, 0);
      if (previouslyApplied + body.units > allowedUnits) throw new PlatformError(409, "This application would exceed the expert-approved quantity.");
      const remainingUnits = batch.remainingUnits - body.units;
      const changed = await appendMovement(tx, batch, a, {
        type: "application", deltaUnits: -body.units, reason: body.reason.trim(),
        evidenceReference: body.evidenceReference.trim(), taskId: task.id,
        recommendationId: recommendation.id, idempotencyKey: body.idempotencyKey,
      }, { remainingUnits, state: remainingUnits === 0 ? "depleted" : "available" });
      return [changed, true] as const;
    });
  } catch (error) {
    if (postgresErrorCode(error) === "23505") throw new PlatformError(409, "This application key was already used by another stock movement.");
    throw error;
  }
  const [updated, created] = result;
  const response = ApplyInventoryBatchResponse.parse({ item: await getDetail(updated!.id, a.id) });
  res.status(created ? 201 : 200).json(response);
});

export default router;
