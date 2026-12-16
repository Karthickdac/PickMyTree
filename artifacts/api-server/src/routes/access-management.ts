import { Router, type IRouter } from "express";
import { and, eq, count, desc, ilike, inArray, sql } from "drizzle-orm";
import { db, platformUsers, roleGrants, auditEvents, workflowRecords } from "@workspace/db";
import {
  ListAccessUsersQueryParams, ListAccessUsersResponse, ChangeAccessGrantBody, ChangeAccessGrantResponse,
  ListAccessAuditQueryParams, ListAccessAuditResponse, ListAccessReviewQueryParams, ListAccessReviewResponse,
  ReviewAccessGrantBody, ReviewAccessGrantResponse,
} from "@workspace/api-zod";
import { identify, actor, isAdmin, can, requireMfa, PlatformError } from "../lib/platform/access";

const router: IRouter = Router();
router.use("/v1/administration", identify, (req, res, next) => {
  if (!isAdmin(actor(req))) throw new PlatformError(403, "Global administrator access is required.");
  res.setHeader("Cache-Control", "no-store"); next();
});
router.get("/v1/administration/users", async (req, res): Promise<void> => {
  const a = actor(req), q = ListAccessUsersQueryParams.parse(req.query), page = q.page ?? 1, pageSize = 25;
  const where = q.search ? ilike(platformUsers.displayName, `%${q.search}%`) : undefined;
  const [users, [total]] = await Promise.all([
    db.select({ id: platformUsers.id, displayName: platformUsers.displayName }).from(platformUsers).where(where).orderBy(desc(platformUsers.createdAt), desc(platformUsers.id)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(platformUsers).where(where),
  ]);
  const grants = users.length ? await db.select().from(roleGrants).where(inArray(roleGrants.userId, users.map(u => u.id))) : [];
  res.json(ListAccessUsersResponse.parse({ items: users.map(u => ({ ...u, grants: grants.filter(g => g.userId === u.id).map(g => ({ id: g.id, role: g.role, scope: g.scope })) })),
    total: total?.n ?? 0, page, pageSize, canManage: can(a, ["super-administrator"]) }));
});
router.post("/v1/administration/grants", async (req, res): Promise<void> => {
  const a = actor(req), input = ChangeAccessGrantBody.parse(req.body);
  requireMfa(a);
  if (!can(a, ["super-administrator"])) throw new PlatformError(403, "Only a Super Admin can change staff permissions.");
  if (input.userId === a.id) throw new PlatformError(409, "You cannot change your own permissions.");
  if (input.reason.trim().length < 10) throw new PlatformError(400, "Record a meaningful reason for the access change.");
  await db.transaction(async tx => {
    // Serialize role changes and recheck authority so a revoked session cannot grant access.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421892)`);
    const [authority] = await tx.select().from(roleGrants).where(and(eq(roleGrants.userId, a.id), eq(roleGrants.role, "super-administrator"), eq(roleGrants.scope, "*")));
    if (!authority) throw new PlatformError(403, "Your access changed. Sign in again.");
    const [person] = await tx.select({ id: platformUsers.id }).from(platformUsers).where(eq(platformUsers.id, input.userId));
    if (!person) throw new PlatformError(404, "Ask the user to sign in with mobile OTP before assigning access.");
    const globalOnly = ["super-administrator", "support", "finance", "content-manager", "office-staff"].includes(input.role);
    if (globalOnly && input.scope !== "*") throw new PlatformError(400, "This role requires global scope (*).");
    if (input.scope !== "*") {
      if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(input.scope)) throw new PlatformError(400, "Choose * or an existing farm ID.");
      const [farm] = await tx.select({ id: workflowRecords.id }).from(workflowRecords).where(and(eq(workflowRecords.id, input.scope), eq(workflowRecords.module, "farms")));
      if (!farm) throw new PlatformError(400, "The selected farm does not exist.");
    }
    const where = and(eq(roleGrants.userId, input.userId), eq(roleGrants.role, input.role), eq(roleGrants.scope, input.scope));
    const [existing] = await tx.select().from(roleGrants).where(where);
    if (input.action === "grant" && existing || input.action === "revoke" && !existing) return;
    if (input.action === "revoke") {
      if (input.role === "super-administrator") {
        const [owner] = await tx.select({ id: auditEvents.id }).from(auditEvents).where(and(eq(auditEvents.action, "owner-access-granted"), eq(auditEvents.actorId, input.userId))).limit(1);
        if (owner) throw new PlatformError(409, "The configured platform owner's access cannot be removed here.");
      }
      await tx.delete(roleGrants).where(where);
    } else {
      await tx.insert(roleGrants).values({ userId: input.userId, role: input.role, scope: input.scope, grantedBy: a.id, reason: input.reason });
    }
    await tx.insert(auditEvents).values({ actorId: a.id, module: "access", recordId: input.userId,
      action: input.action === "grant" ? "staff-access-granted" : "staff-access-revoked", reason: input.reason,
      before: input.action === "revoke" ? { role: input.role, scope: input.scope } : null,
      after: { role: input.role, scope: input.scope, action: input.action } });
  });
  res.json(ChangeAccessGrantResponse.parse({ id: input.userId, message: input.action === "grant" ? "Staff access granted." : "Staff access revoked." }));
});
router.get("/v1/administration/access-review", async (req, res): Promise<void> => {
  const a = actor(req), q = ListAccessReviewQueryParams.parse(req.query), page = q.page ?? 1, pageSize = 25;
  requireMfa(a);
  if (!can(a, ["super-administrator"])) throw new PlatformError(403, "Only a Super Admin can review staff access.");
  const [rows, [total]] = await Promise.all([
    db.select({
      grant: roleGrants, displayName: platformUsers.displayName,
    }).from(roleGrants).innerJoin(platformUsers, eq(platformUsers.id, roleGrants.userId))
      .orderBy(desc(roleGrants.createdAt), desc(roleGrants.id)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(roleGrants),
  ]);
  const reviews = rows.length ? await db.select().from(auditEvents).where(and(
    eq(auditEvents.module, "access"), eq(auditEvents.action, "staff-access-reviewed"),
    inArray(auditEvents.recordId, rows.map(row => row.grant.id)),
  )).orderBy(desc(auditEvents.createdAt), desc(auditEvents.id)) : [];
  const reviewers = [...new Set(reviews.map(review => review.actorId).filter((id): id is string => !!id))];
  const people = reviewers.length ? await db.select({ id: platformUsers.id, displayName: platformUsers.displayName })
    .from(platformUsers).where(inArray(platformUsers.id, reviewers)) : [];
  const reviewerNames = new Map(people.map(person => [person.id, person.displayName]));
  const latest = new Map<string, typeof reviews[number]>();
  for (const review of reviews) if (review.recordId && !latest.has(review.recordId)) latest.set(review.recordId, review);
  res.json(ListAccessReviewResponse.parse({
    items: rows.map(({ grant, displayName }) => {
      const review = latest.get(grant.id);
      const decision = review?.after?.decision;
      return {
        grantId: grant.id, userId: grant.userId, displayName, role: grant.role, scope: grant.scope,
        grantedAt: grant.createdAt.toISOString(), grantReason: grant.reason,
        reviewedAt: review?.createdAt.toISOString() ?? null,
        reviewerName: review?.actorId ? reviewerNames.get(review.actorId) ?? null : null,
        decision: decision === "keep" || decision === "revoke" ? decision : null,
        reviewReason: review?.reason ?? null,
      };
    }),
    total: Number(total?.n ?? 0), page, pageSize,
  }));
});
router.post("/v1/administration/access-review", async (req, res): Promise<void> => {
  const a = actor(req), input = ReviewAccessGrantBody.parse(req.body);
  requireMfa(a);
  if (!can(a, ["super-administrator"])) throw new PlatformError(403, "Only a Super Admin can review staff access.");
  if (input.reason.trim().length < 10) throw new PlatformError(400, "Record a meaningful access-review reason.");
  await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73421892)`);
    const [authority] = await tx.select().from(roleGrants).where(and(
      eq(roleGrants.userId, a.id), eq(roleGrants.role, "super-administrator"), eq(roleGrants.scope, "*"),
    ));
    if (!authority) throw new PlatformError(403, "Your access changed. Sign in again.");
    const [grant] = await tx.select().from(roleGrants).where(eq(roleGrants.id, input.grantId)).for("update");
    if (!grant) throw new PlatformError(404, "This staff grant is no longer active.");
    if (grant.userId === a.id) throw new PlatformError(409, "You cannot review your own staff access.");
    if (input.decision === "revoke") {
      if (grant.role === "super-administrator") {
        const [owner] = await tx.select({ id: auditEvents.id }).from(auditEvents).where(and(
          eq(auditEvents.action, "owner-access-granted"), eq(auditEvents.actorId, grant.userId),
        )).limit(1);
        if (owner) throw new PlatformError(409, "The configured platform owner's access cannot be removed here.");
      }
      await tx.delete(roleGrants).where(eq(roleGrants.id, grant.id));
      await tx.insert(auditEvents).values({
        actorId: a.id, module: "access", recordId: grant.userId, action: "staff-access-revoked",
        reason: input.reason, before: { role: grant.role, scope: grant.scope },
        after: { role: grant.role, scope: grant.scope, action: "revoke" },
      });
    }
    await tx.insert(auditEvents).values({
      actorId: a.id, module: "access", recordId: grant.id, action: "staff-access-reviewed",
      reason: input.reason, before: { userId: grant.userId, role: grant.role, scope: grant.scope },
      after: { userId: grant.userId, role: grant.role, scope: grant.scope, decision: input.decision },
    });
  });
  res.json(ReviewAccessGrantResponse.parse({
    grantId: input.grantId, decision: input.decision,
    message: input.decision === "keep" ? "Access review recorded." : "Access revoked and review recorded.",
  }));
});
router.get("/v1/administration/audit", async (req, res): Promise<void> => {
  const q = ListAccessAuditQueryParams.parse(req.query), page = q.page ?? 1, pageSize = 25;
  const where = and(eq(auditEvents.module, "access"), inArray(auditEvents.action, ["staff-access-granted", "staff-access-revoked", "owner-access-granted", "staff-access-reviewed"]));
  const [rows, [total]] = await Promise.all([
    db.select().from(auditEvents).where(where).orderBy(desc(auditEvents.createdAt), desc(auditEvents.id)).limit(pageSize).offset((page - 1) * pageSize),
    db.select({ n: count() }).from(auditEvents).where(where),
  ]);
  res.json(ListAccessAuditResponse.parse({ items: rows.map(r => ({ id: r.id, action: r.action, reason: r.reason, createdAt: r.createdAt.toISOString(),
    targetId: r.recordId ?? r.actorId, role: String(r.after?.role ?? ""), scope: String(r.after?.scope ?? "") })), total: total?.n ?? 0, page, pageSize }));
});
export default router;
