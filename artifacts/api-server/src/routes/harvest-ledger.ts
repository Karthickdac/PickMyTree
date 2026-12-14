import { createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import rateLimit from "express-rate-limit";
import sharp from "sharp";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import {
  db, auditEvents, harvestLotEvidence, harvestLots, harvestLotRevisions, harvestLotReviews, platformUsers, workflowRecords,
  adoptionApprovals, adoptionOrders, giftAllocations, giftOrders, giftCertificates, giftHarvestAllocations,
  harvestAllocations, harvestAllocationRuns,
  type HarvestMeasurementData,
} from "@workspace/db";
import {
  CorrectHarvestLotBody, CorrectHarvestLotParams, CorrectHarvestLotResponse, CreateHarvestLotBody, CreateHarvestLotResponse,
  GetHarvestLotParams, GetHarvestLotResponse, GetHarvestSummaryQueryParams, GetHarvestSummaryResponse,
  AllocateHarvestLotBody, AllocateHarvestLotParams, AllocateHarvestLotResponse, ListHarvestAllocationsQueryParams, ListHarvestAllocationsResponse,
  CreateManagedSchemeBody,
  ListHarvestLookupsResponse, ListHarvestLotsQueryParams, ListHarvestLotsResponse,
  ReviewHarvestLotBody, ReviewHarvestLotParams, ReviewHarvestLotResponse, SubmitHarvestLotBody,
  SubmitHarvestLotParams, SubmitHarvestLotResponse, UpdateHarvestLotBody, UpdateHarvestLotParams,
  UpdateHarvestLotResponse, RequestHarvestLotEvidenceUploadParams, RequestHarvestLotEvidenceUploadBody,
  RequestHarvestLotEvidenceUploadResponse, CompleteHarvestLotEvidenceUploadParams, CompleteHarvestLotEvidenceUploadResponse,
  DownloadHarvestLotEvidenceParams,
} from "@workspace/api-zod";
import { actor, can, identify, isAdmin, PlatformError, requireMfa } from "../lib/platform/access";
import { notify } from "../lib/platform/notifications";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";
import { giftHarvestAllocationDTO } from "../lib/platform/gifts/harvest";
import { clearTemporaryHarvestEvidenceSource, expirePendingHarvestEvidenceUpload } from "../lib/platform/harvest-evidence-cleanup";

const router: IRouter = Router();
const storage = new ObjectStorageService();
const CAPTURE_ROLES = ["administrator", "super-administrator", "farm-manager", "harvest-operator"];
const REVIEW_ROLES = ["administrator", "super-administrator", "farm-manager", "agronomist"];
const HARVEST_ROLES = [...new Set([...CAPTURE_ROLES, ...REVIEW_ROLES])];
const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value);
const photoUploadLimit = rateLimit({ windowMs: 60 * 60_000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false });
const photoCompleteLimit = rateLimit({ windowMs: 60 * 60_000, limit: 120, standardHeaders: "draft-8", legacyHeaders: false });

router.use("/v1/harvest", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.use("/v1/harvest/lots/:lotId/revisions/:revision/evidence/uploads", photoUploadLimit);
router.use("/v1/harvest/lots/:lotId/revisions/:revision/evidence/:evidenceId/complete", photoCompleteLimit);

function requireHarvestRole(a: ReturnType<typeof actor>) {
  if (!a.grants.some(grant => HARVEST_ROLES.includes(grant.role))) {
    throw new PlatformError(403, "Harvest operations access is required.");
  }
}

function farmScope(a: ReturnType<typeof actor>) {
  if (isAdmin(a)) return sql`true`;
  const conditions = a.grants.filter(grant => HARVEST_ROLES.includes(grant.role)).map(grant =>
    grant.scope === "*" ? sql`true` : eq(harvestLots.farmId, grant.scope));
  return or(...conditions) ?? sql`false`;
}

function canCapture(a: ReturnType<typeof actor>, farmId: string) {
  return can(a, CAPTURE_ROLES, farmId);
}

function canReview(a: ReturnType<typeof actor>, farmId: string) {
  return can(a, REVIEW_ROLES, farmId);
}

function dateOnly(value: Date | string) {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value;
}

function todayInIndia() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

function checkedMeasurement(raw: unknown): HarvestMeasurementData {
  const parsed = CreateHarvestLotBody.shape.measurement.parse(raw) as HarvestMeasurementData;
  const calibrationReference = parsed.calibrationReference?.trim() || null;
  if (parsed.grossGrams !== parsed.rejectedGrams + parsed.retainedGrams) {
    throw new PlatformError(400, "Gross weight must equal retained weight plus rejected weight.");
  }
  if (parsed.measurementMethod === "calibrated-scale" && !calibrationReference) {
    throw new PlatformError(400, "A calibrated scale needs its current calibration reference.");
  }
  const grades = parsed.gradeBreakdown.map(row => ({ grade: row.grade.trim(), grams: row.grams }));
  const losses = parsed.lossBreakdown.map(row => ({
    category: row.category.trim(), grams: row.grams, reason: row.reason.trim(),
  }));
  if (grades.some(row => !row.grade) || new Set(grades.map(row => row.grade.toLocaleLowerCase())).size !== grades.length) {
    throw new PlatformError(400, "Grade names must be present and unique.");
  }
  if (losses.some(row => !row.category || !row.reason)) {
    throw new PlatformError(400, "Each recorded loss needs a category and reason.");
  }
  if (grades.reduce((sum, row) => sum + row.grams, 0) !== parsed.retainedGrams) {
    throw new PlatformError(400, "Grade weights must add up exactly to retained weight.");
  }
  if (losses.reduce((sum, row) => sum + row.grams, 0) !== parsed.rejectedGrams) {
    throw new PlatformError(400, "Loss records must add up exactly to rejected weight.");
  }
  if ((parsed.retainedGrams > 0) !== (grades.length > 0) || (parsed.rejectedGrams > 0) !== (losses.length > 0)) {
    throw new PlatformError(400, "Add grade and loss detail whenever the corresponding quantity is non-zero.");
  }
  return {
    grossGrams: parsed.grossGrams,
    rejectedGrams: parsed.rejectedGrams,
    retainedGrams: parsed.retainedGrams,
    measurementMethod: parsed.measurementMethod,
    methodReference: parsed.methodReference.trim(),
    calibrationReference,
    harvestTime: parsed.harvestTime ?? null,
    evidenceReference: parsed.evidenceReference.trim(),
    gradeBreakdown: grades,
    lossBreakdown: losses,
  };
}

function normalizeLotCode(value: string) {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._/-]{1,47}$/.test(code)) {
    throw new PlatformError(400, "Lot reference may contain letters, numbers, dot, dash, slash or underscore.");
  }
  return code;
}

function normalizeSeason(value: string) {
  const season = value.trim();
  if (!/^\d{4}(?:[-/][A-Za-z0-9]+){0,2}$/.test(season)) {
    throw new PlatformError(400, "Use a season label beginning with the four-digit harvest year.");
  }
  return season;
}

function postgresErrorCode(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth++) {
    if ("code" in current && typeof current.code === "string") return current.code;
    current = "cause" in current ? current.cause : undefined;
  }
  return undefined;
}

async function validateTree(farmId: string, treeId: string, a: ReturnType<typeof actor>) {
  if (!uuid(farmId) || !uuid(treeId)) throw new PlatformError(400, "Choose a valid farm and tree.");
  if (!canCapture(a, farmId) && !canReview(a, farmId)) throw new PlatformError(403, "This farm is outside your harvest scope.");
  const [[farm], [tree]] = await Promise.all([
    db.select().from(workflowRecords).where(and(eq(workflowRecords.id, farmId), eq(workflowRecords.module, "farms"))),
    db.select().from(workflowRecords).where(and(eq(workflowRecords.id, treeId), eq(workflowRecords.module, "trees"))),
  ]);
  if (!farm || farm.status === "archived" || !tree || tree.farmId !== farm.id || ["archived", "retired"].includes(tree.status)) {
    throw new PlatformError(400, "Choose an active farm and a non-retired tree assigned to it.");
  }
}

async function getScopedLot(id: string, a: ReturnType<typeof actor>) {
  const [lot] = await db.select().from(harvestLots).where(and(eq(harvestLots.id, id), farmScope(a)));
  if (!lot) throw new PlatformError(404, "Harvest lot not found in your assigned farm scope.");
  return lot;
}

function harvestEvidenceDTO(
  row: typeof harvestLotEvidence.$inferSelect,
  revision: number,
  nameById: Map<string, string>,
  currentUserId?: string,
) {
  return {
    id: row.id, revision, name: row.name, status: row.status,
    byteSize: row.byteSize, sha256: row.sha256, reviewReason: row.reviewReason,
    uploadedByName: nameById.get(row.uploaderId) ?? "Staff",
    reviewedByName: row.reviewedBy ? nameById.get(row.reviewedBy) ?? null : null,
    ownedByMe: row.uploaderId === currentUserId,
    createdAt: row.createdAt, submittedAt: row.submittedAt, reviewedAt: row.reviewedAt,
  };
}

function privateHarvestEvidenceDestination(lotId: string, revision: number, evidenceId: string) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private harvest-photo storage is not connected.");
  const suffix = `harvest-lot-evidence/${lotId}/${revision}/${evidenceId}.webp`;
  const objectPath = `/objects/${suffix}`;
  const file = objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/"));
  return { objectPath, file };
}

async function getDetail(lotId: string, currentUserId?: string) {
  const [lot] = await db.select().from(harvestLots).where(eq(harvestLots.id, lotId));
  if (!lot) throw new PlatformError(404, "Harvest lot not found.");
  const [[farm], [tree], [createdBy], revisions, reviews, [allocationRun]] = await Promise.all([
    db.select().from(workflowRecords).where(eq(workflowRecords.id, lot.farmId)),
    db.select().from(workflowRecords).where(eq(workflowRecords.id, lot.treeId)),
    db.select({ displayName: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, lot.createdBy)),
    db.select().from(harvestLotRevisions).where(eq(harvestLotRevisions.lotId, lot.id)).orderBy(asc(harvestLotRevisions.revision)),
    db.select().from(harvestLotReviews).where(eq(harvestLotReviews.lotId, lot.id)).orderBy(asc(harvestLotReviews.sequence)),
    db.select().from(harvestAllocationRuns).where(and(
      eq(harvestAllocationRuns.lotId, lot.id), eq(harvestAllocationRuns.lotRevision, lot.currentRevision),
    )).limit(1),
  ]);
  const revisionIds = revisions.map(revision => revision.id);
  const evidence = revisionIds.length ? await db.select().from(harvestLotEvidence)
    .where(inArray(harvestLotEvidence.revisionId, revisionIds)).orderBy(asc(harvestLotEvidence.createdAt)) : [];
  const users = [...new Set([
    ...revisions.map(revision => revision.authorId),
    ...reviews.map(review => review.reviewerId),
    ...evidence.map(item => item.uploaderId),
    ...evidence.flatMap(item => item.reviewedBy ? [item.reviewedBy] : []),
  ])];
  const names = users.length
    ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName }).from(platformUsers).where(inArray(platformUsers.id, users))
    : [];
  const nameById = new Map(names.map(user => [user.id, user.displayName]));
  const [allocationRunner] = allocationRun
    ? await db.select({ displayName: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, allocationRun.createdBy))
    : [];
  const current = revisions.find(revision => revision.revision === lot.currentRevision);
  if (!farm || !tree || !createdBy || !current) throw new PlatformError(500, "Harvest lot history is incomplete.");
  return {
    ...lot,
    farmName: farm.title,
    treeName: tree.title,
    treeCode: String(tree.data.treeCode ?? ""),
    harvestDate: lot.harvestDate,
    measurement: current.measurement,
    createdByName: createdBy.displayName,
    revisions: revisions.map(revision => ({
      revision: revision.revision, measurement: revision.measurement, reason: revision.reason,
      authorName: nameById.get(revision.authorId) ?? "Staff", createdAt: revision.createdAt,
      evidence: evidence.filter(item => item.revisionId === revision.id)
        .map(item => harvestEvidenceDTO(item, revision.revision, nameById, currentUserId)),
    })),
    reviews: reviews.map(review => ({
      revision: review.revision, sequence: review.sequence, decision: review.decision,
      reason: review.reason, reviewerName: nameById.get(review.reviewerId) ?? "Staff", createdAt: review.createdAt,
    })),
    allocationRun: allocationRun && allocationRunner ? { ...allocationRun, createdByName: allocationRunner.displayName } : null,
  };
}

async function getLotSummaries(lots: (typeof harvestLots.$inferSelect)[]) {
  if (!lots.length) return [];
  const recordIds = [...new Set(lots.flatMap(lot => [lot.farmId, lot.treeId]))];
  const creatorIds = [...new Set(lots.map(lot => lot.createdBy))];
  const [records, users, revisions] = await Promise.all([
    db.select().from(workflowRecords).where(inArray(workflowRecords.id, recordIds)),
    db.select({ id: platformUsers.id, displayName: platformUsers.displayName }).from(platformUsers).where(inArray(platformUsers.id, creatorIds)),
    db.select().from(harvestLotRevisions).where(inArray(harvestLotRevisions.lotId, lots.map(lot => lot.id))),
  ]);
  const recordById = new Map(records.map(record => [record.id, record]));
  const userById = new Map(users.map(user => [user.id, user.displayName]));
  const revisionByLot = new Map(revisions.map(revision => [`${revision.lotId}:${revision.revision}`, revision]));
  return lots.map(lot => {
    const farm = recordById.get(lot.farmId), tree = recordById.get(lot.treeId);
    const revision = revisionByLot.get(`${lot.id}:${lot.currentRevision}`);
    const createdByName = userById.get(lot.createdBy);
    if (!farm || !tree || !revision || !createdByName) throw new PlatformError(500, "Harvest lot history is incomplete.");
    return {
      ...lot, farmName: farm.title, treeName: tree.title,
      treeCode: String(tree.data.treeCode ?? ""), measurement: revision.measurement,
      createdByName,
    };
  });
}

function allocationDTO(row: typeof harvestAllocations.$inferSelect) {
  const scheme = row.schemeSnapshot;
  const harvest = row.harvestSnapshot;
  const previousAllocatedGrams = Number(harvest.previousAllocatedGrams ?? 0);
  return {
    id: row.id, lotId: row.lotId, lotRevision: row.lotRevision, lotCode: String(harvest.lotCode ?? ""),
    harvestDate: String(harvest.harvestDate ?? ""), harvestTime: harvest.harvestTime ? String(harvest.harvestTime) : null, season: row.season,
    treeId: row.treeId, treeName: String(harvest.treeName ?? ""), treeCode: String(harvest.treeCode ?? ""),
    farmId: row.farmId, farmName: String(harvest.farmName ?? ""),
    customerName: String(scheme.customerName ?? "Customer"), orderId: row.orderId, approvalId: row.approvalId,
    schemeName: String(scheme.name ?? "Adoption plan"), schemeVersion: Number(scheme.version ?? 0),
    fulfilment: row.fulfilment, allocatedGrams: row.allocatedGrams, entitlementGrams: row.entitlementGrams,
    previousAllocatedGrams,
    remainingEntitlementGrams: row.entitlementGrams === null ? null
      : Math.max(0, row.entitlementGrams - previousAllocatedGrams - row.allocatedGrams),
    status: row.status, createdAt: row.createdAt,
  };
}

function roundPlannedGrams(value: number, rule: "down" | "nearest" | "up") {
  if (rule === "nearest") return Math.round(value);
  if (rule === "up") return Math.ceil(value);
  return Math.floor(value);
}

async function audit(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], a: ReturnType<typeof actor>, lotId: string, action: string, reason: string, before: Record<string, unknown> | null, after: Record<string, unknown>) {
  await tx.insert(auditEvents).values({ actorId: a.id, action, module: "harvest-lots", recordId: lotId, reason, before, after });
}

router.get("/v1/harvest/lookups", async (req, res): Promise<void> => {
  const a = actor(req);
  requireHarvestRole(a);
  const farms = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.module, "farms"),
    isAdmin(a) ? sql`true` : or(...a.grants.filter(grant => HARVEST_ROLES.includes(grant.role)).map(grant =>
      grant.scope === "*" ? sql`true` : eq(workflowRecords.id, grant.scope))),
  )).orderBy(asc(workflowRecords.title));
  const farmIds = farms.filter(farm => farm.status !== "archived").map(farm => farm.id);
  const trees = farmIds.length ? await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.module, "trees"), inArray(workflowRecords.farmId, farmIds),
  )).orderBy(asc(workflowRecords.title)) : [];
  res.json(ListHarvestLookupsResponse.parse({
    farms: farms.filter(farm => farm.status !== "archived").map(farm => ({
      id: farm.id, name: farm.title,
      trees: trees.filter(tree => tree.farmId === farm.id && !["archived", "retired"].includes(tree.status))
        .map(tree => ({ id: tree.id, name: tree.title, treeCode: String(tree.data.treeCode ?? "") })),
    })),
    canCreate: a.recentMfa && a.grants.some(grant => CAPTURE_ROLES.includes(grant.role)),
    canReview: a.recentMfa && a.grants.some(grant => REVIEW_ROLES.includes(grant.role)),
  }));
});

router.get("/v1/harvest/lots", async (req, res): Promise<void> => {
  const a = actor(req), query = ListHarvestLotsQueryParams.parse(req.query);
  requireHarvestRole(a);
  if (query.farmId && !can(a, HARVEST_ROLES, query.farmId)) throw new PlatformError(403, "This farm is outside your harvest scope.");
  const page = query.page ?? 1, pageSize = 25;
  const where = and(
    farmScope(a),
    query.farmId ? eq(harvestLots.farmId, query.farmId) : undefined,
    query.treeId ? eq(harvestLots.treeId, query.treeId) : undefined,
    query.season ? eq(harvestLots.season, normalizeSeason(query.season)) : undefined,
    query.state ? eq(harvestLots.state, query.state) : undefined,
  );
  const [lots, total] = await Promise.all([
    db.select().from(harvestLots).where(where).orderBy(desc(harvestLots.harvestDate), desc(harvestLots.createdAt))
      .limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(harvestLots).where(where),
  ]);
  const items = await getLotSummaries(lots);
  res.json(ListHarvestLotsResponse.parse({ items, total: total[0]?.n ?? 0, page, pageSize }));
});

router.post("/v1/harvest/lots", async (req, res): Promise<void> => {
  const a = actor(req), input = CreateHarvestLotBody.parse(req.body);
  if (!canCapture(a, input.farmId)) throw new PlatformError(403, "You cannot record harvest for this farm.");
  requireMfa(a);
  await validateTree(input.farmId, input.treeId, a);
  const lotCode = normalizeLotCode(input.lotCode), season = normalizeSeason(input.season);
  const harvestDate = dateOnly(input.harvestDate);
  if (harvestDate > todayInIndia()) throw new PlatformError(400, "Harvest date cannot be in the future.");
  const measurement = checkedMeasurement(input.measurement);
  try {
    const lot = await db.transaction(async tx => {
      const [row] = await tx.insert(harvestLots).values({
        farmId: input.farmId, treeId: input.treeId, lotCode, season, harvestDate, state: "draft", createdBy: a.id,
      }).returning();
      await tx.insert(harvestLotRevisions).values({
        lotId: row!.id, revision: 1, measurement, reason: "Initial measured lot record", authorId: a.id,
      });
      await audit(tx, a, row!.id, "lot-created", "Recorded a measured harvest lot", null, { revision: 1, lotCode, season });
      return row!;
    });
    res.status(201).json(CreateHarvestLotResponse.parse({ item: await getDetail(lot.id, a.id) }));
  } catch (error) {
    if (postgresErrorCode(error) === "23505") {
      throw new PlatformError(409, "That lot reference already exists for this farm.");
    }
    throw error;
  }
});

router.get("/v1/harvest/lots/:lotId", async (req, res): Promise<void> => {
  const a = actor(req), { lotId } = GetHarvestLotParams.parse(req.params);
  await getScopedLot(lotId, a);
  res.json(GetHarvestLotResponse.parse({ item: await getDetail(lotId, a.id) }));
});

router.post("/v1/harvest/lots/:lotId/revisions/:revision/evidence/uploads", async (req, res): Promise<void> => {
  const params = RequestHarvestLotEvidenceUploadParams.parse(req.params);
  const input = RequestHarvestLotEvidenceUploadBody.parse(req.body);
  const a = actor(req);
  const lot = await getScopedLot(params.lotId, a);
  if (!canCapture(a, lot.farmId)) throw new PlatformError(403, "You cannot upload harvest evidence for this farm.");
  requireMfa(a);
  const [revision] = await db.select().from(harvestLotRevisions).where(and(
    eq(harvestLotRevisions.lotId, lot.id), eq(harvestLotRevisions.revision, params.revision),
  ));
  if (!revision) throw new PlatformError(404, "Harvest revision not found.");
  if (lot.state !== "draft" || lot.currentRevision !== params.revision) {
    throw new PlatformError(409, "Attach evidence only to the current draft revision.");
  }
  let uploadUrl: string;
  try { uploadUrl = await storage.getObjectEntityUploadURL(); }
  catch { throw new PlatformError(503, "Private harvest-photo storage is temporarily unavailable."); }
  const sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  if (!/^\/objects\/uploads\/[a-f0-9-]+$/i.test(sourcePath)) {
    throw new PlatformError(503, "Private harvest-photo storage returned an invalid upload location.");
  }
  const name = input.name.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 180) || "Harvest proof photo";
  const row = await db.transaction(async tx => {
    const [locked] = await tx.select().from(harvestLots).where(eq(harvestLots.id, lot.id)).for("update");
    if (!locked || locked.state !== "draft" || locked.currentRevision !== params.revision) {
      throw new PlatformError(409, "Attach evidence only to the current draft revision.");
    }
    const [active] = await tx.select({ total: count() }).from(harvestLotEvidence).where(and(
      eq(harvestLotEvidence.revisionId, revision.id),
      inArray(harvestLotEvidence.status, ["pending", "ready"]),
    ));
    if (Number(active?.total ?? 0) >= 8) throw new PlatformError(409, "A harvest revision allows up to 8 proof photos.");
    const [created] = await tx.insert(harvestLotEvidence).values({
      lotId: lot.id, revisionId: revision.id, uploaderId: a.id, name, sourcePath,
      originalContentType: input.contentType, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private harvest-photo upload.");
    await audit(tx, a, lot.id, "harvest-evidence-upload-requested", "Requested a private harvest proof upload.", null, {
      evidenceId: created.id, revision: revision.revision, size: input.size, contentType: input.contentType,
    });
    return created;
  });
  res.status(201).json(RequestHarvestLotEvidenceUploadResponse.parse({ id: row.id, uploadUrl }));
});

router.post("/v1/harvest/lots/:lotId/revisions/:revision/evidence/:evidenceId/complete", async (req, res): Promise<void> => {
  const params = CompleteHarvestLotEvidenceUploadParams.parse(req.params);
  const a = actor(req);
  const lot = await getScopedLot(params.lotId, a);
  if (!canCapture(a, lot.farmId)) throw new PlatformError(403, "You cannot complete harvest evidence uploads for this farm.");
  requireMfa(a);
  const [revision] = await db.select().from(harvestLotRevisions).where(and(
    eq(harvestLotRevisions.lotId, lot.id), eq(harvestLotRevisions.revision, params.revision),
  ));
  if (!revision) throw new PlatformError(404, "Harvest revision not found.");
  if (lot.state !== "draft" || lot.currentRevision !== params.revision) {
    throw new PlatformError(409, "This harvest revision no longer accepts uploads.");
  }
  const [row] = await db.select().from(harvestLotEvidence).where(and(
    eq(harvestLotEvidence.id, params.evidenceId), eq(harvestLotEvidence.lotId, lot.id),
    eq(harvestLotEvidence.revisionId, revision.id),
  ));
  if (!row || row.uploaderId !== a.id) throw new PlatformError(404, "Harvest photo upload not found.");
  const [uploader] = await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(eq(platformUsers.id, row.uploaderId));
  const nameById = new Map(uploader ? [[uploader.id, uploader.displayName]] : []);
  if (row.status === "ready") {
    res.json(CompleteHarvestLotEvidenceUploadResponse.parse(harvestEvidenceDTO(row, revision.revision, nameById, a.id)));
    return;
  }
  if (row.status !== "pending") throw new PlatformError(409, "This harvest photo upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await expirePendingHarvestEvidenceUpload(row);
    throw new PlatformError(409, "This upload expired. Choose the photo again.");
  }
  let source;
  try { source = await storage.getObjectEntityFile(row.sourcePath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(409, "The photo has not finished uploading.");
    throw new PlatformError(503, "Private harvest-photo storage is temporarily unavailable.");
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
    const reason = "This file could not be validated as a supported harvest photo. Choose the photo again.";
    await db.transaction(async tx => {
      const [rejected] = await tx.update(harvestLotEvidence).set({
        status: "rejected", reviewReason: reason,
      }).where(and(eq(harvestLotEvidence.id, row.id), eq(harvestLotEvidence.status, "pending"))).returning();
      if (rejected) {
        await audit(tx, a, lot.id, "harvest-evidence-upload-rejected", reason, { status: "pending" }, {
          evidenceId: row.id, revision: revision.revision, status: "rejected",
        });
      }
    });
    await clearTemporaryHarvestEvidenceSource(row.id, row.sourcePath);
    throw new PlatformError(400, "Use a valid JPEG, PNG or WebP photo up to 10 MB and 36 megapixels.");
  }
  const destination = privateHarvestEvidenceDestination(lot.id, revision.revision, row.id);
  const sha256 = createHash("sha256").update(clean).digest("hex");
  const [reserved] = await db.update(harvestLotEvidence).set({ objectPath: destination.objectPath })
    .where(and(eq(harvestLotEvidence.id, row.id), eq(harvestLotEvidence.status, "pending"))).returning();
  if (!reserved) throw new PlatformError(409, "This harvest photo upload changed while being processed.");
  try {
    await destination.file.save(clean, {
      resumable: false,
      metadata: { contentType: "image/webp", cacheControl: "private,no-store", metadata: { sha256 } },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    const [existing] = await destination.file.getMetadata().then(result => result).catch(() => [null]);
    if (existing?.contentType !== "image/webp" || existing.metadata?.sha256 !== sha256) {
      throw new PlatformError(503, "We could not store the sanitized harvest photo. Retry the upload.");
    }
  }
  const [ready] = await db.update(harvestLotEvidence).set({
    status: "ready", objectPath: destination.objectPath, byteSize: clean.length, sha256,
  }).where(and(eq(harvestLotEvidence.id, row.id), eq(harvestLotEvidence.status, "pending"))).returning();
  if (!ready) {
    const [current] = await db.select().from(harvestLotEvidence).where(eq(harvestLotEvidence.id, row.id));
    if (current?.status === "ready") {
      res.json(CompleteHarvestLotEvidenceUploadResponse.parse(harvestEvidenceDTO(current, revision.revision, nameById, a.id)));
      return;
    }
    throw new PlatformError(409, "This photo upload changed while being processed.");
  }
  await clearTemporaryHarvestEvidenceSource(row.id, row.sourcePath);
  await db.insert(auditEvents).values({
    actorId: a.id, module: "harvest-lots", recordId: lot.id,
    action: "harvest-evidence-upload-completed", reason: "Saved sanitized private harvest proof.",
    after: { evidenceId: row.id, revision: revision.revision, byteSize: clean.length, sha256 },
  });
  res.json(CompleteHarvestLotEvidenceUploadResponse.parse(harvestEvidenceDTO(ready, revision.revision, nameById, a.id)));
});

router.get("/v1/harvest/lots/:lotId/evidence/:evidenceId/file", async (req, res): Promise<void> => {
  const params = DownloadHarvestLotEvidenceParams.parse(req.params);
  const a = actor(req);
  await getScopedLot(params.lotId, a);
  const [row] = await db.select().from(harvestLotEvidence).where(and(
    eq(harvestLotEvidence.id, params.evidenceId), eq(harvestLotEvidence.lotId, params.lotId),
  ));
  if (!row || !row.objectPath || row.status === "pending") throw new PlatformError(404, "Private harvest photo not found.");
  let file;
  try { file = await storage.getObjectEntityFile(row.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Private harvest photo not found.");
    throw new PlatformError(503, "Private harvest-photo storage is temporarily unavailable.");
  }
  let bytes: Buffer;
  try { [bytes] = await file.download(); }
  catch { throw new PlatformError(503, "Private harvest-photo storage is temporarily unavailable."); }
  if (!row.sha256 || bytes.length !== row.byteSize || createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
    throw new PlatformError(409, "The stored harvest photo failed its integrity check.");
  }
  res.set({
    "Content-Type": "image/webp", "Content-Disposition": 'inline; filename="harvest-evidence.webp"',
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  res.status(200).send(bytes);
});

router.patch("/v1/harvest/lots/:lotId", async (req, res): Promise<void> => {
  const a = actor(req), { lotId } = UpdateHarvestLotParams.parse(req.params), input = UpdateHarvestLotBody.parse(req.body);
  const before = await getScopedLot(lotId, a);
  if (!canCapture(a, before.farmId)) throw new PlatformError(403, "You cannot update harvest for this farm.");
  requireMfa(a);
  const measurement = checkedMeasurement(input.measurement);
  await db.transaction(async tx => {
    const [locked] = await tx.select().from(harvestLots).where(eq(harvestLots.id, lotId)).for("update");
    if (!locked || locked.currentRevision !== input.revision || locked.state !== "draft") {
      throw new PlatformError(409, "Only the current draft can be revised. Reload its latest version.");
    }
    const revision = locked.currentRevision + 1;
    await tx.insert(harvestLotRevisions).values({ lotId, revision, measurement, reason: input.reason.trim(), authorId: a.id });
    const [after] = await tx.update(harvestLots).set({ currentRevision: revision, updatedAt: new Date() })
      .where(and(eq(harvestLots.id, lotId), eq(harvestLots.currentRevision, input.revision))).returning();
    if (!after) throw new PlatformError(409, "The lot changed in another session.");
    await audit(tx, a, lotId, "lot-revised", input.reason.trim(), { revision: input.revision }, { revision });
  });
  res.json(UpdateHarvestLotResponse.parse({ item: await getDetail(lotId, a.id) }));
});

router.post("/v1/harvest/lots/:lotId/submit", async (req, res): Promise<void> => {
  const a = actor(req), { lotId } = SubmitHarvestLotParams.parse(req.params), input = SubmitHarvestLotBody.parse(req.body);
  const before = await getScopedLot(lotId, a);
  if (!canCapture(a, before.farmId)) throw new PlatformError(403, "You cannot submit harvest for this farm.");
  requireMfa(a);
  await db.transaction(async tx => {
    const [locked] = await tx.select().from(harvestLots).where(eq(harvestLots.id, lotId)).for("update");
    if (!locked || locked.state !== "draft" || locked.currentRevision !== input.revision) {
      throw new PlatformError(409, "Only the current draft revision can be submitted.");
    }
    const [revision] = await tx.select().from(harvestLotRevisions).where(and(
      eq(harvestLotRevisions.lotId, lotId), eq(harvestLotRevisions.revision, input.revision),
    ));
    if (!revision) throw new PlatformError(409, "The current harvest revision is missing.");
    const evidence = await tx.select().from(harvestLotEvidence).where(and(
      eq(harvestLotEvidence.lotId, lotId), eq(harvestLotEvidence.revisionId, revision.id),
      inArray(harvestLotEvidence.status, ["pending", "ready"]),
    )).for("update");
    if (evidence.some(item => item.status === "pending") || !evidence.some(item =>
      item.status === "ready" && item.objectPath && item.sha256,
    )) {
      throw new PlatformError(409, "Attach at least one validated private proof photo to this exact revision before submitting.");
    }
    await tx.update(harvestLotEvidence).set({ status: "submitted", submittedAt: new Date() })
      .where(and(eq(harvestLotEvidence.revisionId, revision.id), eq(harvestLotEvidence.status, "ready")));
    const [after] = await tx.update(harvestLots).set({
      state: "submitted", submittedRevision: locked.currentRevision, submittedBy: a.id, updatedAt: new Date(),
    }).where(and(eq(harvestLots.id, lotId), eq(harvestLots.currentRevision, input.revision))).returning();
    if (!after) throw new PlatformError(409, "The lot changed in another session.");
    await audit(tx, a, lotId, "lot-submitted", input.reason.trim(), { state: locked.state, revision: locked.currentRevision }, { state: "submitted" });
  });
  res.json(SubmitHarvestLotResponse.parse({ item: await getDetail(lotId, a.id) }));
});

router.post("/v1/harvest/lots/:lotId/review", async (req, res): Promise<void> => {
  const a = actor(req), { lotId } = ReviewHarvestLotParams.parse(req.params), input = ReviewHarvestLotBody.parse(req.body);
  const before = await getScopedLot(lotId, a);
  if (!canReview(a, before.farmId)) throw new PlatformError(403, "You cannot review harvest for this farm.");
  requireMfa(a);
  await db.transaction(async tx => {
    const [locked] = await tx.select().from(harvestLots).where(eq(harvestLots.id, lotId)).for("update");
    if (!locked || locked.state !== "submitted" || locked.currentRevision !== input.revision ||
      locked.submittedRevision !== input.revision) throw new PlatformError(409, "Review the exact submitted revision, not a changed or superseded draft.");
    const [revision] = await tx.select().from(harvestLotRevisions).where(and(
      eq(harvestLotRevisions.lotId, lotId), eq(harvestLotRevisions.revision, input.revision),
    ));
    if (!revision || revision.authorId === a.id || locked.submittedBy === a.id) {
      throw new PlatformError(403, "An independent reviewer must differ from both the recorder and the person who submitted this revision.");
    }
    const evidence = await tx.select().from(harvestLotEvidence).where(and(
      eq(harvestLotEvidence.lotId, lotId), eq(harvestLotEvidence.revisionId, revision.id),
      eq(harvestLotEvidence.status, "submitted"),
    )).for("update");
    if (!evidence.length || evidence.some(item => !item.objectPath || !item.sha256)) {
      throw new PlatformError(409, "This revision has no complete proof photos for independent review.");
    }
    const sequence = locked.reviewSequence + 1;
    await tx.insert(harvestLotReviews).values({
      lotId, revision: input.revision, sequence, decision: input.decision, reviewerId: a.id, reason: input.reason.trim(),
    });
    await tx.update(harvestLotEvidence).set({
      status: input.decision,
      reviewedBy: a.id, reviewedAt: new Date(), reviewReason: input.reason.trim(),
    }).where(and(eq(harvestLotEvidence.revisionId, revision.id), eq(harvestLotEvidence.status, "submitted")));
    const [after] = await tx.update(harvestLots).set({
      state: input.decision, reviewSequence: sequence, updatedAt: new Date(),
    }).where(and(eq(harvestLots.id, lotId), eq(harvestLots.reviewSequence, locked.reviewSequence))).returning();
    if (!after) throw new PlatformError(409, "The lot review changed in another session.");
    await audit(tx, a, lotId, input.decision === "verified" ? "lot-verified" : "lot-rejected", input.reason.trim(),
      { state: locked.state, revision: input.revision, reviewSequence: locked.reviewSequence },
      { state: input.decision, revision: input.revision, reviewSequence: sequence });
  });
  res.json(ReviewHarvestLotResponse.parse({ item: await getDetail(lotId, a.id) }));
});

router.post("/v1/harvest/lots/:lotId/corrections", async (req, res): Promise<void> => {
  const a = actor(req), { lotId } = CorrectHarvestLotParams.parse(req.params), input = CorrectHarvestLotBody.parse(req.body);
  const before = await getScopedLot(lotId, a);
  if (!canCapture(a, before.farmId)) throw new PlatformError(403, "You cannot correct harvest for this farm.");
  requireMfa(a);
  const measurement = checkedMeasurement(input.measurement);
  await db.transaction(async tx => {
    const [locked] = await tx.select().from(harvestLots).where(eq(harvestLots.id, lotId)).for("update");
    if (!locked || !["verified", "rejected"].includes(locked.state) || locked.currentRevision !== input.revision) {
      throw new PlatformError(409, "Corrections require the current reviewed lot. Reload before correcting.");
    }
    const [existingRun] = await tx.select({ id: harvestAllocationRuns.id }).from(harvestAllocationRuns)
      .where(eq(harvestAllocationRuns.lotId, lotId)).limit(1);
    if (existingRun) throw new PlatformError(409, "This lot has a processed customer-allocation run. An allocation remedy must be approved before correcting its measured source.");
    const revision = locked.currentRevision + 1;
    await tx.insert(harvestLotRevisions).values({
      lotId, revision, measurement, reason: input.reason.trim(), authorId: a.id,
    });
    const [after] = await tx.update(harvestLots).set({
      state: "draft", currentRevision: revision, submittedRevision: null, submittedBy: null, updatedAt: new Date(),
    }).where(and(eq(harvestLots.id, lotId), eq(harvestLots.currentRevision, input.revision))).returning();
    if (!after) throw new PlatformError(409, "The lot changed in another session.");
    await audit(tx, a, lotId, "lot-corrected", input.reason.trim(),
      { state: locked.state, revision: input.revision }, { state: "draft", revision });
  });
  res.status(201).json(CorrectHarvestLotResponse.parse({ item: await getDetail(lotId, a.id) }));
});

router.get("/v1/harvest/summary", async (req, res): Promise<void> => {
  const a = actor(req), query = GetHarvestSummaryQueryParams.parse(req.query);
  requireHarvestRole(a);
  const [tree] = await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, query.treeId), eq(workflowRecords.module, "trees")));
  if (!tree?.farmId) throw new PlatformError(404, "Tree not found.");
  if (!can(a, HARVEST_ROLES, tree.farmId)) throw new PlatformError(403, "This tree is outside your harvest scope.");
  const lots = await db.select().from(harvestLots).where(and(
    eq(harvestLots.treeId, tree.id), eq(harvestLots.season, normalizeSeason(query.season)), eq(harvestLots.state, "verified"),
  ));
  const revisions = lots.length ? await db.select().from(harvestLotRevisions).where(and(
    inArray(harvestLotRevisions.lotId, lots.map(lot => lot.id)),
  )) : [];
  const currentByLot = new Map(lots.map(lot => [lot.id, lot.currentRevision]));
  const gradeTotals = new Map<string, number>();
  let grossGrams = 0, rejectedGrams = 0, retainedGrams = 0;
  for (const revision of revisions) {
    if (currentByLot.get(revision.lotId) !== revision.revision) continue;
    const measurement = revision.measurement;
    grossGrams += measurement.grossGrams;
    rejectedGrams += measurement.rejectedGrams;
    retainedGrams += measurement.retainedGrams;
    for (const grade of measurement.gradeBreakdown) gradeTotals.set(grade.grade, (gradeTotals.get(grade.grade) ?? 0) + grade.grams);
  }
  res.json(GetHarvestSummaryResponse.parse({
    treeId: tree.id, season: query.season, verifiedLotCount: lots.length,
    grossGrams, rejectedGrams, retainedGrams,
    gradeBreakdown: [...gradeTotals].map(([grade, grams]) => ({ grade, grams })),
  }));
});

router.get("/v1/harvest/allocations", async (req, res): Promise<void> => {
  const a = actor(req), query = ListHarvestAllocationsQueryParams.parse(req.query);
  requireHarvestRole(a);
  if (query.farmId && !can(a, HARVEST_ROLES, query.farmId)) throw new PlatformError(403, "This farm is outside your harvest scope.");
  if (query.treeId) {
    const [tree] = await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, query.treeId), eq(workflowRecords.module, "trees")));
    if (!tree?.farmId || !can(a, HARVEST_ROLES, tree.farmId)) throw new PlatformError(403, "This tree is outside your harvest scope.");
  }
  const page = query.page ?? 1, pageSize = 25;
  const where = and(
    farmScope(a),
    query.farmId ? eq(harvestLots.farmId, query.farmId) : undefined,
    query.treeId ? eq(harvestLots.treeId, query.treeId) : undefined,
    query.season ? eq(harvestLots.season, normalizeSeason(query.season)) : undefined,
  );
  const giftWhere = and(
    farmScope(a),
    query.farmId ? eq(harvestLots.farmId, query.farmId) : undefined,
    query.treeId ? eq(harvestLots.treeId, query.treeId) : undefined,
    query.season ? eq(harvestLots.season, normalizeSeason(query.season)) : undefined,
  );
  const [rows, total, giftRows, giftTotal] = await Promise.all([
    db.select({ allocation: harvestAllocations }).from(harvestAllocations)
      .innerJoin(harvestLots, eq(harvestLots.id, harvestAllocations.lotId))
      .where(where).orderBy(desc(harvestAllocations.createdAt), desc(harvestAllocations.id))
      .limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(harvestAllocations)
      .innerJoin(harvestLots, eq(harvestLots.id, harvestAllocations.lotId)).where(where),
    db.select({ allocation: giftHarvestAllocations, recipientClaimed: giftCertificates.claimedBy }).from(giftHarvestAllocations)
      .innerJoin(giftCertificates, eq(giftCertificates.id, giftHarvestAllocations.giftCertificateId))
      .innerJoin(harvestLots, eq(harvestLots.id, giftHarvestAllocations.lotId))
      .where(giftWhere).orderBy(desc(giftHarvestAllocations.createdAt), desc(giftHarvestAllocations.id))
      .limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(giftHarvestAllocations)
      .innerJoin(harvestLots, eq(harvestLots.id, giftHarvestAllocations.lotId)).where(giftWhere),
  ]);
  res.json(ListHarvestAllocationsResponse.parse({
    items: rows.map(row => allocationDTO(row.allocation)), total: total[0]?.n ?? 0,
    giftItems: giftRows.map(row => giftHarvestAllocationDTO(row.allocation, Boolean(row.recipientClaimed))), giftTotal: giftTotal[0]?.n ?? 0,
    page, pageSize,
  }));
});

router.post("/v1/harvest/lots/:lotId/allocate", async (req, res): Promise<void> => {
  const a = actor(req), { lotId } = AllocateHarvestLotParams.parse(req.params), input = AllocateHarvestLotBody.parse(req.body);
  const before = await getScopedLot(lotId, a);
  if (!canReview(a, before.farmId)) throw new PlatformError(403, "A harvest reviewer must release customer allocations for this farm.");
  requireMfa(a);
  const result = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421891)`);
    const [lot] = await tx.select().from(harvestLots).where(eq(harvestLots.id, lotId)).for("update");
    if (!lot || lot.state !== "verified" || lot.submittedRevision !== lot.currentRevision) {
      throw new PlatformError(409, "Only the current independently verified lot revision can be allocated.");
    }
    const [revision] = await tx.select().from(harvestLotRevisions).where(and(
      eq(harvestLotRevisions.lotId, lot.id), eq(harvestLotRevisions.revision, lot.currentRevision),
    ));
    if (!revision) throw new PlatformError(409, "The verified lot revision is missing.");
    const [verification] = await tx.select().from(harvestLotReviews).where(and(
      eq(harvestLotReviews.lotId, lot.id), eq(harvestLotReviews.revision, lot.currentRevision),
      eq(harvestLotReviews.decision, "verified"),
    )).orderBy(desc(harvestLotReviews.sequence)).limit(1);
    if (!verification || verification.reviewerId === a.id || revision.authorId === a.id || lot.submittedBy === a.id) {
      throw new PlatformError(403, "A different MFA-verified reviewer must allocate the lot than the recorder, submitter or measurement verifier.");
    }
    const [farm, tree] = await Promise.all([
      tx.select().from(workflowRecords).where(and(eq(workflowRecords.id, lot.farmId), eq(workflowRecords.module, "farms"))).then(rows => rows[0]),
      tx.select().from(workflowRecords).where(and(eq(workflowRecords.id, lot.treeId), eq(workflowRecords.module, "trees"))).then(rows => rows[0]),
    ]);
    if (!farm || !tree || tree.farmId !== farm.id) throw new PlatformError(409, "This lot no longer matches an active farm and tree.");
    const [existingRun] = await tx.select().from(harvestAllocationRuns).where(and(
      eq(harvestAllocationRuns.lotId, lot.id), eq(harvestAllocationRuns.lotRevision, lot.currentRevision),
    ));
    if (existingRun) {
      const existing = await tx.select().from(harvestAllocations).where(and(
        eq(harvestAllocations.lotId, lot.id), eq(harvestAllocations.lotRevision, lot.currentRevision),
      ));
      const gifts = await tx.select().from(giftHarvestAllocations).where(and(
        eq(giftHarvestAllocations.lotId, lot.id), eq(giftHarvestAllocations.lotRevision, lot.currentRevision),
      ));
      return { lot, run: existingRun, items: existing, giftItems: gifts, created: false, message: "This verified harvest revision was already processed." };
    }

    const start = new Date(`${lot.harvestDate}T00:00:00+05:30`);
    const end = new Date(start.getTime() + 86400000);
    const eventAt = revision.measurement.harvestTime
      ? new Date(`${lot.harvestDate}T${revision.measurement.harvestTime}:00+05:30`) : null;
    const eligibilityStart = eventAt ?? start, eligibilityEnd = eventAt ?? end;
    const giftRowsForTree = await tx.select({ allocation: giftAllocations, order: giftOrders }).from(giftAllocations)
      .innerJoin(giftOrders, eq(giftOrders.id, giftAllocations.orderId))
      .where(and(
        eq(giftAllocations.treeId, lot.treeId), eq(giftOrders.mode, "live"), eq(giftOrders.state, "active"),
        isNotNull(giftOrders.paidAt), lt(giftOrders.paidAt, eligibilityEnd),
        or(isNull(giftOrders.endsAt), gte(giftOrders.endsAt, eligibilityStart)),
      ));
    const eligibleGiftOrders = [...new Map(giftRowsForTree.map(row => [row.order.id, row.order])).values()];
    const eligibleGiftOrderIds = eligibleGiftOrders.map(order => order.id);
    const giftOrderRows = eligibleGiftOrderIds.length
      ? await tx.select().from(giftAllocations).where(inArray(giftAllocations.orderId, eligibleGiftOrderIds))
        .orderBy(asc(giftAllocations.orderId), asc(giftAllocations.treeId)).for("update")
      : [];
    const giftOrderById = new Map(eligibleGiftOrders.map(order => [order.id, order]));
    const giftAllocationByTree = new Map<string, typeof giftOrderRows>();
    for (const row of giftOrderRows) {
      const list = giftAllocationByTree.get(row.orderId) ?? [];
      list.push(row); giftAllocationByTree.set(row.orderId, list);
    }
    for (const order of eligibleGiftOrders) {
      const rows = giftAllocationByTree.get(order.id) ?? [];
      if (!rows.length || rows.reduce((sum, row) => sum + row.slots, 0) !== order.quantity) {
        throw new PlatformError(409, "A paid gift order's certificate-to-tree allocation is incomplete; resolve it before distributing this harvest.");
      }
      const hasSequence = rows.map(row => row.certificateSequenceStart !== null);
      if (hasSequence.some(Boolean) && !hasSequence.every(Boolean)) {
        throw new PlatformError(409, "A paid gift order has a partial certificate-to-tree mapping and requires manual review.");
      }
      if (hasSequence.every(Boolean)) {
        const ranges = rows.map(row => ({
          start: row.certificateSequenceStart!, end: row.certificateSequenceStart! + row.slots - 1,
        })).sort((left, right) => left.start - right.start);
        if (ranges[0]?.start !== 1 || ranges.at(-1)?.end !== order.quantity ||
            ranges.some((range, index) => index > 0 && range.start !== ranges[index - 1]!.end + 1)) {
          throw new PlatformError(409, "A paid gift order contains overlapping or missing certificate-to-tree ranges.");
        }
      } else {
        let nextSequence = 1;
        for (const row of rows) {
          await tx.update(giftAllocations).set({ certificateSequenceStart: nextSequence })
            .where(eq(giftAllocations.id, row.id));
          row.certificateSequenceStart = nextSequence;
          nextSequence += row.slots;
        }
      }
    }
    const certificates = eligibleGiftOrderIds.length
      ? await tx.select().from(giftCertificates).where(inArray(giftCertificates.orderId, eligibleGiftOrderIds))
        .orderBy(asc(giftCertificates.orderId), asc(giftCertificates.sequence)).for("update")
      : [];
    const certificatesByOrder = new Map<string, typeof certificates>();
    for (const certificate of certificates) {
      const list = certificatesByOrder.get(certificate.orderId) ?? [];
      list.push(certificate); certificatesByOrder.set(certificate.orderId, list);
    }
    const eligibleGiftAssignments: Array<{
      order: typeof giftOrders.$inferSelect;
      allocation: typeof giftAllocations.$inferSelect;
      certificate: typeof giftCertificates.$inferSelect;
    }> = [];
    for (const row of giftRowsForTree) {
      const order = giftOrderById.get(row.order.id)!;
      const orderCertificates = certificatesByOrder.get(order.id) ?? [];
      if (orderCertificates.length !== order.quantity ||
          orderCertificates.some((certificate, index) => certificate.sequence !== index + 1)) {
        throw new PlatformError(409, "A paid gift order is missing numbered certificates needed to record individual yield entitlements.");
      }
      const rangeStart = row.allocation.certificateSequenceStart ?? giftOrderRows.find(
        allocation => allocation.id === row.allocation.id,
      )?.certificateSequenceStart;
      if (!rangeStart) throw new PlatformError(409, "A gift certificate is not mapped to its backing tree.");
      const assignedCertificates = orderCertificates.filter(certificate =>
        certificate.sequence >= rangeStart && certificate.sequence < rangeStart + row.allocation.slots);
      if (assignedCertificates.length !== row.allocation.slots) {
        throw new PlatformError(409, "A gift tree allocation does not cover its saved certificate range.");
      }
      for (const certificate of assignedCertificates) {
        if (!certificate.claimedBy) {
          if (!order.redeemUntil) {
            throw new PlatformError(409, "An unclaimed paid gift has no saved redemption deadline; resolve its terms before allocating yield.");
          }
          if (!eventAt && order.redeemUntil.valueOf() > start.valueOf() && order.redeemUntil.valueOf() < end.valueOf()) {
            throw new PlatformError(409, "A gift redemption deadline falls within this date. Record the exact India-local harvest time before allocating.");
          }
          if (order.redeemUntil.valueOf() <= eligibilityStart.valueOf()) continue;
        }
        eligibleGiftAssignments.push({ order, allocation: row.allocation, certificate });
      }
    }
    if (eligibleGiftAssignments.length !== giftRowsForTree.reduce((sum, row) => sum + row.allocation.slots, 0)) {
      throw new PlatformError(409, "Some paid gift certificates do not map to this tree's saved harvest capacity.");
    }
    if (!eventAt && eligibleGiftOrders.some(order =>
      order.paidAt!.valueOf() >= start.valueOf() ||
      (order.endsAt !== null && order.endsAt.valueOf() < end.valueOf())
    )) {
      throw new PlatformError(409, "A gift order began or ended during this harvest date. Record the exact India-local harvest time before calculating eligibility.");
    }

    const orders = await tx.select().from(adoptionOrders).where(and(
      eq(adoptionOrders.treeId, lot.treeId), eq(adoptionOrders.mode, "live"), eq(adoptionOrders.state, "active"),
      isNotNull(adoptionOrders.activatedAt), lt(adoptionOrders.activatedAt, eligibilityEnd),
      or(isNull(adoptionOrders.endsAt), gte(adoptionOrders.endsAt, eligibilityStart)),
    )).orderBy(adoptionOrders.id).for("update");
    if (!eventAt && orders.some(order =>
      order.activatedAt!.valueOf() >= start.valueOf() ||
      (order.endsAt !== null && order.endsAt.valueOf() < end.valueOf())
    )) {
      throw new PlatformError(409, "An adoption began or ended during this harvest date. Record the exact India-local harvest time before calculating eligibility.");
    }
    const giftCapacityBps = giftRowsForTree.reduce((sum, row) => sum + row.allocation.capacityBps, 0);
    if (orders.reduce((sum, order) => sum + order.capacityBps, 0) + giftCapacityBps > 10000) {
      throw new PlatformError(409, "The active purchase capacities exceed this tree's verified harvest.");
    }
    if (orders.some(order => order.fulfilment === "sale-settlement")) {
      throw new PlatformError(409, "This tree has a sale-settlement plan. Harvest sale and payout approval must be completed before customer allocations.");
    }
    const approvalIds = [...new Set([
      ...orders.map(order => order.approvalId),
      ...giftRowsForTree.map(row => row.allocation.approvalId).filter((id): id is string => id !== null),
    ])];
    const approvals = approvalIds.length ? await tx.select().from(adoptionApprovals)
      .where(inArray(adoptionApprovals.id, approvalIds)) : [];
    const approvalById = new Map(approvals.map(approval => [approval.id, approval]));
    const previousRows = orders.length ? await tx.select({
      orderId: harvestAllocations.orderId, allocatedGrams: harvestAllocations.allocatedGrams,
    }).from(harvestAllocations).where(inArray(harvestAllocations.orderId, orders.map(order => order.id))) : [];
    const previousByOrder = new Map<string, number>();
    for (const row of previousRows) previousByOrder.set(row.orderId, (previousByOrder.get(row.orderId) ?? 0) + row.allocatedGrams);
    const giftCertificateIds = eligibleGiftAssignments.map(item => item.certificate.id);
    const giftPreviousRows = giftCertificateIds.length ? await tx.select({
      certificateId: giftHarvestAllocations.giftCertificateId, allocatedGrams: giftHarvestAllocations.allocatedGrams,
    }).from(giftHarvestAllocations).where(inArray(giftHarvestAllocations.giftCertificateId, giftCertificateIds)) : [];
    const previousByCertificate = new Map<string, number>();
    for (const row of giftPreviousRows) {
      previousByCertificate.set(row.certificateId, (previousByCertificate.get(row.certificateId) ?? 0) + row.allocatedGrams);
    }
    const measurement = revision.measurement;
    const allocationInputs: Array<typeof harvestAllocations.$inferInsert> = [];
    const giftAllocationInputs: Array<typeof giftHarvestAllocations.$inferInsert> = [];
    let allocatedGrams = 0;
    for (const order of orders) {
      if (!["pickup", "delivery"].includes(order.fulfilment)) {
        throw new PlatformError(409, "This plan's fulfilment method is not available for physical harvest allocation.");
      }
      const approval = approvalById.get(order.approvalId);
      if (!approval) throw new PlatformError(409, "A purchased scheme version is missing from this order.");
      const parsed = approval && CreateManagedSchemeBody.safeParse({
        name: approval.snapshot.name, configuration: approval.snapshot.configuration,
      });
      if (!parsed?.success) throw new PlatformError(409, "The purchased scheme terms cannot be calculated safely.");
      const configuration = parsed.data.configuration;
      if (configuration.allocationType === "sale-proceeds") {
        throw new PlatformError(409, "Sale-proceeds entitlements require approved realized-sale and payout rules.");
      }
      let entitlementGrams: number | null = null;
      if (configuration.allocationType === "fixed-quantity") {
        if (configuration.unit !== "kg" || configuration.quantity === null) {
          throw new PlatformError(409, "Fixed-count harvest plans require a counted-harvest ledger before allocation.");
        }
        const fixedGrams = configuration.quantity * 1000;
        if (!Number.isSafeInteger(fixedGrams) || fixedGrams <= 0) {
          throw new PlatformError(409, "Fixed harvest quantity must use exact whole-gram precision.");
        }
        entitlementGrams = fixedGrams;
      }
      const previousAllocatedGrams = previousByOrder.get(order.id) ?? 0;
      const requiredCapacityBps = configuration.allocationType === "harvest-share" ? Math.ceil(configuration.sharePercent * 100)
        : configuration.allocationType === "exclusive-harvest" ? 10000 : order.capacityBps;
      if (requiredCapacityBps > order.capacityBps) {
        throw new PlatformError(409, "Saved scheme share exceeds the order's reserved tree capacity.");
      }
      const share = configuration.allocationType === "harvest-share" ? configuration.sharePercent / 100
        : configuration.allocationType === "exclusive-harvest" ? 1 : order.capacityBps / 10000;
      const proportionalGrams = roundPlannedGrams(measurement.retainedGrams * share, configuration.roundingRule);
      const allocated = entitlementGrams === null ? proportionalGrams
        : Math.min(proportionalGrams, Math.max(0, entitlementGrams - previousAllocatedGrams));
      if (allocated <= 0) continue;
      const schemeSnapshot = {
        name: approval.snapshot.name, version: approval.sourceVersion,
        customerName: order.customerName, allocationType: configuration.allocationType,
        configuration,
      };
      const harvestSnapshot = {
        lotCode: lot.lotCode, harvestDate: lot.harvestDate, harvestTime: measurement.harvestTime ?? null, season: lot.season,
        treeName: tree.title, treeCode: String(tree.data.treeCode ?? ""), farmName: farm.title,
        retainedGrams: measurement.retainedGrams, gradeBreakdown: measurement.gradeBreakdown,
        previousAllocatedGrams, roundingRule: configuration.roundingRule,
        rounding: "Applied the purchased scheme's whole-gram rounding rule.",
      };
      allocationInputs.push({
        lotId: lot.id, lotRevision: lot.currentRevision, orderId: order.id, customerId: order.customerId,
        farmId: lot.farmId, treeId: lot.treeId, approvalId: order.approvalId, season: lot.season,
        allocatedGrams: allocated, entitlementGrams, fulfilment: order.fulfilment,
        status: "allocated", schemeSnapshot, harvestSnapshot, reason: input.reason.trim(), allocatedBy: a.id,
      });
      allocatedGrams += allocated;
    }
    const giftAssignmentsByOrderTree = new Map<string, typeof eligibleGiftAssignments>();
    for (const assignment of eligibleGiftAssignments) {
      const key = `${assignment.order.id}:${assignment.allocation.id}`;
      const list = giftAssignmentsByOrderTree.get(key) ?? [];
      list.push(assignment); giftAssignmentsByOrderTree.set(key, list);
    }
    for (const assignments of giftAssignmentsByOrderTree.values()) {
      const { order, allocation } = assignments[0]!;
      if (assignments.length !== allocation.slots || assignments.some((item, index) =>
        index > 0 && item.certificate.sequence !== assignments[index - 1]!.certificate.sequence + 1)) {
        throw new PlatformError(409, "A gift tree allocation does not match a complete consecutive recipient range.");
      }
      const approvalId = allocation.approvalId;
      if (!approvalId) throw new PlatformError(409, "A gift recipient's approved scheme snapshot is missing.");
      const approval = approvalById.get(approvalId);
      if (!approval || approval.recordId !== order.agreement.schemeId) {
        throw new PlatformError(409, "A gift recipient's approved scheme version does not match the paid agreement.");
      }
      const savedConfiguration = order.campaignSnapshot.schemeConfiguration;
      const parsed = CreateManagedSchemeBody.safeParse({
        name: order.agreement.name,
        configuration: savedConfiguration ?? approval.snapshot.configuration,
      });
      if (!parsed.success) throw new PlatformError(409, "The paid gift plan's saved yield terms cannot be calculated safely.");
      const configuration = parsed.data.configuration;
      if (!["fixed-quantity", "harvest-share"].includes(configuration.allocationType)) {
        throw new PlatformError(409, "This gift plan does not have a supported measured-harvest allocation rule.");
      }
      let entitlementGrams: number | null = null;
      if (configuration.allocationType === "fixed-quantity") {
        if (configuration.unit !== "kg" || configuration.quantity === null) {
          throw new PlatformError(409, "Fixed-count gift plans require a counted-harvest ledger before allocation.");
        }
        const fixedGrams = configuration.quantity * 1000;
        if (!Number.isSafeInteger(fixedGrams) || fixedGrams <= 0) {
          throw new PlatformError(409, "Fixed gift harvest quantities must use exact whole-gram precision.");
        }
        entitlementGrams = fixedGrams;
      }
      const totalPlannedGrams = roundPlannedGrams(
        measurement.retainedGrams * allocation.capacityBps / 10000,
        configuration.roundingRule,
      );
      const baseGrams = Math.floor(totalPlannedGrams / allocation.slots);
      const remainderGrams = totalPlannedGrams - baseGrams * allocation.slots;
      const firstSequence = allocation.certificateSequenceStart ?? giftOrderRows.find(
        row => row.id === allocation.id,
      )?.certificateSequenceStart;
      if (!firstSequence) throw new PlatformError(409, "A gift harvest allocation is missing its saved certificate range.");
      for (const assignment of assignments) {
        const previousAllocatedGrams = previousByCertificate.get(assignment.certificate.id) ?? 0;
        const slotIndex = assignment.certificate.sequence - firstSequence;
        const plannedGrams = baseGrams + (slotIndex < remainderGrams ? 1 : 0);
        const allocated = entitlementGrams === null ? plannedGrams
          : Math.min(plannedGrams, Math.max(0, entitlementGrams - previousAllocatedGrams));
        if (allocated <= 0) continue;
        const schemeSnapshot = {
          name: order.agreement.name, version: order.agreement.version,
          campaignTitle: String(order.campaignSnapshot.title ?? order.agreement.name),
          allocationType: configuration.allocationType, configuration,
          certificateSequence: assignment.certificate.sequence,
        };
        const harvestSnapshot = {
          lotCode: lot.lotCode, harvestDate: lot.harvestDate, harvestTime: measurement.harvestTime ?? null,
          treeName: tree.title, treeCode: String(tree.data.treeCode ?? ""), farmName: farm.title,
          retainedGrams: measurement.retainedGrams, gradeBreakdown: measurement.gradeBreakdown,
          previousAllocatedGrams, roundingRule: configuration.roundingRule,
        };
        giftAllocationInputs.push({
          lotId: lot.id, lotRevision: lot.currentRevision, giftOrderId: order.id,
          giftCertificateId: assignment.certificate.id, certificateSequence: assignment.certificate.sequence,
          farmId: lot.farmId, treeId: lot.treeId, approvalId, season: lot.season,
          allocatedGrams: allocated, entitlementGrams, schemeSnapshot, harvestSnapshot,
          reason: input.reason.trim(), allocatedBy: a.id,
        });
        allocatedGrams += allocated;
      }
    }
    if (allocatedGrams > measurement.retainedGrams) throw new PlatformError(409, "Calculated allocations exceed the retained measured harvest.");
    if (allocationInputs.length) await tx.insert(harvestAllocations).values(allocationInputs);
    if (giftAllocationInputs.length) await tx.insert(giftHarvestAllocations).values(giftAllocationInputs);
    const allocationCount = allocationInputs.length + giftAllocationInputs.length;
    const eligibleGiftCertificateCount = eligibleGiftAssignments.length;
    const message = orders.length === 0 && eligibleGiftCertificateCount === 0
      ? "No paid live adoption or gift recipient was active on this harvest date; the measured lot remains unallocated."
      : allocationCount === 0
        ? "All eligible fixed-quantity entitlements are already fulfilled; no additional yield was allocated."
        : "Measured yield was allocated to eligible adoption orders and individual gift certificates using their saved purchase terms.";
    const [run] = await tx.insert(harvestAllocationRuns).values({
      lotId: lot.id, lotRevision: lot.currentRevision, retainedGrams: measurement.retainedGrams,
      allocatedGrams, unallocatedGrams: measurement.retainedGrams - allocatedGrams,
      eligibleOrderCount: orders.length, eligibleGiftCertificateCount, allocationCount,
      reason: input.reason.trim(), createdBy: a.id,
    }).returning();
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "harvest-allocation-processed", module: "harvest-allocations", recordId: lot.id,
      reason: input.reason.trim(), before: null,
      after: { revision: lot.currentRevision, retainedGrams: measurement.retainedGrams, allocatedGrams,
        unallocatedGrams: measurement.retainedGrams - allocatedGrams, eligibleOrderCount: orders.length,
        eligibleGiftCertificateCount, allocationCount },
    });
    const saved = allocationInputs.length ? await tx.select().from(harvestAllocations).where(and(
      eq(harvestAllocations.lotId, lot.id), eq(harvestAllocations.lotRevision, lot.currentRevision),
    )) : [];
    const savedGiftItems = giftAllocationInputs.length ? await tx.select().from(giftHarvestAllocations).where(and(
      eq(giftHarvestAllocations.lotId, lot.id), eq(giftHarvestAllocations.lotRevision, lot.currentRevision),
    )) : [];
    for (const allocation of saved) {
      const treeName = String(allocation.harvestSnapshot.treeName ?? "your tree");
      const season = String(allocation.season);
      const quantity = `${new Intl.NumberFormat("en-IN").format(allocation.allocatedGrams)} g`;
      await notify(tx, {
        userId: allocation.customerId, eventKey: `harvest-allocation:${allocation.id}`,
        title: "Your harvest allocation is ready",
        body: `${quantity} from ${treeName} has been allocated for ${season}. View your harvest details.`,
        titleTa: "உங்கள் அறுவடைப் பங்கு ஒதுக்கப்பட்டது",
        bodyTa: `${treeName} மரத்தின் ${season} அறுவடையில் ${quantity} ஒதுக்கப்பட்டுள்ளது. விவரங்களைப் பார்க்கவும்.`,
        href: "/portal/harvest", templateKey: "harvest-allocated",
        variables: { treeName, season, quantity },
      });
    }
    if (savedGiftItems.length) {
      const recipientRows = await tx.select({
        certificateId: giftCertificates.id, userId: giftCertificates.claimedBy,
      }).from(giftCertificates).where(inArray(giftCertificates.id, savedGiftItems.map(item => item.giftCertificateId)));
      const recipients = new Map(recipientRows.map(item => [item.certificateId, item.userId]));
      for (const allocation of savedGiftItems) {
        const userId = recipients.get(allocation.giftCertificateId);
        if (!userId) continue;
        const treeName = String(allocation.harvestSnapshot.treeName ?? "your tree");
        const season = String(allocation.season);
        const quantity = `${new Intl.NumberFormat("en-IN").format(allocation.allocatedGrams)} g`;
        await notify(tx, {
          userId, eventKey: `harvest-allocation:${allocation.id}`,
          title: "Your gifted harvest allocation is ready",
          body: `${quantity} from ${treeName} has been allocated for ${season}. View your harvest details.`,
          titleTa: "உங்கள் பரிசு அறுவடைப் பங்கு ஒதுக்கப்பட்டது",
          bodyTa: `${treeName} மரத்தின் ${season} அறுவடையில் ${quantity} ஒதுக்கப்பட்டுள்ளது. விவரங்களைப் பார்க்கவும்.`,
          href: "/portal/harvest", templateKey: "harvest-allocated",
          variables: { treeName, season, quantity },
        });
      }
    }
    return { lot, run: run!, items: saved, giftItems: savedGiftItems, created: true, message };
  });
  const response = AllocateHarvestLotResponse.parse({
    runId: result.run.id, lotId: result.lot.id, lotRevision: result.lot.currentRevision, retainedGrams: result.run.retainedGrams,
    allocatedGrams: result.run.allocatedGrams,
    unallocatedGrams: result.run.unallocatedGrams, eligibleOrderCount: result.run.eligibleOrderCount,
    eligibleGiftCertificateCount: result.run.eligibleGiftCertificateCount,
    allocationCount: result.run.allocationCount, created: result.created, message: result.message,
    items: result.items.map(allocationDTO), giftItems: result.giftItems.map(row => giftHarvestAllocationDTO(row)),
  });
  res.status(result.created ? 201 : 200).json(response);
});

export default router;
