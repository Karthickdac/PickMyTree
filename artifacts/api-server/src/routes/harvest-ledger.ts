import { Router, type IRouter } from "express";
import { and, asc, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  db, auditEvents, harvestLots, harvestLotRevisions, harvestLotReviews, platformUsers, workflowRecords,
  type HarvestMeasurementData,
} from "@workspace/db";
import {
  CorrectHarvestLotBody, CorrectHarvestLotParams, CorrectHarvestLotResponse, CreateHarvestLotBody, CreateHarvestLotResponse,
  GetHarvestLotParams, GetHarvestLotResponse, GetHarvestSummaryQueryParams, GetHarvestSummaryResponse,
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
  const [[farm], [tree], [createdBy], revisions, reviews] = await Promise.all([
    db.select().from(workflowRecords).where(eq(workflowRecords.id, lot.farmId)),
    db.select().from(workflowRecords).where(eq(workflowRecords.id, lot.treeId)),
    db.select({ displayName: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, lot.createdBy)),
    db.select().from(harvestLotRevisions).where(eq(harvestLotRevisions.lotId, lot.id)).orderBy(asc(harvestLotRevisions.revision)),
    db.select().from(harvestLotReviews).where(eq(harvestLotReviews.lotId, lot.id)).orderBy(asc(harvestLotReviews.sequence)),
  ]);
  const users = [...new Set([
    ...revisions.map(revision => revision.authorId),
    ...reviews.map(review => review.reviewerId),
  ])];
  const names = users.length
    ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName }).from(platformUsers).where(inArray(platformUsers.id, users))
    : [];
  const nameById = new Map(names.map(user => [user.id, user.displayName]));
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

export default router;
