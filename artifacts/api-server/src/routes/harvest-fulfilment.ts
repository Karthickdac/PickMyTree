import { Router, type IRouter } from "express";
import { and, asc, count, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  adoptionOrders, auditEvents, db, giftCertificates, giftHarvestAllocations, harvestAllocations,
  harvestFulfilmentEvents, harvestFulfilments, harvestLots, workflowRecords,
} from "@workspace/db";
import {
  ConfirmHarvestFulfilmentReceiptParams, ConfirmHarvestFulfilmentReceiptResponse,
  CreateHarvestFulfilmentBody, CreateHarvestFulfilmentResponse,
  ListHarvestFulfilmentsQueryParams, ListHarvestFulfilmentsResponse, ListMyHarvestFulfilmentsResponse,
  TransitionHarvestFulfilmentBody, TransitionHarvestFulfilmentParams, TransitionHarvestFulfilmentResponse,
} from "@workspace/api-zod";
import { actor, can, identify, isAdmin, PlatformError, requireMfa } from "../lib/platform/access";

const router: IRouter = Router();
const STAFF_ROLES = ["administrator", "super-administrator", "farm-manager", "harvest-operator"];
const locked = sql`SELECT pg_advisory_xact_lock(73421891)`;
router.use("/v1/harvest/fulfilments", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); next();
});
router.use("/v1/me/harvest-fulfilments", identify, (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); next();
});

function requireStaff(a: ReturnType<typeof actor>, farmId: string) {
  if (!can(a, STAFF_ROLES, farmId)) throw new PlatformError(403, "Harvest fulfilment access is outside your farm scope.");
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
  await tx.insert(harvestFulfilmentEvents).values({
    fulfilmentId: input.id, fromStatus: input.fromStatus, toStatus: input.toStatus, action: input.action,
    reason: input.reason.trim(), evidenceReference: input.evidenceReference?.trim() ?? "",
    actorId: input.actorId, details: input.details ?? {},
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
    await appendEvent(tx, { id: saved!.id, fromStatus: null, toStatus: "packed", action: "packed",
      reason: input.reason, actorId: a.id });
    await tx.insert(auditEvents).values({
      actorId: a.id, action: "harvest-fulfilment-packed", module: "harvest-fulfilments", recordId: saved!.id,
      reason: input.reason.trim(), after: { allocationType: input.allocationType, quantityGrams: input.quantityGrams, packageReference: saved!.packageReference },
    });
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
    await appendEvent(tx, {
      id: row.id, fromStatus, toStatus: status, action: input.action, reason: input.reason,
      evidenceReference, actorId: a.id,
      details: { ...(input.action === "dispatch" ? { carrierName: input.carrierName!.trim(), trackingReference: input.trackingReference!.trim() } : {}) },
    });
    await tx.insert(auditEvents).values({
      actorId: a.id, action: `harvest-fulfilment-${input.action}`, module: "harvest-fulfilments", recordId: row.id,
      reason: input.reason.trim(), before: { status: fromStatus }, after: { status },
    });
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
