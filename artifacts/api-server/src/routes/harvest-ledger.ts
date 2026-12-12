import { Router, type IRouter } from "express";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import {
  db, auditEvents, harvestLots, harvestLotRevisions, harvestLotReviews, platformUsers, workflowRecords,
  adoptionApprovals, adoptionOrders, giftAllocations, giftOrders, harvestAllocations, harvestAllocationRuns,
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
  UpdateHarvestLotResponse,
} from "@workspace/api-zod";
import { actor, can, identify, isAdmin, PlatformError, requireMfa } from "../lib/platform/access";

const router: IRouter = Router();
const CAPTURE_ROLES = ["administrator", "super-administrator", "farm-manager", "harvest-operator"];
const REVIEW_ROLES = ["administrator", "super-administrator", "farm-manager", "agronomist"];
const HARVEST_ROLES = [...new Set([...CAPTURE_ROLES, ...REVIEW_ROLES])];
const uuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(value);

router.use("/v1/harvest", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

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
  const parsed = CreateHarvestLotBody.shape.measurement.parse(raw);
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

async function getDetail(lotId: string) {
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
  const users = [...new Set([
    ...revisions.map(revision => revision.authorId),
    ...reviews.map(review => review.reviewerId),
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
    res.status(201).json(CreateHarvestLotResponse.parse({ item: await getDetail(lot.id) }));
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
  res.json(GetHarvestLotResponse.parse({ item: await getDetail(lotId) }));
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
  res.json(UpdateHarvestLotResponse.parse({ item: await getDetail(lotId) }));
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
    const [after] = await tx.update(harvestLots).set({
      state: "submitted", submittedRevision: locked.currentRevision, submittedBy: a.id, updatedAt: new Date(),
    }).where(and(eq(harvestLots.id, lotId), eq(harvestLots.currentRevision, input.revision))).returning();
    if (!after) throw new PlatformError(409, "The lot changed in another session.");
    await audit(tx, a, lotId, "lot-submitted", input.reason.trim(), { state: locked.state, revision: locked.currentRevision }, { state: "submitted" });
  });
  res.json(SubmitHarvestLotResponse.parse({ item: await getDetail(lotId) }));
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
    const sequence = locked.reviewSequence + 1;
    await tx.insert(harvestLotReviews).values({
      lotId, revision: input.revision, sequence, decision: input.decision, reviewerId: a.id, reason: input.reason.trim(),
    });
    const [after] = await tx.update(harvestLots).set({
      state: input.decision, reviewSequence: sequence, updatedAt: new Date(),
    }).where(and(eq(harvestLots.id, lotId), eq(harvestLots.reviewSequence, locked.reviewSequence))).returning();
    if (!after) throw new PlatformError(409, "The lot review changed in another session.");
    await audit(tx, a, lotId, input.decision === "verified" ? "lot-verified" : "lot-rejected", input.reason.trim(),
      { state: locked.state, revision: input.revision, reviewSequence: locked.reviewSequence },
      { state: input.decision, revision: input.revision, reviewSequence: sequence });
  });
  res.json(ReviewHarvestLotResponse.parse({ item: await getDetail(lotId) }));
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
  res.status(201).json(CorrectHarvestLotResponse.parse({ item: await getDetail(lotId) }));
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
  const [rows, total] = await Promise.all([
    db.select({ allocation: harvestAllocations }).from(harvestAllocations)
      .innerJoin(harvestLots, eq(harvestLots.id, harvestAllocations.lotId))
      .where(where).orderBy(desc(harvestAllocations.createdAt), desc(harvestAllocations.id))
      .limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(harvestAllocations)
      .innerJoin(harvestLots, eq(harvestLots.id, harvestAllocations.lotId)).where(where),
  ]);
  res.json(ListHarvestAllocationsResponse.parse({
    items: rows.map(row => allocationDTO(row.allocation)), total: total[0]?.n ?? 0, page, pageSize,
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
      return { lot, run: existingRun, items: existing, created: false, message: "This verified harvest revision was already processed." };
    }

    const start = new Date(`${lot.harvestDate}T00:00:00+05:30`);
    const end = new Date(start.getTime() + 86400000);
    const eventAt = revision.measurement.harvestTime
      ? new Date(`${lot.harvestDate}T${revision.measurement.harvestTime}:00+05:30`) : null;
    const eligibilityStart = eventAt ?? start, eligibilityEnd = eventAt ?? end;
    const giftCapacity = await tx.select({ orderId: giftOrders.id }).from(giftAllocations)
      .innerJoin(giftOrders, eq(giftOrders.id, giftAllocations.orderId))
      .where(and(
        eq(giftAllocations.treeId, lot.treeId), eq(giftOrders.mode, "live"), eq(giftOrders.state, "active"),
        isNotNull(giftOrders.paidAt), lt(giftOrders.paidAt, eligibilityEnd),
        or(isNull(giftOrders.endsAt), gte(giftOrders.endsAt, eligibilityStart)),
      ));
    if (giftCapacity.length) throw new PlatformError(409, "This tree has active gift-pool allocations. Recipient-level harvest allocation must be configured before this lot can be distributed.");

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
    if (orders.reduce((sum, order) => sum + order.capacityBps, 0) > 10000) {
      throw new PlatformError(409, "The active purchase capacities exceed this tree's verified harvest.");
    }
    if (orders.some(order => order.fulfilment === "sale-settlement")) {
      throw new PlatformError(409, "This tree has a sale-settlement plan. Harvest sale and payout approval must be completed before customer allocations.");
    }
    const approvals = orders.length ? await tx.select().from(adoptionApprovals)
      .where(inArray(adoptionApprovals.id, [...new Set(orders.map(order => order.approvalId))])) : [];
    const approvalById = new Map(approvals.map(approval => [approval.id, approval]));
    const previousRows = orders.length ? await tx.select({
      orderId: harvestAllocations.orderId, allocatedGrams: harvestAllocations.allocatedGrams,
    }).from(harvestAllocations).where(inArray(harvestAllocations.orderId, orders.map(order => order.id))) : [];
    const previousByOrder = new Map<string, number>();
    for (const row of previousRows) previousByOrder.set(row.orderId, (previousByOrder.get(row.orderId) ?? 0) + row.allocatedGrams);
    const measurement = revision.measurement;
    const allocationInputs: Array<typeof harvestAllocations.$inferInsert> = [];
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
    if (allocatedGrams > measurement.retainedGrams) throw new PlatformError(409, "Calculated allocations exceed the retained measured harvest.");
    if (allocationInputs.length) await tx.insert(harvestAllocations).values(allocationInputs);
    const message = orders.length === 0
      ? "No paid live adoption was active on this harvest date; the measured lot remains unallocated."
      : allocationInputs.length === 0
        ? "All eligible fixed-quantity entitlements are already fulfilled; no additional yield was allocated."
        : "Measured yield was allocated using the saved purchase terms.";
    const [run] = await tx.insert(harvestAllocationRuns).values({
      lotId: lot.id, lotRevision: lot.currentRevision, retainedGrams: measurement.retainedGrams,
      allocatedGrams, unallocatedGrams: measurement.retainedGrams - allocatedGrams,
      eligibleOrderCount: orders.length, allocationCount: allocationInputs.length,
      reason: input.reason.trim(), createdBy: a.id,
    }).returning();
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "harvest-allocation-processed", module: "harvest-allocations", recordId: lot.id,
      reason: input.reason.trim(), before: null,
      after: { revision: lot.currentRevision, retainedGrams: measurement.retainedGrams, allocatedGrams,
        unallocatedGrams: measurement.retainedGrams - allocatedGrams, eligibleOrderCount: orders.length, allocationCount: allocationInputs.length },
    });
    const saved = allocationInputs.length ? await tx.select().from(harvestAllocations).where(and(
      eq(harvestAllocations.lotId, lot.id), eq(harvestAllocations.lotRevision, lot.currentRevision),
    )) : [];
    return { lot, run: run!, items: saved, created: true, message };
  });
  const response = AllocateHarvestLotResponse.parse({
    runId: result.run.id, lotId: result.lot.id, lotRevision: result.lot.currentRevision, retainedGrams: result.run.retainedGrams,
    allocatedGrams: result.items.reduce((sum, item) => sum + item.allocatedGrams, 0),
    unallocatedGrams: result.run.unallocatedGrams, eligibleOrderCount: result.run.eligibleOrderCount,
    allocationCount: result.run.allocationCount, created: result.created, message: result.message,
    items: result.items.map(allocationDTO),
  });
  res.status(result.created ? 201 : 200).json(response);
});

export default router;
