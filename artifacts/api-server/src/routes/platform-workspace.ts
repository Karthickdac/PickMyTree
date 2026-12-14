import { Router, type IRouter } from "express";
import { and, eq, ilike, desc, count, inArray, or, sql } from "drizzle-orm";
import { db, workflowRecords, auditEvents, adoptionOrders, harvestLots, inventoryBatches, observationEvidence, productSafetyEvidence, platformUsers, roleGrants } from "@workspace/db";
import {
  ListWorkspaceModulesResponse, ListRecordsParams, ListRecordsQueryParams, ListRecordsResponse,
  CreateRecordBody, CreateRecordResponse, UpdateRecordParams, UpdateRecordBody, UpdateRecordResponse, GetWorkspaceSummaryResponse,
  ListTaskAssigneesQueryParams, ListTaskAssigneesResponse, ListExpertAssigneesQueryParams, ListExpertAssigneesResponse,
} from "@workspace/api-zod";
import { identify, actor, can, isAdmin, visibleScope, PlatformError, requireMfa, type Actor } from "../lib/platform/access";
import { modules, moduleByKey } from "../lib/platform/modules";
import { validateData, presentRecord, ensureReferences, allowedTransitions, transitionGuard, recordStateIsEditable, staffMutation } from "../lib/platform/records";
import { businessDay, calendarDate } from "../lib/platform/adoption-eligibility";
import { qrOrigin, treeIdentityLabelMarkup } from "../lib/platform/certificates/qr-codes";
import { notify } from "../lib/platform/notifications";
const router: IRouter = Router();
router.use("/v1/workspace", identify, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
type WorkspaceTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function presentWorkspaceRecord(a: Actor, m: NonNullable<ReturnType<typeof moduleByKey>>, r: typeof workflowRecords.$inferSelect) {
  const record = presentRecord(a, m, r);
  if (m.key !== "assessments" || !r.assigneeId) return record;
  const [assignee] = await db.select({ displayName: platformUsers.displayName }).from(platformUsers)
    .where(eq(platformUsers.id, r.assigneeId));
  return { ...record, assigneeName: assignee?.displayName ?? null };
}

async function assertUniqueZoneCode(tx: WorkspaceTx, farmId: string | null, data: Record<string, unknown>, excludeId?: string) {
  if (data.zoneCode === undefined) return;
  if (!farmId) throw new PlatformError(400, "Choose a farm before setting a zone code.");
  const code = String(data.zoneCode).trim().toUpperCase();
  const [duplicate] = await tx.select({ id: workflowRecords.id }).from(workflowRecords).where(and(
    eq(workflowRecords.module, "zones"), eq(workflowRecords.farmId, farmId),
    sql`lower(${workflowRecords.data}->>'zoneCode') = lower(${code})`,
    excludeId ? sql`${workflowRecords.id} <> ${excludeId}::uuid` : undefined,
  )).limit(1);
  if (duplicate) throw new PlatformError(409, "That zone code is already used on this farm.");
}

async function normalizeTreeZone(tx: WorkspaceTx, farmId: string | null, data: Record<string, unknown>) {
  if (data.zoneCode === undefined || data.zoneCode === "") return;
  if (!farmId) throw new PlatformError(400, "Choose a farm before assigning a tree zone.");
  const code = String(data.zoneCode).trim().toUpperCase();
  const [zone] = await tx.select().from(workflowRecords).where(and(
    eq(workflowRecords.module, "zones"), eq(workflowRecords.farmId, farmId), eq(workflowRecords.status, "approved"),
    sql`lower(${workflowRecords.data}->>'zoneCode') = lower(${code})`,
  )).limit(1);
  if (!zone) throw new PlatformError(409, "Choose a currently approved zone registered to this farm.");
  data.zoneCode = code;
  data.zone = zone.title;
}

async function hasCurrentIndependentApproval(tx: WorkspaceTx, record: typeof workflowRecords.$inferSelect, requiredRole?: string) {
  const events = await tx.select().from(auditEvents).where(and(
    eq(auditEvents.recordId, record.id), eq(auditEvents.module, record.module), eq(auditEvents.action, "transitioned"),
  ));
  for (const event of events) {
    if (event.actorId === record.createdBy || event.after?.status !== "approved" || event.after?.version !== record.version) continue;
    if (!requiredRole) return true;
    if (!event.actorId) continue;
    const grant = await tx.select({ id: roleGrants.id }).from(roleGrants).where(and(
      eq(roleGrants.userId, event.actorId), eq(roleGrants.role, requiredRole),
      or(eq(roleGrants.scope, "*"), record.farmId ? eq(roleGrants.scope, record.farmId) : undefined),
    )).limit(1);
    if (grant.length) return true;
  }
  return false;
}

async function validateRecommendationReferences(
  tx: WorkspaceTx,
  farmId: string | null,
  treeId: string | null,
  data: Record<string, unknown>,
  reviewer: Actor,
  requireAgronomist: boolean,
) {
  if (!farmId || !treeId) throw new PlatformError(409, "An approved recommendation must belong to a farm and tree.");
  if (requireAgronomist && !can(reviewer, ["agronomist"], farmId)) {
    throw new PlatformError(403, "Only a qualified agronomist can approve a care recommendation.");
  }
  const [assessment] = await tx.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, String(data.assessmentId ?? "")),
    eq(workflowRecords.module, "assessments"), eq(workflowRecords.status, "approved"),
    eq(workflowRecords.farmId, farmId), eq(workflowRecords.treeId, treeId),
  ));
  const observedAt = String(assessment?.data.observedAt ?? "");
  if (!assessment || !calendarDate(observedAt) || observedAt > businessDay() ||
      !await hasCurrentIndependentApproval(tx, assessment, "agronomist")) {
    throw new PlatformError(409, "Link a current, independently reviewed assessment for this exact farm and tree.");
  }
  const assessmentEvidence = await tx.select({ id: observationEvidence.id }).from(observationEvidence).where(and(
    eq(observationEvidence.observationId, assessment.id),
    eq(observationEvidence.status, "approved"),
    eq(observationEvidence.approvedVersion, assessment.version),
    sql`${observationEvidence.objectPath} IS NOT NULL AND ${observationEvidence.sha256} IS NOT NULL`,
  )).limit(1);
  if (!assessmentEvidence.length) {
    throw new PlatformError(409, "Care recommendations require an assessment with independently approved private photo evidence.");
  }
  const [product] = await tx.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, String(data.productId ?? "")),
    eq(workflowRecords.module, "products"), eq(workflowRecords.status, "approved"),
  ));
  const approvedCodes = typeof product?.data.approvedUseCodes === "string"
    ? product.data.approvedUseCodes.split(/[\n,;]+/).map(code => code.trim().toUpperCase()).filter(Boolean)
    : [];
  const requestedCode = String(data.approvedUseCode ?? "").trim().toUpperCase();
  if (!product || !requestedCode || !approvedCodes.includes(requestedCode) ||
      !await hasCurrentIndependentApproval(tx, product)) {
    throw new PlatformError(409, "Choose an independently approved product and an approved-use code from its current label.");
  }
  const safetyEvidence = await tx.select({ id: productSafetyEvidence.id }).from(productSafetyEvidence).where(and(
    eq(productSafetyEvidence.productId, product.id), eq(productSafetyEvidence.status, "approved"),
    eq(productSafetyEvidence.approvedVersion, product.version),
  )).limit(1);
  if (!safetyEvidence.length) throw new PlatformError(409, "The selected product has no current approved safety document.");
}
router.get("/v1/workspace/trees/records/:id/qr.svg", async (req, res): Promise<void> => {
  const a = actor(req), { id } = UpdateRecordParams.parse({ module: "trees", id: req.params.id });
  const [tree] = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, id), eq(workflowRecords.module, "trees"),
  ));
  if (!tree?.farmId || !can(a, ["administrator", "super-administrator", "farm-manager"], tree.farmId)) {
    throw new PlatformError(404, "Tree not found.");
  }
  requireMfa(a);
  if (!["approved", "available", "listed", "temporarily-unavailable", "suspended", "retired"].includes(tree.status)) {
    throw new PlatformError(409, "A permanent tree label is available after the tree identity has been approved.");
  }
  const treeCode = String(tree.data.treeCode ?? "").trim();
  if (!treeCode) throw new PlatformError(409, "Add a permanent tree ID before generating its label.");
  const url = `${qrOrigin(false)}/adopt/${encodeURIComponent(tree.id)}`;
  const svg = treeIdentityLabelMarkup(url, treeCode);
  await db.insert(auditEvents).values({
    actorId: a.id, action: "tree-identity-label-generated", module: "trees", recordId: tree.id,
    reason: "Generated permanent QR label linking to the public tree page.",
    before: null, after: { treeCode, publicPath: `/adopt/${tree.id}` },
  });
  res.status(200).type("image/svg+xml").setHeader("X-Content-Type-Options", "nosniff").send(svg);
});

router.get("/v1/workspace/modules", (req, res) => {
  const a = actor(req);
  res.json(ListWorkspaceModulesResponse.parse(modules.filter(m => a.grants.some(g => m.roles.includes(g.role))).map(m => ({
    key: m.key, title: m.title, description: m.description,
    canCreate: a.grants.some(g => m.createRoles.includes(g.role)), fields: m.fields, statuses: Object.keys(m.transitions),
  }))));
});
router.get("/v1/workspace/summary", async (req, res): Promise<void> => {
  const a = actor(req), accessible = modules.filter(m => a.grants.some(g => m.roles.includes(g.role)));
  const counts = await Promise.all(accessible.map(async m => {
    if (m.key === "harvest" || m.key === "batches") {
      const roles = m.key === "harvest"
        ? ["administrator", "super-administrator", "farm-manager", "agronomist", "harvest-operator"]
        : ["administrator", "super-administrator", "farm-manager", "farm-worker", "agronomist"];
      const ids = [...new Set(a.grants.filter(g => roles.includes(g.role) && g.scope !== "*").map(g => g.scope))];
      const scope = isAdmin(a) ? sql`true` : ids.length
        ? inArray(m.key === "harvest" ? harvestLots.farmId : inventoryBatches.farmId, ids)
        : sql`false`;
      const [row] = m.key === "harvest"
        ? await db.select({ n: count() }).from(harvestLots).where(scope)
        : await db.select({ n: count() }).from(inventoryBatches).where(scope);
      return { label: m.title, value: row?.n || 0 };
    }
    const [row] = await db.select({ n: count() }).from(workflowRecords).where(and(eq(workflowRecords.module, m.key), visibleScope(a, m)));
    return { label: m.title, value: row?.n || 0 };
  }));
  const recent = (await Promise.all(accessible.filter(m => !["harvest", "batches"].includes(m.key)).map(async m => {
    const rows = await db.select().from(workflowRecords).where(and(eq(workflowRecords.module, m.key), visibleScope(a, m))).orderBy(desc(workflowRecords.createdAt)).limit(3);
    return rows.map(r => presentRecord(a, m, r));
  }))).flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
  res.json(GetWorkspaceSummaryResponse.parse({ counts, recent }));
});
router.get("/v1/workspace/task-assignees", async (req, res): Promise<void> => {
  const a = actor(req), { farmId } = ListTaskAssigneesQueryParams.parse(req.query);
  if (!can(a, ["administrator", "super-administrator", "farm-manager"], farmId)) {
    throw new PlatformError(403, "Only authorized farm staff can view the worker roster.");
  }
  const [farm] = await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, farmId), eq(workflowRecords.module, "farms")));
  if (!farm || farm.status === "archived") throw new PlatformError(404, "Active farm not found.");
  const items = await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(roleGrants).innerJoin(platformUsers, eq(platformUsers.id, roleGrants.userId))
    .where(and(
      eq(roleGrants.role, "farm-worker"),
      or(eq(roleGrants.scope, farmId), eq(roleGrants.scope, "*")),
    )).orderBy(platformUsers.displayName, platformUsers.id);
  res.json(ListTaskAssigneesResponse.parse({ items }));
});
router.get("/v1/workspace/expert-assignees", async (req, res): Promise<void> => {
  const a = actor(req), { farmId } = ListExpertAssigneesQueryParams.parse(req.query);
  if (!can(a, ["administrator", "super-administrator", "farm-manager", "agronomist"], farmId)) {
    throw new PlatformError(403, "Only authorized farm staff can view the agronomist roster.");
  }
  const [farm] = await db.select().from(workflowRecords).where(and(eq(workflowRecords.id, farmId), eq(workflowRecords.module, "farms")));
  if (!farm || farm.status === "archived") throw new PlatformError(404, "Active farm not found.");
  const items = await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(roleGrants).innerJoin(platformUsers, eq(platformUsers.id, roleGrants.userId))
    .where(and(
      eq(roleGrants.role, "agronomist"),
      or(eq(roleGrants.scope, farmId), eq(roleGrants.scope, "*")),
    )).orderBy(platformUsers.displayName, platformUsers.id);
  res.json(ListExpertAssigneesResponse.parse({ items }));
});
router.get("/v1/workspace/:module/records", async (req, res): Promise<void> => {
  const { module } = ListRecordsParams.parse(req.params), query = ListRecordsQueryParams.parse(req.query);
  const a = actor(req), m = moduleByKey(module);
  if (!m || !a.grants.some(g => m.roles.includes(g.role))) throw new PlatformError(403, "You do not have access to this area.");
  if (query.mine && m.key !== "assessments") throw new PlatformError(400, "Assigned-to-me filtering is only available for assessments.");
  const page = query.page ?? 1, pageSize = 25;
  const where = and(eq(workflowRecords.module, m.key), visibleScope(a, m),
    query.search ? ilike(workflowRecords.title, `%${query.search.slice(0, 200)}%`) : undefined,
    query.status ? eq(workflowRecords.status, query.status) : undefined,
    query.mine ? eq(workflowRecords.assigneeId, a.id) : undefined);
  const [rows, total] = await Promise.all([
    db.select().from(workflowRecords).where(where).orderBy(desc(workflowRecords.createdAt)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(workflowRecords).where(where),
  ]);
  res.json(ListRecordsResponse.parse({ items: await Promise.all(rows.map(r => presentWorkspaceRecord(a, m, r))), total: total[0]?.n || 0, page, pageSize }));
});
router.post("/v1/workspace/:module/records", async (req, res): Promise<void> => {
  const { module } = ListRecordsParams.parse(req.params), body = CreateRecordBody.parse(req.body);
  const a = actor(req), m = moduleByKey(module);
  if (!m || !a.grants.some(g => m.createRoles.includes(g.role))) throw new PlatformError(403, "You cannot create records in this area.");
  if (m.key === "schemes") throw new PlatformError(409, "Use Customize schemes to create a versioned scheme draft.");
  if (m.key === "tickets") throw new PlatformError(409, "Use Support to open a case with a conversation and response targets.");
  if (m.key === "harvest") throw new PlatformError(409, "Use the measured harvest ledger to record, submit and independently review harvest lots.");
  if (m.key === "batches") throw new PlatformError(409, "Use the inventory ledger so every receipt, release, application and recall is recorded.");
  staffMutation(a, m);
  if (m.key === "tasks" && ["evidenceIds", "completionNotes"].some(key => Object.hasOwn(body.data, key))) {
    throw new PlatformError(409, "Task evidence and completion notes must use the upload, submission and independent review workflow.");
  }
  const data = validateData(m, body.data);
  if (m.key === "tickets" && data.resolution !== undefined) throw new PlatformError(400, "Resolution is reserved for the support workflow.");
  if (m.key === "privacy-requests" && data.kind === "grievance" && typeof data.relatedRequestId === "string") {
    const [related] = await db.select().from(workflowRecords).where(and(
      eq(workflowRecords.id, data.relatedRequestId), eq(workflowRecords.module, "privacy-requests"),
      eq(workflowRecords.customerId, a.id),
    ));
    if (!related || related.data.kind === "grievance") throw new PlatformError(404, "Related privacy request not found.");
  }
  const refs = await ensureReferences(a, m, data, body.farmId, body.treeId);
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421891)`);
    if (m.key === "zones") await assertUniqueZoneCode(tx, refs.farmId, data);
    if (m.key === "trees") await normalizeTreeZone(tx, refs.farmId, data);
    const [r] = await tx.insert(workflowRecords).values({ module: m.key, title: body.title, data, ...refs, status: m.initial,
      customerId: ["tickets", "privacy-requests"].includes(m.key) ? a.id : null, createdBy: a.id }).returning();
    await tx.insert(auditEvents).values({ actorId: a.id, action: "created", module: m.key, recordId: r!.id, reason: "Created a workflow draft", after: { version: 1, status: r!.status } });
    return r!;
  });
  res.status(201).json(CreateRecordResponse.parse(await presentWorkspaceRecord(a, m, row)));
});
router.patch("/v1/workspace/:module/records/:id", async (req, res): Promise<void> => {
  const { module, id } = UpdateRecordParams.parse(req.params), body = UpdateRecordBody.parse(req.body);
  const a = actor(req), m = moduleByKey(module);
  if (!m || !a.grants.some(g => m.roles.includes(g.role))) throw new PlatformError(403, "You cannot access this area.");
  if (m.key === "schemes") throw new PlatformError(409, "Use Customize schemes to edit drafts. Commercial approval is not available through this generic editor.");
  if (m.key === "tickets") throw new PlatformError(409, "Use Support to manage case status, replies and ownership.");
  if (m.key === "harvest") throw new PlatformError(409, "Use the measured harvest ledger so every correction remains in the audit history.");
  if (m.key === "batches") throw new PlatformError(409, "Use the inventory ledger to append a stock movement instead of rewriting a batch.");
  const changed = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421891)`);
    const [before] = await tx.select().from(workflowRecords).where(and(eq(workflowRecords.id, id), eq(workflowRecords.module, m.key), visibleScope(a, m))).for("update");
    if (!before) throw new PlatformError(404, "Record not found.");
    if (before.version !== body.version) throw new PlatformError(409, "This record changed. Reload before saving.");
    const isCustomerOnly = !a.grants.some(g => g.role !== "customer" && m.roles.includes(g.role) && (g.scope === "*" || g.scope === before.farmId));
    if (isCustomerOnly && (body.title !== undefined || body.data !== undefined || body.status !== "reopened" || m.key !== "tickets")) throw new PlatformError(403, "You may reopen your own resolved support case; staff approval is required for other changes.");
    if (m.key === "tasks" && body.data && !can(a, m.createRoles, before.farmId)) {
      throw new PlatformError(403, "Assigned workers can update task progress, but only farm staff can change task instructions or assignment.");
    }
    if (m.key === "tasks" && body.data && ["evidenceIds", "completionNotes"].some(key => Object.hasOwn(body.data!, key))) {
      throw new PlatformError(409, "Task evidence and completion notes must use the upload, submission and independent review workflow.");
    }
    if (m.key === "tasks" && before.status === "evidence-submitted" && (body.data || body.title !== undefined)) {
      throw new PlatformError(409, "Review submitted task evidence before editing task details.");
    }
    if (m.key === "tasks" && body.status && (
      before.status === "evidence-submitted" || ["evidence-submitted", "reviewed", "completed"].includes(body.status)
    )) {
      throw new PlatformError(409, "Evidence submission, review and completion must use the dedicated task evidence workflow.");
    }
    if (!isCustomerOnly) requireMfa(a);
    if (body.status && !allowedTransitions(a, m, before).includes(body.status)) throw new PlatformError(403, "This transition is not permitted for your role or requires independent review.");
    if ((body.data || body.title) && !recordStateIsEditable(m, before)) throw new PlatformError(409, "Submitted or approved records cannot be silently rewritten. Create a corrected draft.");
    const data = body.data ? validateData(m, { ...before.data, ...body.data }) : before.data;
    if (m.key === "privacy-requests" && data.relatedRequestId !== before.data.relatedRequestId) {
      throw new PlatformError(409, "A privacy grievance must keep its original request link.");
    }
    if (m.key === "notification-templates" && body.status === "published") {
      const [duplicate] = await tx.select({ id: workflowRecords.id }).from(workflowRecords).where(and(
        eq(workflowRecords.module, m.key), eq(workflowRecords.status, "published"),
        sql`${workflowRecords.data}->>'templateKey' = ${String(data.templateKey)}`,
        sql`${workflowRecords.id} <> ${before.id}::uuid`,
      )).limit(1);
      if (duplicate) throw new PlatformError(409, "A published template already exists for this notification event.");
    }
    if (m.key === "support-policies" && body.status === "published") {
      const [duplicate] = await tx.select({ id: workflowRecords.id }).from(workflowRecords).where(and(
        eq(workflowRecords.module, m.key), eq(workflowRecords.status, "published"),
        sql`${workflowRecords.id} <> ${before.id}::uuid`,
      )).limit(1);
      if (duplicate) throw new PlatformError(409, "A published support response policy already exists. Retire it before publishing another.");
    }
    // A farm or tree cannot be reassigned through a generic edit.
    if (data.farmId !== before.data.farmId || data.treeId !== before.data.treeId || data.treeCode !== before.data.treeCode) throw new PlatformError(409, "Identity and farm assignment are permanent. A separately approved reassignment is required.");
    if (m.key === "zones") await assertUniqueZoneCode(tx, before.farmId, data, before.id);
    if (m.key === "trees") await normalizeTreeZone(tx, before.farmId, data);
    const assignmentRefs = ["tasks", "assessments"].includes(m.key) && body.data
      ? await ensureReferences(a, m, data, before.farmId, before.treeId) : null;
    if (["updates", "assessments"].includes(m.key) && body.status === "submitted") {
      const evidence = await tx.select().from(observationEvidence).where(and(
        eq(observationEvidence.observationId, before.id),
        eq(observationEvidence.sourceVersion, before.version),
        sql`${observationEvidence.status} IN ('pending','ready')`,
      ));
      if (evidence.some(item => item.status === "pending") || !evidence.some(item =>
        item.status === "ready" && !!item.objectPath && !!item.sha256 && item.byteSize !== null,
      )) {
        throw new PlatformError(409, m.key === "assessments"
          ? "Attach at least one verified private assessment photo and finish all uploads before submitting this assessment."
          : "Attach at least one verified private field photo and finish all uploads before submitting this observation.");
      }
    }
    if (["updates", "assessments"].includes(m.key) && body.status === "approved") {
      const evidence = await tx.select().from(observationEvidence).where(and(
        eq(observationEvidence.observationId, before.id),
        eq(observationEvidence.sourceVersion, before.version - 1),
        sql`${observationEvidence.status} IN ('pending','ready')`,
      ));
      if (evidence.some(item => item.status === "pending") || !evidence.some(item =>
        item.status === "ready" && !!item.objectPath && !!item.sha256 && item.byteSize !== null,
      )) {
        throw new PlatformError(409, m.key === "assessments"
          ? "Independent approval requires a complete private photo from the submitted assessment version."
          : "Independent approval requires a complete private photo from the submitted observation version.");
      }
    }
    if (m.key === "products" && body.status === "submitted") {
      const evidence = await tx.select().from(productSafetyEvidence).where(and(
        eq(productSafetyEvidence.productId, before.id),
        eq(productSafetyEvidence.sourceVersion, before.version),
        sql`${productSafetyEvidence.status} IN ('pending','ready')`,
      ));
      if (evidence.some(item => item.status === "pending") || !evidence.some(item =>
        item.status === "ready" && !!item.objectPath && !!item.sha256 && item.byteSize !== null,
      )) {
        throw new PlatformError(409, "Attach at least one private safety-document PDF and finish all uploads before submitting this product.");
      }
    }
    if (m.key === "products" && body.status === "approved") {
      const evidence = await tx.select().from(productSafetyEvidence).where(and(
        eq(productSafetyEvidence.productId, before.id),
        eq(productSafetyEvidence.sourceVersion, before.version - 1),
        sql`${productSafetyEvidence.status} IN ('pending','ready')`,
      ));
      if (evidence.some(item => item.status === "pending") || !evidence.some(item =>
        item.status === "ready" && !!item.objectPath && !!item.sha256 && item.byteSize !== null,
      )) {
        throw new PlatformError(409, "Independent product approval requires a complete private safety document from the submitted version.");
      }
    }
    if (m.key === "assessments" && body.status === "approved" && !can(a, ["agronomist"], before.farmId)) {
      throw new PlatformError(403, "Only an agronomist can approve an assessment.");
    }
    if (m.key === "recommendations" && ["submitted", "approved"].includes(body.status ?? "")) {
      await validateRecommendationReferences(
        tx, before.farmId, before.treeId, data, a, body.status === "approved",
      );
    }
    if (body.status) await transitionGuard(m, before, body.status, data);
    const [after] = await tx.update(workflowRecords).set({
      data, title: body.title ?? before.title, status: body.status ?? before.status,
      ...(assignmentRefs ? { assigneeId: assignmentRefs.assigneeId } : {}),
      version: before.version + 1, updatedAt: new Date(),
    })
      .where(and(eq(workflowRecords.id, before.id), eq(workflowRecords.version, before.version))).returning();
    if (!after) throw new PlatformError(409, "Record changed; reload and retry.");
    await tx.insert(auditEvents).values({ actorId: a.id, action: body.status ? "transitioned" : "draft-updated", module: m.key, recordId: before.id, reason: body.reason,
      before: { title: before.title, status: before.status, version: before.version, data: before.data },
      after: { title: after.title, status: after.status, version: after.version, data: after.data } });
    if (["updates", "assessments"].includes(m.key) && body.status === "approved") {
      await tx.update(observationEvidence).set({
        status: "approved", approvedVersion: after!.version, reviewerId: a.id, reviewReason: body.reason, reviewedAt: new Date(),
      }).where(and(
        eq(observationEvidence.observationId, before.id),
        eq(observationEvidence.sourceVersion, before.version - 1),
        eq(observationEvidence.status, "ready"),
      ));
      if (after!.treeId) {
        const [tree] = await tx.select({ title: workflowRecords.title }).from(workflowRecords)
          .where(and(eq(workflowRecords.id, after!.treeId), eq(workflowRecords.module, "trees")));
        const adopters = await tx.select({
          id: adoptionOrders.id, customerId: adoptionOrders.customerId,
        }).from(adoptionOrders).where(and(eq(adoptionOrders.treeId, after!.treeId), eq(adoptionOrders.state, "active")));
        for (const order of adopters) {
          await notify(tx, {
            userId: order.customerId,
            eventKey: `tree-update:${after!.id}:v${after!.version}:adoption:${order.id}`,
            title: "A new update for your tree",
            body: `${tree?.title ?? "Your tree"} has a newly approved farm update: ${after!.title}. Open your Tree Passport to view it.`,
            titleTa: "உங்கள் மரத்திற்கு புதிய புதுப்பிப்பு",
            bodyTa: "உங்கள் மரத்திற்கான புதிய பண்ணை புதுப்பிப்பு ஒப்புதல் பெற்றுள்ளது. Tree Passport-இல் பார்க்கவும்.",
            href: `/portal/trees/${order.id}`, templateKey: "tree-update",
            variables: { treeName: tree?.title ?? "your tree", updateTitle: after!.title },
          });
        }
      }
    }
    if (m.key === "recommendations" && body.status === "approved" && Number(after!.data.pricePaise ?? 0) > 0 && after!.treeId) {
      const adopters = await tx.select({
        id: adoptionOrders.id, customerId: adoptionOrders.customerId,
      }).from(adoptionOrders).where(and(eq(adoptionOrders.treeId, after!.treeId), eq(adoptionOrders.state, "active")));
      for (const order of adopters) {
        await notify(tx, {
          userId: order.customerId,
          eventKey: `care-offer:${after!.id}:v${after!.version}:adoption:${order.id}`,
          title: "An optional care offer is available",
          body: "A qualified professional has shared an optional care offer for your tree. Review the safety details and terms before deciding.",
          titleTa: "விருப்பமான பராமரிப்பு பரிந்துரை கிடைக்கிறது",
          bodyTa: "உங்கள் மரத்திற்கான விருப்பமான பராமரிப்பு பரிந்துரையைத் தகுதியான நிபுணர் பகிர்ந்துள்ளார். முடிவு செய்வதற்கு முன் பாதுகாப்பு விவரங்களையும் நிபந்தனைகளையும் பார்க்கவும்.",
          href: "/portal/care", templateKey: "care-offer-available",
        });
      }
    }
    if (["updates", "assessments"].includes(m.key) && body.status === "rejected") {
      await tx.update(observationEvidence).set({
        status: "rejected", reviewerId: a.id, reviewReason: body.reason, reviewedAt: new Date(),
      }).where(and(
        eq(observationEvidence.observationId, before.id),
        eq(observationEvidence.sourceVersion, before.version - 1),
        eq(observationEvidence.status, "ready"),
      ));
    }
    if (m.key === "products" && body.status === "approved") {
      await tx.update(productSafetyEvidence).set({
        status: "approved", approvedVersion: after!.version, reviewerId: a.id, reviewReason: body.reason, reviewedAt: new Date(),
      }).where(and(
        eq(productSafetyEvidence.productId, before.id),
        eq(productSafetyEvidence.sourceVersion, before.version - 1),
        eq(productSafetyEvidence.status, "ready"),
      ));
    }
    if (m.key === "products" && body.status === "rejected") {
      await tx.update(productSafetyEvidence).set({
        status: "rejected", reviewerId: a.id, reviewReason: body.reason, reviewedAt: new Date(),
      }).where(and(
        eq(productSafetyEvidence.productId, before.id),
        eq(productSafetyEvidence.sourceVersion, before.version - 1),
        eq(productSafetyEvidence.status, "ready"),
      ));
    }
    return after;
  });
  res.json(UpdateRecordResponse.parse(await presentWorkspaceRecord(a, m, changed)));
});
export default router;
