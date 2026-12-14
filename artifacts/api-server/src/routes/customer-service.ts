import { Router, type IRouter } from "express";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import rateLimit from "express-rate-limit";
import sharp from "sharp";
import { and, eq, count, desc, ilike, inArray, isNull, sql } from "drizzle-orm";
import {
  db, workflowRecords, supportCases, supportMessages, supportAttachments, customerNotifications,
  roleGrants, auditEvents, harvestAllocations, giftHarvestAllocations, giftCertificates,
} from "@workspace/db";
import {
  ListSupportCasesQueryParams, ListSupportCasesResponse, CreateSupportCaseBody, CreateSupportCaseResponse,
  GetSupportCaseParams, GetSupportCaseResponse, UpdateSupportCaseBody, UpdateSupportCaseResponse,
  AddSupportMessageBody, AddSupportMessageResponse, ListNotificationsQueryParams, ListNotificationsResponse,
  ReadNotificationsBody, ReadNotificationsResponse,
  RequestSupportAttachmentUploadParams, RequestSupportAttachmentUploadBody, RequestSupportAttachmentUploadResponse,
  CompleteSupportAttachmentUploadParams, CompleteSupportAttachmentUploadResponse, GetSupportAttachmentFileParams,
} from "@workspace/api-zod";
import { identify, actor, requireMfa, PlatformError } from "../lib/platform/access";
import { supportStaff, caseDTO, caseTargets, currentSupportPolicy, findCase, caseTransitions } from "../lib/platform/support";
import { notify, notificationDTO } from "../lib/platform/notifications";
import { ObjectNotFoundError, ObjectStorageService, objectStorageClient } from "../lib/objectStorage";

const router: IRouter = Router();
const storage = new ObjectStorageService();
router.use(["/v1/support", "/v1/me/notifications"], identify, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.use("/v1/support/cases/:id/attachments/uploads", rateLimit({ windowMs: 60 * 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false }));
router.use("/v1/support/cases/:id/attachments/:attachmentId/complete", rateLimit({ windowMs: 60 * 60_000, limit: 40, standardHeaders: "draft-8", legacyHeaders: false }));

function attachmentDestination(ticketId: string, attachmentId: string) {
  const root = (process.env.PRIVATE_OBJECT_DIR || "").replace(/^\/+|\/+$/g, "");
  const [bucketName, ...directory] = root.split("/");
  if (!bucketName || !directory.length) throw new PlatformError(503, "Private attachment storage is not connected.");
  const suffix = `support-attachments/${ticketId}/${attachmentId}/${randomUUID()}.webp`;
  const objectPath = `/objects/${suffix}`;
  const file = objectStorageClient.bucket(bucketName).file([...directory, suffix].join("/"));
  return { objectPath, file };
}

function safeAttachmentName(value: string) {
  return value.replace(/[\u0000-\u001f\u007f/\\]/g, " ").trim().slice(0, 160) || "Support image";
}

function snapshotObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function snapshotText(value: unknown, key: string, fallback = "") {
  const text = snapshotObject(value)[key];
  return typeof text === "string" ? text : fallback;
}

async function resolveHarvestRemedy(a: ReturnType<typeof actor>, input: ReturnType<typeof CreateSupportCaseBody.parse>) {
  if (!input.allocationType && !input.allocationId && !input.requestedOutcome) return null;
  if (!input.allocationType || !input.allocationId) throw new PlatformError(400, "Choose a valid harvest allocation.");
  if (!["harvest", "delivery", "payment"].includes(input.category)) {
    throw new PlatformError(400, "A linked harvest review must use the harvest, delivery or payment topic.");
  }
  const requestedOutcome = input.requestedOutcome ?? "review-shortfall";
  if (input.allocationType === "adoption") {
    const [row] = await db.select().from(harvestAllocations).where(and(
      eq(harvestAllocations.id, input.allocationId), eq(harvestAllocations.customerId, a.id),
    ));
    if (!row) throw new PlatformError(404, "Harvest allocation not found.");
    const config = snapshotObject(snapshotObject(row.schemeSnapshot).configuration);
    return {
      allocationType: "adoption" as const, allocationId: row.id, requestedOutcome,
      schemeName: snapshotText(row.schemeSnapshot, "name", "Adoption plan"),
      schemeVersion: Number(snapshotObject(row.schemeSnapshot).version ?? 1),
      treeName: snapshotText(row.harvestSnapshot, "treeName", "Your tree"),
      treeCode: snapshotText(row.harvestSnapshot, "treeCode"),
      lotCode: snapshotText(row.harvestSnapshot, "lotCode"),
      season: row.season, allocatedGrams: row.allocatedGrams, entitlementGrams: row.entitlementGrams,
      policySnapshot: {
        shortfallPolicy: typeof config.shortfallPolicy === "string" ? config.shortfallPolicy : "",
        cancellationPolicy: typeof config.cancellationPolicy === "string" ? config.cancellationPolicy : "",
      },
    };
  }
  const [result] = await db.select({ allocation: giftHarvestAllocations }).from(giftHarvestAllocations)
    .innerJoin(giftCertificates, eq(giftCertificates.id, giftHarvestAllocations.giftCertificateId))
    .where(and(eq(giftHarvestAllocations.id, input.allocationId), eq(giftCertificates.claimedBy, a.id)));
  if (!result) throw new PlatformError(404, "Claimed gift harvest allocation not found.");
  const row = result.allocation, config = snapshotObject(snapshotObject(row.schemeSnapshot).configuration);
  return {
    allocationType: "gift" as const, allocationId: row.id, requestedOutcome,
    schemeName: snapshotText(row.schemeSnapshot, "name", "Gift scheme"),
    schemeVersion: Number(snapshotObject(row.schemeSnapshot).version ?? 1),
    treeName: snapshotText(row.harvestSnapshot, "treeName", "Your tree"),
    treeCode: snapshotText(row.harvestSnapshot, "treeCode"),
    lotCode: snapshotText(row.harvestSnapshot, "lotCode"),
    season: row.season, allocatedGrams: row.allocatedGrams, entitlementGrams: row.entitlementGrams,
    policySnapshot: { shortfallPolicy: typeof config.shortfallPolicy === "string" ? config.shortfallPolicy : "" },
  };
}

router.get("/v1/support/cases", async (req, res): Promise<void> => {
  const a = actor(req), q = ListSupportCasesQueryParams.parse(req.query), page = q.page ?? 1, pageSize = 20;
  if (q.view === "queue" && !supportStaff(a)) throw new PlatformError(403, "Global support access is required.");
  const where = and(eq(workflowRecords.module, "tickets"), q.view === "queue" ? undefined : eq(workflowRecords.customerId, a.id),
    q.status ? eq(workflowRecords.status, q.status) : undefined, q.search ? ilike(workflowRecords.title, `%${q.search}%`) : undefined);
  const [rows, [total]] = await Promise.all([
    db.select().from(workflowRecords).where(where).orderBy(desc(workflowRecords.updatedAt), desc(workflowRecords.id)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(workflowRecords).where(where),
  ]);
  res.json(ListSupportCasesResponse.parse({ items: await Promise.all(rows.map(r => caseDTO(a, r, false))), total: total?.n ?? 0, page, pageSize, staff: supportStaff(a) }));
});
router.post("/v1/support/cases", async (req, res): Promise<void> => {
  const a = actor(req), input = CreateSupportCaseBody.parse(req.body);
  if (!input.title.trim() || input.description.trim().length < 10) throw new PlatformError(400, "Enter a subject and describe the issue.");
  const harvestRemedy = await resolveHarvestRemedy(a, input);
  const result = await db.transaction(async tx => {
    // Serialization makes repeated requests return one case and one acknowledgment.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.requestId}, 0))`);
    const [existing] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, input.requestId));
    if (existing) {
      if (existing.module !== "tickets" || existing.customerId !== a.id || existing.title !== input.title ||
        existing.data.category !== input.category || existing.data.severity !== input.severity || existing.data.description !== input.description ||
        !isDeepStrictEqual(existing.data.harvestRemedy ?? null, harvestRemedy))
        throw new PlatformError(409, "This request ID was used for different content. Start a new request.");
      return existing;
    }
    const policy = await currentSupportPolicy(tx);
    const [r] = await tx.insert(workflowRecords).values({ id: input.requestId, module: "tickets",
      title: input.title, status: "open", customerId: a.id, createdBy: a.id,
      data: { category: input.category, severity: input.severity, description: input.description,
        ...(policy ? { supportPolicySnapshot: policy } : {}),
        ...(harvestRemedy ? { harvestRemedy } : {}) } }).returning();
    await tx.insert(supportCases).values(caseTargets(r!));
    await tx.insert(auditEvents).values({ actorId: a.id, action: "support-opened", module: "tickets", recordId: r!.id, reason: "Customer opened a support case", after: {
      status: "open", severity: input.severity, ...(harvestRemedy ? { allocationType: harvestRemedy.allocationType, allocationId: harvestRemedy.allocationId } : {}),
    } });
    await notify(tx, { userId: a.id, eventKey: `support:${r!.id}:opened`, title: "Support case received",
      body: `We have recorded your case: ${r!.title}`, titleTa: "உதவி கோரிக்கை பெறப்பட்டது",
      bodyTa: `உங்கள் கோரிக்கை பதிவு செய்யப்பட்டது: ${r!.title}`, href: `/portal/support?case=${r!.id}`,
      templateKey: "support-opened", variables: { caseTitle: r!.title } });
    return r!;
  });
  res.status(201).json(CreateSupportCaseResponse.parse(await caseDTO(a, result)));
});
router.get("/v1/support/cases/:id", async (req, res): Promise<void> => {
  const { id } = GetSupportCaseParams.parse(req.params), a = actor(req);
  res.json(GetSupportCaseResponse.parse(await caseDTO(a, await findCase(a, id))));
});
router.post("/v1/support/cases/:id/attachments/uploads", async (req, res): Promise<void> => {
  const { id } = RequestSupportAttachmentUploadParams.parse(req.params);
  const input = RequestSupportAttachmentUploadBody.parse(req.body), a = actor(req), r = await findCase(a, id);
  const staffAction = supportStaff(a) && (r.customerId !== a.id || input.audience === "internal");
  if (staffAction) requireMfa(a);
  if (!staffAction && input.audience === "internal") throw new PlatformError(403, "Internal attachments are reserved for support staff.");
  const name = safeAttachmentName(input.name);
  let uploadUrl: string, sourcePath: string;
  try {
    uploadUrl = await storage.getObjectEntityUploadURL();
    sourcePath = storage.normalizeObjectEntityPath(uploadUrl);
  } catch {
    throw new PlatformError(503, "Private attachment storage is temporarily unavailable.");
  }
  if (!/^\/objects\/uploads\/[a-f0-9-]+$/i.test(sourcePath)) {
    throw new PlatformError(503, "Private attachment storage returned an invalid upload location.");
  }
  const row = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${id}:${a.id}:support-attachment`}, 0))`);
    const [active] = await tx.select({ total: count() }).from(supportAttachments).where(and(
      eq(supportAttachments.ticketId, id), eq(supportAttachments.authorId, a.id),
      inArray(supportAttachments.status, ["pending", "ready"]),
    ));
    if (Number(active?.total ?? 0) >= 5) throw new PlatformError(409, "Finish or discard an existing attachment before adding another.");
    const [created] = await tx.insert(supportAttachments).values({
      ticketId: id, authorId: a.id, audience: input.audience, name, sourcePath,
      originalContentType: input.contentType, originalByteSize: input.size,
    }).returning();
    if (!created) throw new PlatformError(503, "Could not register the private attachment.");
    await tx.insert(auditEvents).values({
      actorId: a.id, module: "tickets", recordId: id, action: "support-attachment-upload-requested",
      reason: "Requested a private support image upload.", after: { attachmentId: created.id, audience: input.audience, size: input.size },
    });
    return created;
  });
  res.status(201).json(RequestSupportAttachmentUploadResponse.parse({ id: row.id, uploadUrl }));
});
router.post("/v1/support/cases/:id/attachments/:attachmentId/complete", async (req, res): Promise<void> => {
  const { id, attachmentId } = CompleteSupportAttachmentUploadParams.parse(req.params), a = actor(req);
  const r = await findCase(a, id);
  const [row] = await db.select().from(supportAttachments).where(and(
    eq(supportAttachments.id, attachmentId), eq(supportAttachments.ticketId, id),
  ));
  if (!row || row.authorId !== a.id) throw new PlatformError(404, "Support attachment upload not found.");
  const staffAction = supportStaff(a) && (r.customerId !== a.id || row.audience === "internal");
  if (staffAction) requireMfa(a);
  if (!staffAction && row.audience === "internal") throw new PlatformError(403, "Internal attachments are reserved for support staff.");
  if (row.status === "ready" || row.status === "attached") {
    res.json(CompleteSupportAttachmentUploadResponse.parse({
      id: row.id, name: row.name, url: `/api/v1/support/cases/${id}/attachments/${row.id}/file`,
    }));
    return;
  }
  if (row.status !== "pending") throw new PlatformError(409, "This attachment upload is no longer editable.");
  if (Date.now() - row.createdAt.getTime() > 30 * 60_000) {
    await db.update(supportAttachments).set({ status: "expired" }).where(and(
      eq(supportAttachments.id, row.id), eq(supportAttachments.status, "pending"),
    ));
    await storage.getObjectEntityFile(row.sourcePath).then(file => file.delete({ ignoreNotFound: true })).catch(() => undefined);
    throw new PlatformError(409, "This upload expired. Choose the image again.");
  }
  let clean: Buffer;
  try {
    const source = await storage.getObjectEntityFile(row.sourcePath);
    const [metadata] = await source.getMetadata();
    if (Number(metadata.size) !== row.originalByteSize || Number(metadata.size) > 8_388_608 ||
      metadata.contentType !== row.originalContentType) throw new Error("Upload metadata does not match");
    const [bytes] = await source.download();
    const decoder = sharp(bytes, { limitInputPixels: 36_000_000, failOn: "error" });
    const header = await decoder.metadata();
    const expectedContentType = header.format === "jpeg" ? "image/jpeg"
      : header.format === "png" ? "image/png" : header.format === "webp" ? "image/webp" : "";
    if (!expectedContentType || expectedContentType !== row.originalContentType ||
      !header.width || !header.height || header.width * header.height > 36_000_000) throw new Error("Unsupported image");
    clean = await decoder.rotate().resize({ width: 2200, height: 2200, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer();
    if (clean.length > 8_388_608) throw new Error("Processed image exceeds size limit");
  } catch {
    await db.update(supportAttachments).set({ status: "rejected" }).where(and(
      eq(supportAttachments.id, row.id), eq(supportAttachments.status, "pending"),
    ));
    await storage.getObjectEntityFile(row.sourcePath).then(file => file.delete({ ignoreNotFound: true })).catch(() => undefined);
    throw new PlatformError(400, "Use a valid JPEG, PNG or WebP image up to 8 MB.");
  }
  const destination = attachmentDestination(id, attachmentId);
  try {
    await destination.file.save(clean, {
      resumable: false,
      metadata: { contentType: "image/webp", cacheControl: "private,no-store" },
      preconditionOpts: { ifGenerationMatch: 0 },
    });
  } catch {
    throw new PlatformError(503, "We could not store the sanitized image. Please retry.");
  }
  const [ready] = await db.update(supportAttachments).set({
    status: "ready", objectPath: destination.objectPath, byteSize: clean.length,
  }).where(and(eq(supportAttachments.id, attachmentId), eq(supportAttachments.status, "pending"))).returning();
  await storage.getObjectEntityFile(row.sourcePath).then(file => file.delete({ ignoreNotFound: true })).catch(() => undefined);
  if (!ready) {
    await destination.file.delete({ ignoreNotFound: true }).catch(() => undefined);
    const [current] = await db.select().from(supportAttachments).where(eq(supportAttachments.id, attachmentId));
    if (current?.status === "ready" || current?.status === "attached") {
      res.json(CompleteSupportAttachmentUploadResponse.parse({
        id: current.id, name: current.name, url: `/api/v1/support/cases/${id}/attachments/${current.id}/file`,
      }));
      return;
    }
    throw new PlatformError(409, "This attachment changed while being processed.");
  }
  await db.insert(auditEvents).values({
    actorId: a.id, module: "tickets", recordId: id, action: "support-attachment-upload-completed",
    reason: "Validated and sanitized a private support image.", after: { attachmentId, size: clean.length },
  });
  res.json(CompleteSupportAttachmentUploadResponse.parse({
    id: ready.id, name: ready.name, url: `/api/v1/support/cases/${id}/attachments/${ready.id}/file`,
  }));
});
router.get("/v1/support/cases/:id/attachments/:attachmentId/file", async (req, res): Promise<void> => {
  const { id, attachmentId } = GetSupportAttachmentFileParams.parse(req.params), a = actor(req);
  await findCase(a, id);
  const [attachment] = await db.select().from(supportAttachments).where(and(
    eq(supportAttachments.id, attachmentId), eq(supportAttachments.ticketId, id),
    eq(supportAttachments.status, "attached"),
  ));
  if (!attachment || (!supportStaff(a) && attachment.audience !== "customer")) throw new PlatformError(404, "Support attachment not found.");
  if (!attachment.objectPath) throw new PlatformError(404, "Support attachment not found.");
  let file;
  try { file = await storage.getObjectEntityFile(attachment.objectPath); }
  catch (error) {
    if (error instanceof ObjectNotFoundError) throw new PlatformError(404, "Support attachment not found.");
    throw new PlatformError(503, "Private attachment storage is temporarily unavailable.");
  }
  res.setHeader("Content-Type", "image/webp");
  res.setHeader("Content-Length", String(attachment.byteSize ?? 0));
  res.setHeader("Content-Disposition", 'inline; filename="support-image.webp"');
  res.setHeader("X-Content-Type-Options", "nosniff");
  file.createReadStream().on("error", () => res.destroy()).pipe(res);
});
router.post("/v1/support/cases/:id/messages", async (req, res): Promise<void> => {
  const { id } = GetSupportCaseParams.parse(req.params), a = actor(req), input = AddSupportMessageBody.parse(req.body);
  const existingCase = await findCase(a, id);
  const staff = supportStaff(a) && (existingCase.customerId !== a.id || input.audience === "internal");
  if (staff) requireMfa(a);
  if (!staff && input.audience === "internal") throw new PlatformError(403, "Internal notes are reserved for support staff.");
  if (!input.body.trim()) throw new PlatformError(400, "Message cannot be blank.");
  const attachmentIds = input.attachmentIds ?? [];
  if (new Set(attachmentIds).size !== attachmentIds.length) throw new PlatformError(400, "Remove duplicate attachments before sending.");
  await db.transaction(async tx => {
    const [r] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, id)).for("update");
    if (!r) throw new PlatformError(404, "Support case not found.");
    const [existing] = await tx.select().from(supportMessages).where(and(eq(supportMessages.ticketId, id), eq(supportMessages.authorId, a.id), eq(supportMessages.requestId, input.requestId)));
    if (existing) {
      if (existing.body !== input.body || existing.audience !== input.audience) throw new PlatformError(409, "This request ID belongs to another message.");
      const linked = await tx.select({ id: supportAttachments.id }).from(supportAttachments).where(eq(supportAttachments.messageId, existing.id));
      if (linked.map(item => item.id).sort().join(",") !== [...attachmentIds].sort().join(",")) {
        throw new PlatformError(409, "This request ID belongs to another message attachment set.");
      }
      return;
    }
    if (r.status === "closed") throw new PlatformError(409, "Reopen the case before adding a message.");
    const attachments = attachmentIds.length ? await tx.select().from(supportAttachments)
      .where(and(inArray(supportAttachments.id, attachmentIds), eq(supportAttachments.ticketId, id))).for("update") : [];
    if (attachments.length !== attachmentIds.length || attachments.some(item =>
      item.authorId !== a.id || item.status !== "ready" || item.messageId !== null || item.audience !== input.audience || !item.objectPath,
    )) throw new PlatformError(409, "Attach only your completed private images with the same message visibility.");
    const [m] = await tx.insert(supportMessages).values({ ticketId: id, authorId: a.id, authorName: staff ? "Pick My Tree support" : a.displayName,
      audience: input.audience, body: input.body, requestId: input.requestId }).returning();
    if (attachmentIds.length) await tx.update(supportAttachments).set({
      status: "attached", messageId: m!.id, attachedAt: new Date(),
    }).where(inArray(supportAttachments.id, attachmentIds));
    await tx.insert(supportCases).values(caseTargets(r)).onConflictDoNothing();
    if (staff && input.audience === "customer") {
      await tx.update(supportCases).set({ firstResponseAt: new Date() }).where(and(eq(supportCases.ticketId, id), isNull(supportCases.firstResponseAt)));
      if (r.customerId) await notify(tx, { userId: r.customerId, eventKey: `support:reply:${m!.id}`,
        title: "A reply to your support case", body: `Open your case to read the response: ${r.title}`,
        titleTa: "உங்கள் கோரிக்கைக்குப் பதில் வந்துள்ளது", bodyTa: `பதிலைப் படிக்க உங்கள் கோரிக்கையைத் திறக்கவும்: ${r.title}`, href: `/portal/support?case=${id}`,
        templateKey: "support-reply", variables: { caseTitle: r.title } });
    }
    await tx.update(workflowRecords).set({ updatedAt: new Date() }).where(eq(workflowRecords.id, id));
    // Never copy message content into the general audit feed.
    await tx.insert(auditEvents).values({ actorId: a.id, module: "tickets", recordId: id, action: "support-message-added",
      reason: input.audience === "internal" ? "Added an internal note" : "Added a case reply",
      after: { messageId: m!.id, audience: input.audience, attachmentCount: attachments.length } });
  });
  res.status(201).json(AddSupportMessageResponse.parse(await caseDTO(a, await findCase(a, id))));
});
router.patch("/v1/support/cases/:id", async (req, res): Promise<void> => {
  const { id } = GetSupportCaseParams.parse(req.params), a = actor(req), input = UpdateSupportCaseBody.parse(req.body);
  const existingCase = await findCase(a, id);
  const customerAction = existingCase.customerId === a.id && (input.rating !== undefined || input.feedback !== undefined ||
    (input.status === "reopened" && input.ownerId === undefined && input.resolution === undefined));
  const staff = supportStaff(a) && !customerAction;
  const keys = Object.keys(input).filter(k => !["version", "reason"].includes(k));
  if (!keys.length) throw new PlatformError(400, "Choose a case change.");
  if (staff) requireMfa(a);
  if (!staff && (input.ownerId !== undefined || input.resolution !== undefined || (input.status && input.status !== "reopened")))
    throw new PlatformError(403, "Customers can reopen a case or provide satisfaction feedback.");
  await db.transaction(async tx => {
    const [r] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, id)).for("update");
    if (!r) throw new PlatformError(404, "Support case not found.");
    if (r.version !== input.version) throw new PlatformError(409, "This case changed. Refresh and try again.");
    if (input.rating !== undefined || input.feedback !== undefined) {
      if (r.customerId !== a.id || !["resolved", "closed"].includes(r.status)) throw new PlatformError(403, "Only the customer may rate their resolved case.");
      if (input.rating === undefined) throw new PlatformError(400, "Choose a satisfaction rating.");
      if (input.status || input.ownerId !== undefined || input.resolution !== undefined) throw new PlatformError(400, "Submit feedback separately from other changes.");
    }
    if (input.status && !(caseTransitions[r.status] ?? []).includes(input.status)) throw new PlatformError(409, "That case transition is not available.");
    if (input.status === "resolved" && (!input.resolution || input.resolution.trim().length < 10)) throw new PlatformError(400, "Describe the resolution before resolving this case.");
    if (input.resolution !== undefined && input.status !== "resolved") throw new PlatformError(400, "Resolution is recorded only when resolving a case.");
    if (input.ownerId) {
      const grants = await tx.select().from(roleGrants).where(eq(roleGrants.userId, input.ownerId));
      if (!grants.some(g => ["support", "administrator", "super-administrator"].includes(g.role) && g.scope === "*"))
        throw new PlatformError(400, "Assign an active global support team member.");
    }
    await tx.insert(supportCases).values(caseTargets(r)).onConflictDoNothing();
    if (input.status === "resolved") await tx.update(supportCases).set({ resolvedAt: new Date() }).where(eq(supportCases.ticketId, id));
    if (input.status === "reopened") {
      const targets = caseTargets({ ...r, createdAt: new Date() });
      await tx.update(supportCases).set({ resolvedAt: null, rating: null, feedback: null, firstResponseAt: null,
        responseDueAt: targets.responseDueAt, resolutionDueAt: targets.resolutionDueAt }).where(eq(supportCases.ticketId, id));
    }
    if (input.rating !== undefined) await tx.update(supportCases).set({ rating: input.rating, feedback: input.feedback ?? null }).where(eq(supportCases.ticketId, id));
    const data = input.resolution ? { ...r.data, resolution: input.resolution } : r.data;
    await tx.update(workflowRecords).set({ data, status: input.status ?? r.status,
      assigneeId: input.ownerId !== undefined ? input.ownerId : r.assigneeId, version: r.version + 1, updatedAt: new Date() }).where(eq(workflowRecords.id, id));
    await tx.insert(auditEvents).values({ actorId: a.id, action: "support-case-changed", module: "tickets", recordId: id, reason: input.reason,
      before: { status: r.status, ownerId: r.assigneeId, version: r.version },
      after: { status: input.status ?? r.status, ownerId: input.ownerId !== undefined ? input.ownerId : r.assigneeId, version: r.version + 1, rating: input.rating } });
    if (input.status && r.customerId) await notify(tx, { userId: r.customerId, eventKey: `support:${id}:v${r.version + 1}`,
      title: "Support case updated", body: `${r.title}: ${input.status}`, titleTa: "உதவி கோரிக்கை புதுப்பிக்கப்பட்டது",
      bodyTa: `உங்கள் கோரிக்கையின் நிலை புதுப்பிக்கப்பட்டுள்ளது: ${r.title}`, href: `/portal/support?case=${id}`,
      templateKey: "support-status", variables: { caseTitle: r.title, caseStatus: input.status } });
  });
  res.json(UpdateSupportCaseResponse.parse(await caseDTO(a, await findCase(a, id))));
});
router.get("/v1/me/notifications", async (req, res): Promise<void> => {
  const a = actor(req), q = ListNotificationsQueryParams.parse(req.query), page = q.page ?? 1, pageSize = 25;
  const own = eq(customerNotifications.userId, a.id);
  const [rows, [total], [unread]] = await Promise.all([
    db.select().from(customerNotifications).where(own).orderBy(desc(customerNotifications.createdAt), desc(customerNotifications.id)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(customerNotifications).where(own),
    db.select({ n: count() }).from(customerNotifications).where(and(own, isNull(customerNotifications.readAt))),
  ]);
  res.json(ListNotificationsResponse.parse({ items: rows.map(n => notificationDTO(n, a.profile.language)), total: total?.n ?? 0, unread: unread?.n ?? 0, page, pageSize }));
});
router.post("/v1/me/notifications/read", async (req, res): Promise<void> => {
  const a = actor(req), { ids } = ReadNotificationsBody.parse(req.body);
  await db.update(customerNotifications).set({ readAt: new Date() }).where(and(eq(customerNotifications.userId, a.id), inArray(customerNotifications.id, ids), isNull(customerNotifications.readAt)));
  res.json(ReadNotificationsResponse.parse({ id: a.id, message: "Selected notifications marked as read." }));
});
export default router;
