import { Router, type IRouter } from "express";
import { and, eq, desc, inArray, gte } from "drizzle-orm";
import { db, workflowRecords, adoptionApprovals, auditEvents, harvestAllocations, observationEvidence } from "@workspace/db";
import { GetPrivatePassportParams, GetPrivatePassportResponse } from "@workspace/api-zod";
import { identify, actor, PlatformError } from "../lib/platform/access";
import { ownOrder, orderDTO } from "../lib/platform/adoption-orders";
import { currentApproval, calendarDate, businessDay } from "../lib/platform/adoption-eligibility";
import { treeDTO } from "../lib/platform/catalogue";

const router: IRouter = Router();
router.get("/v1/me/adoptions/:id/passport", identify, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  const { id } = GetPrivatePassportParams.parse(req.params), a = actor(req);
  const order = await ownOrder(id, a.id);
  if (order.state !== "active" || !order.activatedAt) throw new PlatformError(409, "Your Tree Passport opens after payment verification activates the adoption.");
  const [tree] = await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, order.treeId), eq(workflowRecords.module, "trees")));
  if (!tree) throw new PlatformError(404, "Tree identity not found. Contact support with your adoption reference.");
  const [farm] = tree.farmId ? await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, tree.farmId), eq(workflowRecords.module, "farms"))) : [];
  const inspection = await currentApproval(tree);
  const observations = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.module, "updates"), eq(workflowRecords.treeId, tree.id),
    eq(workflowRecords.status, "approved"), gte(workflowRecords.createdAt, order.activatedAt),
  )).orderBy(desc(workflowRecords.createdAt)).limit(100);
  // A status string alone is not proof of moderation. Require an audit of an
  // independent approval for this exact source version; never expose evidence IDs.
  const reviews = observations.length ? await db.select().from(auditEvents).where(and(
    inArray(auditEvents.recordId, observations.map(r => r.id)), eq(auditEvents.module, "updates"), eq(auditEvents.action, "transitioned"),
  )) : [];
  const approvedReviews = new Map(observations.flatMap(record => {
    const approval = reviews.find(v => v.recordId === record.id && v.actorId !== record.createdBy &&
      v.after?.status === "approved" && v.after?.version === record.version);
    if (!approval || typeof approval.before?.version !== "number") return [];
    const submission = reviews.find(v => v.recordId === record.id && v.after?.status === "submitted" &&
      v.after?.version === approval.before?.version && typeof v.before?.version === "number" &&
      v.after?.version === v.before.version + 1);
    return submission && typeof submission.before?.version === "number"
      ? [[record.id, { approvalVersion: record.version, sourceVersion: submission.before.version, approvedAt: approval.createdAt.toISOString() }] as const]
      : [];
  }));
  const reviewed = observations.filter(r => approvedReviews.has(r.id) &&
    calendarDate(String(r.data.capturedAt)) && String(r.data.capturedAt) <= businessDay());
  const photoRows = reviewed.length ? await db.select().from(observationEvidence).where(and(
    inArray(observationEvidence.observationId, reviewed.map(r => r.id)),
    eq(observationEvidence.status, "approved"),
  )) : [];
  const history = await db.select().from(adoptionApprovals).where(and(eq(adoptionApprovals.recordId, tree.id), gte(adoptionApprovals.createdAt, order.activatedAt)))
    .orderBy(desc(adoptionApprovals.reviewSequence)).limit(50);
  const harvests = await db.select().from(harvestAllocations).where(eq(harvestAllocations.orderId, order.id))
    .orderBy(desc(harvestAllocations.createdAt));
  const timeline = [
    { id: order.id, title: order.mode === "test" ? "Non-live adoption activated" : "Adoption activated", date: order.activatedAt.toISOString(),
      description: "Captured payment was verified against your accepted scheme version." },
    ...history.map(h => ({ id: h.id, title: h.decision === "approve" ? "Tree inspection approved" : "Tree approval revoked",
      date: h.createdAt.toISOString(), description: `Tree identity revision ${h.sourceVersion}.` })),
    ...reviewed.map(r => {
      const category = String(r.data.category ?? "Farm care");
      const description = String(r.data.description ?? "A farm update was reviewed.");
      return {
        id: r.id, title: `${category} update reviewed`, date: approvedReviews.get(r.id)?.approvedAt ?? r.createdAt.toISOString(),
        description: `${description} Captured on ${String(r.data.capturedAt)}.`,
      };
    }),
    ...harvests.map(h => ({ id: h.id, title: "Verified harvest allocation recorded", date: h.createdAt.toISOString(),
      description: `${h.allocatedGrams.toLocaleString("en-IN")} g allocated from measured lot ${String(h.harvestSnapshot.lotCode ?? "")}. Packing and delivery are not yet recorded.` })),
  ].sort((x, y) => y.date.localeCompare(x.date));
  const currentTree = await treeDTO(tree);
  res.json(GetPrivatePassportResponse.parse({
    adoption: orderDTO(order), tree: currentTree, farmName: farm?.title ?? "Farm record unavailable",
    district: String(farm?.data.district ?? ""), verified: !!inspection,
    inspectionDate: typeof inspection?.snapshot.inspectedOn === "string" ? inspection.snapshot.inspectedOn : null,
    inspectionValidUntil: inspection?.validUntil ?? null,
    harvests: harvests.map(h => ({
      id: h.id, lotCode: String(h.harvestSnapshot.lotCode ?? ""), season: h.season,
      harvestDate: String(h.harvestSnapshot.harvestDate ?? ""), harvestTime: h.harvestSnapshot.harvestTime ? String(h.harvestSnapshot.harvestTime) : null,
      allocatedGrams: h.allocatedGrams, fulfilment: h.fulfilment, recordedAt: h.createdAt.toISOString(),
    })),
    observations: reviewed.map(r => {
      const versions = approvedReviews.get(r.id);
      const photos = photoRows.filter(photo => photo.observationId === r.id &&
        photo.approvedVersion === versions?.approvalVersion && photo.sourceVersion === versions?.sourceVersion &&
        !!photo.objectPath && !!photo.sha256);
      return { id: r.id, title: r.title, category: String(r.data.category ?? ""), description: String(r.data.description ?? ""),
        capturedAt: String(r.data.capturedAt), uploadedAt: r.createdAt.toISOString(),
        photos: photos.map((photo, index) => ({ id: photo.id, name: `Field photo ${index + 1}` })) };
    }), timeline,
  }));
});
export default router;
