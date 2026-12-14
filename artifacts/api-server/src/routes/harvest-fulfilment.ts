import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import type { Response } from "express";
import rateLimit from "express-rate-limit";
import sharp from "sharp";
import { and, asc, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  adoptionOrders, auditEvents, db, giftCertificates, giftHarvestAllocations, harvestAllocations,
  harvestFulfilmentEvidence, harvestFulfilmentEvents, harvestFulfilments, harvestLots, platformUsers, workflowRecords,
} from "@workspace/db";
import {
  ConfirmHarvestFulfilmentReceiptParams, ConfirmHarvestFulfilmentReceiptResponse,
  CompleteHarvestFulfilmentEvidenceUploadParams, CompleteHarvestFulfilmentEvidenceUploadResponse,
  CreateHarvestFulfilmentBody, CreateHarvestFulfilmentResponse,
  DownloadHarvestFulfilmentEvidenceParams, ListHarvestFulfilmentEvidenceParams, ListHarvestFulfilmentEvidenceResponse,
  ListHarvestFulfilmentsQueryParams, ListHarvestFulfilmentsResponse, ListMyHarvestFulfilmentsResponse,
  RequestHarvestFulfilmentEvidenceUploadBody, RequestHarvestFulfilmentEvidenceUploadParams,
  RequestHarvestFulfilmentEvidenceUploadResponse,
  TransitionHarvestFulfilmentBody, TransitionHarvestFulfilmentParams, TransitionHarvestFulfilmentResponse,
} from "@workspace/api-zod";
import { actor, can, identify, isAdmin, PlatformError, requireMfa } from "../lib/platform/access";
import { notify } from "../lib/platform/notifications";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import { clearTemporaryFulfilmentEvidenceSource, expirePendingFulfilmentEvidenceUpload } from "../lib/platform/harvest-fulfilment-evidence-cleanup";

const router: IRouter = Router();
const STAFF_ROLES = ["administrator", "super-administrator", "farm-manager", "harvest-operator"];
const locked = sql`SELECT pg_advisory_xact_lock(73421891)`;
const storage = new ObjectStorageService();
const photoUploadLimit = rateLimit({ windowMs: 60 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });
const photoCompleteLimit = rateLimit({ windowMs: 60 * 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false });
router.use("/v1/harvest/fulfilments", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); next();
});
router.use("/v1/harvest/fulfilments/:id/evidence", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); next();
});
router.use("/v1/harvest/fulfilments/:id/evidence/uploads", photoUploadLimit);
router.use("/v1/harvest/fulfilments/:id/evidence/:evidenceId/complete", photoCompleteLimit);
router.use("/v1/me/harvest-fulfilments", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); next();
});

function requireStaff(a: ReturnType<typeof actor>, farmId: string) {
  if (!can(a, STAFF_ROLES, farmId)) throw new PlatformError(403, "Harvest fulfilment access is outside your farm scope.");
}

async function getScopedFulfilment(id: string, a: ReturnType<typeof actor>) {
  const [row] = await db.select().from(harvestFulfilments).where(eq(harvestFulfilments.id, id));
  if (!row) throw new PlatformError(404, "Harvest fulfilment record not found.");
  requireStaff(a, row.farmId);
  return row;
}

function fulfilmentEvidenceDTO(
  row: typeof harvestFulfilmentEvidence.$inferSelect,
  fulfilmentId: string,
  names: Map<string, string>,
  currentUserId: string,
) {
  return {
    id: row.id, action: row.action as "packing" | "dispatch" | "delivery" | "pickup" | "exception" | "other",
    name: row.name, status: row.status as "pending" | "ready" | "rejected",
    byteSize: row.byteSize, sha256: row.sha256, reviewReason: row.reviewReason,
    uploadedByName: names.get(row.uploaderId) ?? "Staff member", ownedByMe: row.uploaderId === currentUserId,
    createdAt: row.createdAt,
    fileUrl: row.status === "ready" && row.objectPath && row.sha256
      ? `/api/v1/harvest/fulfilments/${fulfilmentId}/evidence/${row.id}/file` : null,
  };
}

function privateFulfilmentEvidenceDestination(fulfilmentId: string, evidenceId: string) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private fulfilment-photo storage is not connected.");
  const suffix = `harvest-fulfilment-evidence/${fulfilmentId}/${evidenceId}.webp`;
  const objectPath = `/objects/${suffix}`;
  return { objectPath, file: objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/")) };
}

async function sendFulfilmentEvidence(res: Response, row: typeof harvestFulfilmentEvidence.$inferSelect) {
  if (!row.objectPath || !row.sha256 || row.status !== "ready") throw new PlatformError(404, "Private fulfilment proof not found.");
  let file;
  try { file = await storage.getObjectEntityFile(row.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Private fulfilment proof not found.");
    throw new PlatformError(503, "Private fulfilment-photo storage is temporarily unavailable.");
  }
  let bytes: Buffer;
  try { [bytes] = await file.download(); }
  catch { throw new PlatformError(503, "Private fulfilment-photo storage is temporarily unavailable."); }
  if (bytes.length !== row.byteSize || createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
    throw new PlatformError(409, "The stored fulfilment photo failed its integrity check.");
  }
  res.set({
    "Content-Type": "image/webp", "Content-Disposition": 'inline; filename="fulfilment-evidence.webp"',
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  }).send(bytes);
}

async function fulfilmentDTO(row: typeof harvestFulfilments.$inferSelect, customerView = false) {
  const [[lot], [farm], [tree], events] = await Promise.all([
    db.select().from(harvestLots).where(eq(harvestLots.id, row.lotId)),
    db.select().from(workflowRecords).where(eq(workflowRecords.id, row.farmId)),
    db.select().from(workflowRecords).where(eq(workflowRecords.id, row.treeId)),
    db.select().from(harvestFulfilmentEvents).where(eq(harvestFulfilmentEvents.fulfilmentId, row.id))
      .orderBy(asc(harvestFulfilmentEvents.createdAt), asc(harvestFulfilmentEvents.id)),
  ]);
  if (!lot || !farm || !tree) throw new PlatformError(500, "Harvest fulfilment history is incomplete.");
  return {
    id: row.id, lotId: row.lotId, lotRevision: row.lotRevision, lotCode: lot.lotCode, harvestDate: lot.harvestDate,
    farmId: row.farmId, farmName: farm.title, treeId: row.treeId, treeName: tree.title,
    treeCode: String(tree.data.treeCode ?? ""), season: row.season,
    allocationType: row.harvestAllocationId ? "adoption" as const : "gift" as const,
    allocationId: row.harvestAllocationId ?? row.giftHarvestAllocationId!,
    fulfilmentMethod: row.fulfilmentMethod as "pickup" | "delivery", quantityGrams: row.quantityGrams,
    packageReference: row.packageReference, carrierName: row.carrierName, trackingReference: row.trackingReference,
    status: row.status as "packed" | "ready" | "dispatched" | "delivered" | "collected" | "received" | "exception" | "cancelled",
    resumeStatus: row.resumeStatus, lastEvidenceReference: row.lastEvidenceReference,
    receivedAt: row.receivedAt, createdAt: row.createdAt, updatedAt: row.updatedAt,
    events: events.map(event => ({
      id: event.id, fromStatus: event.fromStatus, toStatus: event.toStatus, action: event.action,
      reason: customerView ? "Status updated by farm operations." : event.reason,
      evidenceReference: customerView ? "" : event.evidenceReference, createdAt: event.createdAt,
    })),
  };
}

async function appendEvent(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  input: { id: string; fromStatus: string | null; toStatus: string; action: string; reason: string; evidenceReference?: string; actorId: string; details?: Record<string, unknown> },
) {
  const [event] = await tx.insert(harvestFulfilmentEvents).values({
    fulfilmentId: input.id, fromStatus: input.fromStatus, toStatus: input.toStatus, action: input.action,
    reason: input.reason.trim(), evidenceReference: input.evidenceReference?.trim() ?? "",
    actorId: input.actorId, details: input.details ?? {},
  }).returning({ id: harvestFulfilmentEvents.id });
  return event!.id;
}

async function notifyFulfilmentCustomer(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  row: typeof harvestFulfilments.$inferSelect,
  eventId: string,
) {
  let userId: string | null | undefined;
  if (row.harvestAllocationId) {
    const [allocation] = await tx.select().from(harvestAllocations).where(eq(harvestAllocations.id, row.harvestAllocationId));
    if (allocation) {
      const [order] = await tx.select({ customerId: adoptionOrders.customerId }).from(adoptionOrders)
        .where(eq(adoptionOrders.id, allocation.orderId));
      userId = order?.customerId;
    }
  } else if (row.giftHarvestAllocationId) {
    const [allocation] = await tx.select().from(giftHarvestAllocations).where(eq(giftHarvestAllocations.id, row.giftHarvestAllocationId));
    if (allocation) {
      const [certificate] = await tx.select({ claimedBy: giftCertificates.claimedBy }).from(giftCertificates)
        .where(eq(giftCertificates.id, allocation.giftCertificateId));
      userId = certificate?.claimedBy;
    }
  }
  if (!userId) return;
  const labels: Record<string, { en: string; ta: string }> = {
    packed: { en: "packed", ta: "பொதியிடப்பட்டது" },
    ready: { en: "ready", ta: "தயார்" },
    dispatched: { en: "on its way", ta: "அனுப்பப்பட்டது" },
    delivered: { en: "marked delivered", ta: "வழங்கப்பட்டதாகப் பதிவு செய்யப்பட்டது" },
    collected: { en: "collected", ta: "பெற்றுக்கொள்ளப்பட்டது" },
    exception: { en: "needs staff attention", ta: "குழு கவனம் தேவை" },
    cancelled: { en: "cancelled", ta: "ரத்து செய்யப்பட்டது" },
  };
  const label = labels[row.status] ?? { en: "updated", ta: "புதுப்பிக்கப்பட்டது" };
  const trackingReference = row.trackingReference ?? "";
  await notify(tx, {
    userId, eventKey: `harvest-fulfilment:${eventId}`,
    title: `Your harvest package is ${label.en}`,
    body: `Package ${row.packageReference} is ${label.en}.${trackingReference ? ` Tracking: ${trackingReference}.` : ""} View your harvest details.`,
    titleTa: `உங்கள் அறுவடைப் பொதி ${label.ta}`,
    bodyTa: `${row.packageReference} என்ற பொதி ${label.ta}.${trackingReference ? ` கண்காணிப்பு: ${trackingReference}.` : ""} விவரங்களைப் பார்க்கவும்.`,
    href: "/portal/harvest", templateKey: "harvest-fulfilment-update",
    variables: { packageReference: row.packageReference, status: label.en, statusTa: label.ta, trackingReference },
  });
}

router.post("/v1/harvest/fulfilments", async (req, res): Promise<void> => {
  const a = actor(req), input = CreateHarvestFulfilmentBody.parse(req.body);
  const result = await db.transaction(async tx => {
    await tx.execute(locked);
    let allocation: typeof harvestAllocations.$inferSelect | null = null;
    let giftAllocation: typeof giftHarvestAllocations.$inferSelect | null = null;
    let method: string;
    if (input.allocationType === "adoption") {
      [allocation] = await tx.select().from(harvestAllocations).where(eq(harvestAllocations.id, input.allocationId)).for("update");
      if (!allocation) throw new PlatformError(404, "Adoption harvest allocation not found.");
      method = allocation.fulfilment;
    } else {
      [giftAllocation] = await tx.select().from(giftHarvestAllocations).where(eq(giftHarvestAllocations.id, input.allocationId)).for("update");
      if (!giftAllocation) throw new PlatformError(404, "Gift harvest allocation not found.");
      const [certificate] = await tx.select().from(giftCertificates).where(eq(giftCertificates.id, giftAllocation.giftCertificateId));
      if (!certificate?.claimedBy) throw new PlatformError(409, "A recipient must claim the gift certificate before packing its yield.");
      method = certificate.fulfilment;
    }
    const source = allocation ?? giftAllocation!;
    requireStaff(a, source.farmId); requireMfa(a);
    if (method !== "pickup" && method !== "delivery") throw new PlatformError(409, "This saved purchase does not include physical pickup or delivery.");
    const [lot] = await tx.select().from(harvestLots).where(eq(harvestLots.id, source.lotId)).for("update");
    if (!lot || lot.state !== "verified" || lot.currentRevision !== source.lotRevision) {
      throw new PlatformError(409, "Only allocations from the current independently verified harvest can be packed.");
    }
    const [existing] = await tx.select().from(harvestFulfilments).where(and(
      eq(harvestFulfilments.farmId, source.farmId), eq(harvestFulfilments.packageReference, input.packageReference.trim()),
    ));
    if (existing) {
      const sameSource = existing.harvestAllocationId === (allocation?.id ?? null) &&
        existing.giftHarvestAllocationId === (giftAllocation?.id ?? null);
      if (sameSource && existing.quantityGrams === input.quantityGrams) return existing;
      throw new PlatformError(409, "That package reference is already used for another shipment.");
    }
    const currentPackages = await tx.select().from(harvestFulfilments).where(and(
      allocation ? eq(harvestFulfilments.harvestAllocationId, allocation.id) : eq(harvestFulfilments.giftHarvestAllocationId, giftAllocation!.id),
    ));
    const packedGrams = currentPackages.filter(item => item.status !== "cancelled")
      .reduce((sum, item) => sum + item.quantityGrams, 0);
    if (input.quantityGrams > source.allocatedGrams - packedGrams) {
      throw new PlatformError(409, "Package quantity exceeds the yield still available for this customer allocation.");
    }
    const [saved] = await tx.insert(harvestFulfilments).values({
      lotId: source.lotId, lotRevision: source.lotRevision,
      harvestAllocationId: allocation?.id ?? null, giftHarvestAllocationId: giftAllocation?.id ?? null,
      farmId: source.farmId, treeId: source.treeId, season: source.season,
      fulfilmentMethod: method, quantityGrams: input.quantityGrams,
      packageReference: input.packageReference.trim(), status: "packed",
      packedBy: a.id, updatedBy: a.id,
    }).returning();
    const eventId = await appendEvent(tx, { id: saved!.id, fromStatus: null, toStatus: "packed", action: "packed",
      reason: input.reason, actorId: a.id });
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "harvest-fulfilment-packed", module: "harvest-fulfilments", recordId: saved!.id,
      reason: input.reason.trim(), after: { allocationType: input.allocationType, quantityGrams: input.quantityGrams, packageReference: saved!.packageReference },
    });
    await notifyFulfilmentCustomer(tx, saved!, eventId);
    return saved!;
  });
  res.status(201).json(CreateHarvestFulfilmentResponse.parse({ item: await fulfilmentDTO(result) }));
});

router.get("/v1/harvest/fulfilments", async (req, res): Promise<void> => {
  const a = actor(req), query = ListHarvestFulfilmentsQueryParams.parse(req.query);
  if (!isAdmin(a) && !a.grants.some(grant => STAFF_ROLES.includes(grant.role))) throw new PlatformError(403, "Harvest fulfilment access is required.");
  if (query.farmId) requireStaff(a, query.farmId);
  const page = query.page ?? 1, pageSize = 25;
  const scope = and(
    isAdmin(a) ? sql`true` : or(...a.grants.filter(grant => STAFF_ROLES.includes(grant.role))
      .map(grant => grant.scope === "*" ? sql`true` : eq(harvestFulfilments.farmId, grant.scope))),
    query.farmId ? eq(harvestFulfilments.farmId, query.farmId) : undefined,
    query.lotId ? eq(harvestFulfilments.lotId, query.lotId) : undefined,
  );
  const [rows, total] = await Promise.all([
    db.select().from(harvestFulfilments).where(scope).orderBy(desc(harvestFulfilments.createdAt), desc(harvestFulfilments.id))
      .limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(harvestFulfilments).where(scope),
  ]);
  res.json(ListHarvestFulfilmentsResponse.parse({
    items: await Promise.all(rows.map(row => fulfilmentDTO(row))), total: total[0]?.n ?? 0, page, pageSize,
  }));
});

router.get("/v1/harvest/fulfilments/:id/evidence", async (req, res): Promise<void> => {
  const a = actor(req), { id } = ListHarvestFulfilmentEvidenceParams.parse(req.params);
  const fulfilment = await getScopedFulfilment(id, a);
  const rows = await db.select().from(harvestFulfilmentEvidence)
    .where(eq(harvestFulfilmentEvidence.fulfilmentId, fulfilment.id))
    .orderBy(desc(harvestFulfilmentEvidence.createdAt), desc(harvestFulfilmentEvidence.id));
  const uploaderIds = [...new Set(rows.map(row => row.uploaderId))];
  const people = uploaderIds.length
    ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName }).from(platformUsers).where(inArray(platformUsers.id, uploaderIds))
    : [];
  const names = new Map(people.map(person => [person.id, person.displayName]));
  res.json(ListHarvestFulfilmentEvidenceResponse.parse({
    items: rows.map(row => fulfilmentEvidenceDTO(row, fulfilment.id, names, a.id)),
    canUpload: !["received", "cancelled"].includes(fulfilment.status) && a.recentMfa && can(a, STAFF_ROLES, fulfilment.farmId),
  }));
});

router.post("/v1/harvest/fulfilments/:id/evidence/uploads", async (req, res): Promise<void> => {
  const params = RequestHarvestFulfilmentEvidenceUploadParams.parse(req.params);
  const input = RequestHarvestFulfilmentEvidenceUploadBody.parse(req.body);
  const a = actor(req), fulfilment = await getScopedFulfilment(params.id, a);
  requireMfa(a);
  if (["received", "cancelled"].includes(fulfilment.status)) throw new PlatformError(409, "This package no longer accepts proof photos.");
  let uploadUrl: string;
  try { uploadUrl = await storage.getObjectEntityUploadURL(); }
  catch { throw new PlatformError(503, "Private fulfilment-photo storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  if (!/^\/objects\/uploads\/[a-f0-9-]+$/i.test(sourcePath)) {
    throw new PlatformError(503, "Private fulfilment-photo storage returned an invalid upload location.");
  }
  const name = input.name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 180) || "Fulfilment proof photo";
  const created = await db.transaction(async tx => {
    await tx.execute(locked);
    const [current] = await tx.select().from(harvestFulfilments).where(eq(harvestFulfilments.id, fulfilment.id)).for("update");
    if (!current || ["received", "cancelled"].includes(current.status)) throw new PlatformError(409, "This package no longer accepts proof photos.");
    const [active] = await tx.select({ total: count() }).from(harvestFulfilmentEvidence).where(and(
      eq(harvestFulfilmentEvidence.fulfilmentId, current.id),
      inArray(harvestFulfilmentEvidence.status, ["pending", "ready"]),
    ));
    if (Number(active?.total ?? 0) >= 8) throw new PlatformError(409, "A package allows up to 8 proof photos.");
    const [row] = await tx.insert(harvestFulfilmentEvidence).values({
      fulfilmentId: current.id, uploaderId: a.id, action: input.action, name, sourcePath,
      originalContentType: input.contentType, originalByteSize: input.size,
    }).returning();
    if (!row) throw new PlatformError(503, "Could not register the private fulfilment-photo upload.");
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "harvest-fulfilment-evidence-upload-requested", module: "harvest-fulfilments",
      recordId: current.id, reason: "Requested a private package proof photo.",
      after: { evidenceId: row.id, action: row.action, size: input.size, contentType: input.contentType },
    });
    return row;
  });
  res.status(201).json(RequestHarvestFulfilmentEvidenceUploadResponse.parse({ id: created.id, uploadUrl }));
});

router.post("/v1/harvest/fulfilments/:id/evidence/:evidenceId/complete", async (req, res): Promise<void> => {
  const params = CompleteHarvestFulfilmentEvidenceUploadParams.parse(req.params);
  const a = actor(req), fulfilment = await getScopedFulfilment(params.id, a);
  requireMfa(a);
  if (["received", "cancelled"].includes(fulfilment.status)) throw new PlatformError(409, "This package no longer accepts proof photos.");
  const [row] = await db.select().from(harvestFulfilmentEvidence).where(and(
    eq(harvestFulfilmentEvidence.id, params.evidenceId), eq(harvestFulfilmentEvidence.fulfilmentId, fulfilment.id),
  ));
  if (!row || row.uploaderId !== a.id) throw new PlatformError(404, "Fulfilment photo upload not found.");
  const [uploader] = await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(eq(platformUsers.id, row.uploaderId));
  const names = new Map(uploader ? [[uploader.id, uploader.displayName]] : []);
  if (row.status === "ready") {
    res.json(CompleteHarvestFulfilmentEvidenceUploadResponse.parse(fulfilmentEvidenceDTO(row, fulfilment.id, names, a.id)));
    return;
  }
  if (row.status !== "pending") throw new PlatformError(409, "This fulfilment photo upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await expirePendingFulfilmentEvidenceUpload(row);
    throw new PlatformError(409, "This upload expired. Choose the photo again.");
  }
  let source;
  try { source = await storage.getObjectEntityFile(row.sourcePath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The photo has not finished uploading.");
    throw new PlatformError(503, "Private fulfilment-photo storage is temporarily unavailable.");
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
    const reason = "This file could not be validated as a supported proof photo. Choose the photo again.";
    const [rejected] = await db.update(harvestFulfilmentEvidence).set({ status: "rejected", reviewReason: reason })
      .where(and(eq(harvestFulfilmentEvidence.id, row.id), eq(harvestFulfilmentEvidence.status, "pending"))).returning();
    if (rejected) await db.insert(auditEvents).values({
      actorId: a.id, action: "harvest-fulfilment-evidence-upload-rejected", module: "harvest-fulfilments",
      recordId: fulfilment.id, reason, after: { evidenceId: row.id, status: "rejected" },
    });
    await clearTemporaryFulfilmentEvidenceSource(row.id, row.sourcePath);
    throw new PlatformError(400, "Use a valid JPEG, PNG or WebP photo up to 10 MB and 36 megapixels.");
  }
  const destination = privateFulfilmentEvidenceDestination(fulfilment.id, row.id);
  const sha256 = createHash("sha256").update(clean).digest("hex");
  const [reserved] = await db.update(harvestFulfilmentEvidence).set({ objectPath: destination.objectPath })
    .where(and(eq(harvestFulfilmentEvidence.id, row.id), eq(harvestFulfilmentEvidence.status, "pending"))).returning();
  if (!reserved) throw new PlatformError(409, "This fulfilment photo upload changed while being processed.");
  try {
    await destination.file.save(clean, {
      resumable: false,
      metadata: { contentType: "image/webp", cacheControl: "private,no-store", metadata: { sha256 } },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    const [existing] = await destination.file.getMetadata().then(result => result).catch(() => [null]);
    if (existing?.contentType !== "image/webp" || existing.metadata?.sha256 !== sha256) {
      throw new PlatformError(503, "We could not store the sanitized proof photo. Retry the upload.");
    }
  }
  const [ready] = await db.update(harvestFulfilmentEvidence).set({
    status: "ready", objectPath: destination.objectPath, byteSize: clean.length, sha256,
  }).where(and(eq(harvestFulfilmentEvidence.id, row.id), eq(harvestFulfilmentEvidence.status, "pending"))).returning();
  if (!ready) {
    const [current] = await db.select().from(harvestFulfilmentEvidence).where(eq(harvestFulfilmentEvidence.id, row.id));
    if (current?.status === "ready") {
      res.json(CompleteHarvestFulfilmentEvidenceUploadResponse.parse(fulfilmentEvidenceDTO(current, fulfilment.id, names, a.id)));
      return;
    }
    throw new PlatformError(409, "This proof photo upload changed while being processed.");
  }
  await clearTemporaryFulfilmentEvidenceSource(row.id, row.sourcePath);
  await db.insert(auditEvents).values({
    actorId: a.id, action: "harvest-fulfilment-evidence-upload-completed", module: "harvest-fulfilments",
    recordId: fulfilment.id, reason: "Saved a sanitized private package proof photo.",
    after: { evidenceId: row.id, action: row.action, byteSize: clean.length, sha256 },
  });
  res.json(CompleteHarvestFulfilmentEvidenceUploadResponse.parse(fulfilmentEvidenceDTO(ready, fulfilment.id, names, a.id)));
});

router.get("/v1/harvest/fulfilments/:id/evidence/:evidenceId/file", async (req, res): Promise<void> => {
  const params = DownloadHarvestFulfilmentEvidenceParams.parse(req.params);
  const a = actor(req), fulfilment = await getScopedFulfilment(params.id, a);
  const [row] = await db.select().from(harvestFulfilmentEvidence).where(and(
    eq(harvestFulfilmentEvidence.id, params.evidenceId), eq(harvestFulfilmentEvidence.fulfilmentId, fulfilment.id),
  ));
  if (!row) throw new PlatformError(404, "Fulfilment photo not found.");
  await sendFulfilmentEvidence(res, row);
});

router.post("/v1/harvest/fulfilments/:id/transition", async (req, res): Promise<void> => {
  const a = actor(req), { id } = TransitionHarvestFulfilmentParams.parse(req.params);
  const input = TransitionHarvestFulfilmentBody.parse(req.body);
  const saved = await db.transaction(async tx => {
    await tx.execute(locked);
    const [row] = await tx.select().from(harvestFulfilments).where(eq(harvestFulfilments.id, id)).for("update");
    if (!row) throw new PlatformError(404, "Harvest fulfilment record not found.");
    requireStaff(a, row.farmId); requireMfa(a);
    let status = row.status, resumeStatus = row.resumeStatus, evidenceReference = input.evidenceReference?.trim() ?? "";
    const fromStatus = row.status;
    switch (input.action) {
      case "ready":
        if (row.status !== "packed") throw new PlatformError(409, "Only packed produce can be marked ready.");
        status = "ready"; break;
      case "dispatch":
        if (row.status !== "ready" || row.fulfilmentMethod !== "delivery") throw new PlatformError(409, "Only ready delivery packages can be dispatched.");
        if (!input.carrierName?.trim() || !input.trackingReference?.trim()) throw new PlatformError(400, "Enter the carrier and tracking reference before dispatch.");
        status = "dispatched"; break;
      case "delivered":
        if (row.status !== "dispatched" || row.fulfilmentMethod !== "delivery") throw new PlatformError(409, "Only dispatched delivery packages can be marked delivered.");
        if (evidenceReference.length < 5) throw new PlatformError(400, "Enter a delivery proof reference.");
        status = "delivered"; break;
      case "collected":
        if (row.status !== "ready" || row.fulfilmentMethod !== "pickup") throw new PlatformError(409, "Only ready pickup packages can be marked collected.");
        if (evidenceReference.length < 5) throw new PlatformError(400, "Enter a pickup proof reference.");
        status = "collected"; break;
      case "exception":
        if (["received", "cancelled", "exception"].includes(row.status)) throw new PlatformError(409, "This package cannot be moved into exception from its current state.");
        status = "exception"; resumeStatus = row.status; break;
      case "resolve":
        if (row.status !== "exception" || !row.resumeStatus) throw new PlatformError(409, "Only a package with a saved prior state can be resolved.");
        status = row.resumeStatus; resumeStatus = null; break;
      case "cancel":
        if (!["packed", "ready", "exception"].includes(row.status)) throw new PlatformError(409, "Only a package that has not left the farm can be cancelled.");
        status = "cancelled"; resumeStatus = null; break;
    }
    const [updated] = await tx.update(harvestFulfilments).set({
      status, resumeStatus,
      ...(input.action === "dispatch" ? { carrierName: input.carrierName!.trim(), trackingReference: input.trackingReference!.trim() } : {}),
      ...(evidenceReference ? { lastEvidenceReference: evidenceReference } : {}),
      updatedBy: a.id, updatedAt: new Date(),
    }).where(eq(harvestFulfilments.id, row.id)).returning();
    const eventId = await appendEvent(tx, {
      id: row.id, fromStatus, toStatus: status, action: input.action, reason: input.reason,
      evidenceReference, actorId: a.id,
      details: { ...(input.action === "dispatch" ? { carrierName: input.carrierName!.trim(), trackingReference: input.trackingReference!.trim() } : {}) },
    });
    await tx.insert(auditEvents).values({
      actorId: a.id, action: `harvest-fulfilment-${input.action}`, module: "harvest-fulfilments", recordId: row.id,
      reason: input.reason.trim(), before: { status: fromStatus }, after: { status },
    });
    await notifyFulfilmentCustomer(tx, updated!, eventId);
    return updated!;
  });
  res.json(TransitionHarvestFulfilmentResponse.parse({ item: await fulfilmentDTO(saved) }));
});

router.get("/v1/me/harvest-fulfilments", async (req, res): Promise<void> => {
  const a = actor(req);
  const [adoptionIds, giftIds] = await Promise.all([
    db.select({ id: harvestAllocations.id }).from(harvestAllocations)
      .innerJoin(adoptionOrders, eq(adoptionOrders.id, harvestAllocations.orderId)).where(eq(adoptionOrders.customerId, a.id)),
    db.select({ id: giftHarvestAllocations.id }).from(giftHarvestAllocations)
      .innerJoin(giftCertificates, eq(giftCertificates.id, giftHarvestAllocations.giftCertificateId))
      .where(eq(giftCertificates.claimedBy, a.id)),
  ]);
  const ownership = [
    adoptionIds.length ? inArray(harvestFulfilments.harvestAllocationId, adoptionIds.map(row => row.id)) : undefined,
    giftIds.length ? inArray(harvestFulfilments.giftHarvestAllocationId, giftIds.map(row => row.id)) : undefined,
  ].filter(Boolean);
  const rows = ownership.length ? await db.select().from(harvestFulfilments).where(or(...ownership))
    .orderBy(desc(harvestFulfilments.createdAt), desc(harvestFulfilments.id)).limit(100) : [];
  res.json(ListMyHarvestFulfilmentsResponse.parse({
    items: await Promise.all(rows.map(row => fulfilmentDTO(row, true))), total: rows.length, page: 1, pageSize: 100,
  }));
});

router.post("/v1/me/harvest-fulfilments/:id/receipt", async (req, res): Promise<void> => {
  const a = actor(req), { id } = ConfirmHarvestFulfilmentReceiptParams.parse(req.params);
  const saved = await db.transaction(async tx => {
    await tx.execute(locked);
    const [row] = await tx.select().from(harvestFulfilments).where(eq(harvestFulfilments.id, id)).for("update");
    if (!row) throw new PlatformError(404, "Harvest fulfilment record not found.");
    const owns = row.harvestAllocationId
      ? (await tx.select({ id: harvestAllocations.id }).from(harvestAllocations)
        .innerJoin(adoptionOrders, eq(adoptionOrders.id, harvestAllocations.orderId))
        .where(and(eq(harvestAllocations.id, row.harvestAllocationId), eq(adoptionOrders.customerId, a.id))))[0]
      : row.giftHarvestAllocationId
        ? (await tx.select({ id: giftHarvestAllocations.id }).from(giftHarvestAllocations)
          .innerJoin(giftCertificates, eq(giftCertificates.id, giftHarvestAllocations.giftCertificateId))
          .where(and(eq(giftHarvestAllocations.id, row.giftHarvestAllocationId), eq(giftCertificates.claimedBy, a.id))))[0]
        : undefined;
    if (!owns) throw new PlatformError(404, "Harvest fulfilment record not found.");
    if (row.status === "received") return row;
    if (!["delivered", "collected"].includes(row.status)) throw new PlatformError(409, "You can confirm receipt after the package is delivered or collected.");
    const now = new Date();
    const [updated] = await tx.update(harvestFulfilments).set({
      status: "received", receivedAt: now, updatedBy: a.id, updatedAt: now,
    }).where(eq(harvestFulfilments.id, row.id)).returning();
    await appendEvent(tx, {
      id: row.id, fromStatus: row.status, toStatus: "received", action: "customer-receipt",
      reason: "Customer confirmed receipt of the allocated harvest.", actorId: a.id,
    });
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "harvest-fulfilment-customer-receipt", module: "harvest-fulfilments",
      recordId: row.id, reason: "Customer confirmed receipt of the allocated harvest.",
      before: { status: row.status }, after: { status: "received" },
    });
    return updated!;
  });
  res.json(ConfirmHarvestFulfilmentReceiptResponse.parse({ item: await fulfilmentDTO(saved, true) }));
});

export default router;
