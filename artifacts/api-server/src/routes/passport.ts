import { Router, type IRouter } from "express";
import { and, eq, desc, inArray, gte } from "drizzle-orm";
import { db, workflowRecords, adoptionApprovals, auditEvents } from "@workspace/db";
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
  const reviewed = observations.filter(r => reviews.some(v => v.recordId === r.id && v.actorId !== r.createdBy &&
    v.after?.status === "approved" && v.after?.version === r.version) && calendarDate(String(r.data.capturedAt)) && String(r.data.capturedAt) <= businessDay());
  const history = await db.select().from(adoptionApprovals).where(and(eq(adoptionApprovals.recordId, tree.id), gte(adoptionApprovals.createdAt, order.activatedAt)))
    .orderBy(desc(adoptionApprovals.reviewSequence)).limit(50);
  const timeline = [
    { id: order.id, title: order.mode === "test" ? "Non-live adoption activated" : "Adoption activated", date: order.activatedAt.toISOString(),
      description: "Captured payment was verified against your accepted scheme version." },
    ...history.map(h => ({ id: h.id, title: h.decision === "approve" ? "Tree inspection approved" : "Tree approval revoked",
      date: h.createdAt.toISOString(), description: `Tree identity revision ${h.sourceVersion}.` })),
  ].sort((x, y) => y.date.localeCompare(x.date));
  const currentTree = await treeDTO(tree);
  res.json(GetPrivatePassportResponse.parse({
    adoption: orderDTO(order), tree: currentTree, farmName: farm?.title ?? "Farm record unavailable",
    district: String(farm?.data.district ?? ""), verified: !!inspection,
    inspectionDate: typeof inspection?.snapshot.inspectedOn === "string" ? inspection.snapshot.inspectedOn : null,
    inspectionValidUntil: inspection?.validUntil ?? null,
    observations: reviewed.map(r => ({ id: r.id, title: r.title, category: String(r.data.category ?? ""), description: String(r.data.description ?? ""),
      capturedAt: String(r.data.capturedAt), uploadedAt: r.createdAt.toISOString() })), timeline,
  }));
});
export default router;
