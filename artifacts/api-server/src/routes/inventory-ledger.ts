import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { Router, type IRouter } from "express";
import {
  db, auditEvents, inventoryBatches, inventoryMovements, platformUsers, workflowRecords,
} from "@workspace/db";
import {
  AdjustInventoryBatchBody, AdjustInventoryBatchParams, AdjustInventoryBatchResponse,
  ApplyInventoryBatchBody, ApplyInventoryBatchParams, ApplyInventoryBatchResponse,
  GetInventoryBatchParams, GetInventoryBatchResponse,
  ListInventoryBatchesQueryParams, ListInventoryBatchesResponse, ListInventoryLookupsResponse,
  ReceiveInventoryBatchBody, ReceiveInventoryBatchResponse, RecallInventoryBatchBody,
  RecallInventoryBatchParams, RecallInventoryBatchResponse, ReleaseInventoryBatchBody,
  ReleaseInventoryBatchParams, ReleaseInventoryBatchResponse,
} from "@workspace/api-zod";
import { actor, can, identify, isAdmin, PlatformError, requireMfa, type Actor } from "../lib/platform/access";

const router: IRouter = Router();
const READ_ROLES = ["administrator", "super-administrator", "farm-manager", "farm-worker", "agronomist"];
const RECEIVE_ROLES = ["administrator", "super-administrator", "farm-manager"];
const APPLY_ROLES = ["administrator", "super-administrator", "farm-manager", "farm-worker"];
type InventoryTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

router.use("/v1/inventory", identify, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });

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
async function getDetail(batchId: string) {
  const [batch] = await db.select().from(inventoryBatches).where(eq(inventoryBatches.id, batchId));
  if (!batch) throw new PlatformError(404, "Inventory batch not found.");
  const [summary, movements] = await Promise.all([
    getBatchSummary(batch),
    db.select().from(inventoryMovements).where(eq(inventoryMovements.batchId, batchId)).orderBy(asc(inventoryMovements.sequence)),
  ]);
  const actorIds = [...new Set(movements.map(item => item.actorId))];
  const names = actorIds.length ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(inArray(platformUsers.id, actorIds)) : [];
  const namesById = new Map(names.map(user => [user.id, user.displayName]));
  return {
    ...summary,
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
    res.status(201).json(ReceiveInventoryBatchResponse.parse({ item: await getDetail(batchId) }));
  } catch (error) {
    if (postgresErrorCode(error) === "23505") throw new PlatformError(409, "That supplier batch number already exists for this farm.");
    throw error;
  }
});

router.get("/v1/inventory/batches/:batchId", async (req, res): Promise<void> => {
  const a = actor(req), { batchId } = GetInventoryBatchParams.parse(req.params);
  await batchForActor(a, batchId, READ_ROLES);
  res.json(GetInventoryBatchResponse.parse({ item: await getDetail(batchId) }));
});

router.post("/v1/inventory/batches/:batchId/release", async (req, res): Promise<void> => {
  const a = actor(req), { batchId } = ReleaseInventoryBatchParams.parse(req.params), body = ReleaseInventoryBatchBody.parse(req.body);
  requireMfa(a);
  const [updated] = await db.transaction(async tx => {
    const batch = await lockedBatchForActor(a, batchId, RECEIVE_ROLES, tx);
    if (batch.state !== "quarantined") throw new PlatformError(409, "Only a quarantined batch can be released.");
    if (batch.receivedBy === a.id) throw new PlatformError(403, "A different authorized manager must independently release this receipt.");
    if (batch.expiresDate < todayIndia()) throw new PlatformError(409, "Expired stock cannot be released for use.");
    const { product } = await validateApprovedProductInTx(batch.productId, tx);
    const changed = await appendMovement(tx, batch, a, {
      type: "released", deltaUnits: 0, reason: body.reason.trim(), evidenceReference: body.evidenceReference.trim(),
    }, { state: "available", releasedBy: a.id });
    if (!product) throw new PlatformError(409, "Product approval is not current.");
    return [changed];
  });
  res.json(ReleaseInventoryBatchResponse.parse({ item: await getDetail(updated!.id) }));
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
  res.json(AdjustInventoryBatchResponse.parse({ item: await getDetail(updated!.id) }));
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
  res.json(RecallInventoryBatchResponse.parse({ item: await getDetail(updated!.id) }));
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
  const response = ApplyInventoryBatchResponse.parse({ item: await getDetail(updated!.id) });
  res.status(created ? 201 : 200).json(response);
});

export default router;
