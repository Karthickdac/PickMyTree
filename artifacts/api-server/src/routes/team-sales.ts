import { randomBytes, createHash } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, count, desc, eq, gt, gte, ilike, inArray, lt, lte, or, sql, type SQL } from "drizzle-orm";
import {
  db, platformUsers, roleGrants, auditEvents, workflowRecords, adoptionApprovals,
  adoptionOrders, salesTeams, salesAgents, salesAgentInvites, salesCommissionSettings, salesBookingIntents,
  salesCommissionLedger, salesCommissionWithdrawals, salesOrderAttributions,
} from "@workspace/db";
import {
  AddSalesAgentBody, AddSalesAgentResponse, ClaimSalesAgentInviteBody, ClaimSalesAgentInviteResponse,
  CreateSalesAgentInviteBody, CreateSalesAgentInviteResponse, CreateSalesBookingIntentBody,
  CreateSalesBookingIntentResponse, CreateSalesTeamBody, CreateSalesTeamResponse,
  DecideSalesWithdrawalBody, DecideSalesWithdrawalResponse, GetSalesCommissionResponse,
  GetSalesCommissionQueryParams, GetSalesDashboardResponse, GetSalesSettingsResponse,
  ListAdminSalesWithdrawalsQueryParams, ListAdminSalesWithdrawalsResponse,
  ListSalesBookingIntentsQueryParams, ListSalesBookingIntentsResponse,
  ListSalesHistoryAgentsQueryParams, ListSalesHistoryAgentsResponse,
  ListSalesBookingsQueryParams,
  ListSalesTeamCommissionsResponse, ListSalesTeamsResponse, ListSalesWithdrawalsQueryParams, ListSalesWithdrawalsResponse,
  RequestSalesWithdrawalBody, RequestSalesWithdrawalResponse, UpdateSalesAgentBody,
  UpdateSalesAgentResponse, UpdateSalesSettingsBody, UpdateSalesSettingsResponse,
  UpdateSalesTeamBody, UpdateSalesTeamResponse, ListSalesBookingsResponse,
} from "@workspace/api-zod";
import { actor, can, identify, PlatformError, requireMfa } from "../lib/platform/access";
import { treeOffers } from "../lib/platform/adoption-eligibility";
import { paymentAvailability } from "../lib/platform/razorpay";
import {
  canReviewGlobalSalesWithdrawals,
  resolveRequestedSalesAgent,
  salesHistoryPagination,
} from "./sales-history-access";

const router: IRouter = Router();
const salesLock = sql`SELECT pg_advisory_xact_lock(73421893)`;
const isSuperAdmin = (user: ReturnType<typeof actor>) => can(user, ["super-administrator"]);
const isFinance = (user: ReturnType<typeof actor>) => can(user, ["finance"]);
const hasGrant = (user: ReturnType<typeof actor>, roles: string[]) => user.grants.some((grant) => roles.includes(grant.role));
const safeRate = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 10000;

function settingsDTO(row?: typeof salesCommissionSettings.$inferSelect) {
  return {
    configured: !!row,
    minimumWithdrawalPaise: row?.minimumWithdrawalPaise ?? null,
    availabilityDays: row?.availabilityDays ?? null,
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

function csvCell(value: string | number | null) {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function salesDateBounds(from?: string, to?: string) {
  const parse = (value: string) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) {
      throw new PlatformError(400, "Enter valid dates for the sales history filter.");
    }
    return date;
  };
  const start = from ? parse(from) : undefined;
  const end = to ? parse(to) : undefined;
  if (start && end && start > end) throw new PlatformError(400, "The start date must not be after the end date.");
  if (end) end.setUTCDate(end.getUTCDate() + 1);
  return { start, end };
}

function pageOffset(page: number, pageSize: number) {
  return (page - 1) * pageSize;
}

function salesNameSearch(search: string | undefined, fields: (SQL | typeof workflowRecords.title)[]) {
  const term = search?.trim();
  if (!term) return undefined;
  const pattern = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  return or(...fields.map((field) => ilike(field, pattern)));
}

async function getTeamDTO(team: typeof salesTeams.$inferSelect, user: ReturnType<typeof actor>) {
  const [head] = await db.select({ displayName: platformUsers.displayName }).from(platformUsers)
    .where(eq(platformUsers.id, team.teamHeadId));
  const agentRows = await db.select({
    id: salesAgents.id, teamId: salesAgents.teamId, userId: salesAgents.userId,
    displayName: platformUsers.displayName, shareBps: salesAgents.shareBps,
    status: salesAgents.status, createdAt: salesAgents.createdAt,
  }).from(salesAgents).innerJoin(platformUsers, eq(platformUsers.id, salesAgents.userId))
    .where(eq(salesAgents.teamId, team.id)).orderBy(desc(salesAgents.createdAt));
  const canSeeTeam = isSuperAdmin(user) || team.teamHeadId === user.id;
  return {
    id: team.id, name: team.name, teamHeadId: team.teamHeadId,
    teamHeadName: head?.displayName ?? "Team Head",
    commissionRateBps: team.commissionRateBps, status: team.status,
    agents: agentRows.filter((agent) => canSeeTeam || agent.userId === user.id),
    createdAt: team.createdAt.toISOString(),
  };
}

async function getVisibleTeams(user: ReturnType<typeof actor>) {
  if (isSuperAdmin(user)) return db.select().from(salesTeams).orderBy(desc(salesTeams.createdAt));
  if (hasGrant(user, ["team-head"])) {
    const scopes = user.grants.filter((grant) => grant.role === "team-head").map((grant) => grant.scope);
    return scopes.length ? db.select().from(salesTeams).where(inArray(salesTeams.id, scopes)).orderBy(desc(salesTeams.createdAt)) : [];
  }
  {
    const [membership] = await db.select({ teamId: salesAgents.teamId }).from(salesAgents)
      .where(eq(salesAgents.userId, user.id));
    if (!membership) return [];
    const [team] = await db.select().from(salesTeams).where(eq(salesTeams.id, membership.teamId));
    return team ? [team] : [];
  }
}

async function getWithdrawalDTO(row: typeof salesCommissionWithdrawals.$inferSelect) {
  const [[person], [team]] = await Promise.all([
    db.select({ displayName: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, row.userId)),
    db.select({ name: salesTeams.name }).from(salesTeams).where(eq(salesTeams.id, row.teamId)),
  ]);
  return {
    id: row.id, userId: row.userId, userName: person?.displayName ?? "Team member",
    teamId: row.teamId, teamName: team?.name ?? "Sales team",
    amountPaise: row.amountPaise, status: row.status,
    requestReason: row.requestReason, decisionReason: row.decisionReason,
    payoutReference: row.payoutReference,
    requestedAt: row.requestedAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
    paidAt: row.paidAt?.toISOString() ?? null,
  };
}

async function commissionTotals(userId: string, query: ReturnType<typeof GetSalesCommissionQueryParams.parse>) {
  const bounds = salesDateBounds(query.from, query.to);
  const filters = and(
    eq(salesCommissionLedger.userId, userId),
    query.teamId ? eq(salesCommissionLedger.teamId, query.teamId) : undefined,
    query.status ? eq(salesCommissionLedger.kind, query.status) : undefined,
    bounds.start ? gte(salesCommissionLedger.createdAt, bounds.start) : undefined,
    bounds.end ? lt(salesCommissionLedger.createdAt, bounds.end) : undefined,
  );
  const [rows, [total]] = await Promise.all([
    db.select().from(salesCommissionLedger).where(filters)
      .orderBy(desc(salesCommissionLedger.createdAt), desc(salesCommissionLedger.id))
      .limit(query.pageSize).offset(pageOffset(query.page, query.pageSize)),
    db.select({ n: count() }).from(salesCommissionLedger).where(filters),
  ]);
  const [[ledgerTotals], [withdrawalTotals]] = await Promise.all([
    db.select({
      earned: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionLedger.kind} = 'earned' THEN ${salesCommissionLedger.amountPaise} ELSE 0 END), 0)::int`,
      pending: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionLedger.availableAt} > now() THEN ${salesCommissionLedger.amountPaise} ELSE 0 END), 0)::int`,
      matured: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionLedger.availableAt} <= now() THEN ${salesCommissionLedger.amountPaise} ELSE 0 END), 0)::int`,
    }).from(salesCommissionLedger).where(and(
      eq(salesCommissionLedger.userId, userId),
      query.teamId ? eq(salesCommissionLedger.teamId, query.teamId) : undefined,
    )),
    db.select({
      reserved: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionWithdrawals.status} IN ('requested','approved') THEN ${salesCommissionWithdrawals.amountPaise} ELSE 0 END), 0)::int`,
      paid: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionWithdrawals.status} = 'paid' THEN ${salesCommissionWithdrawals.amountPaise} ELSE 0 END), 0)::int`,
    }).from(salesCommissionWithdrawals).where(and(
      eq(salesCommissionWithdrawals.userId, userId),
      query.teamId ? eq(salesCommissionWithdrawals.teamId, query.teamId) : undefined,
    )),
  ]);
  const reservedPaise = Number(withdrawalTotals?.reserved ?? 0);
  const paidPaise = Number(withdrawalTotals?.paid ?? 0);
  return {
    earnedPaise: Number(ledgerTotals?.earned ?? 0),
    pendingPaise: Number(ledgerTotals?.pending ?? 0),
    availablePaise: Number(ledgerTotals?.matured ?? 0) - reservedPaise,
    reservedPaise, paidPaise,
    total: Number(total?.n ?? 0), page: query.page, pageSize: query.pageSize,
    entries: rows.map((row) => ({
      id: row.id, kind: row.kind, amountPaise: row.amountPaise,
      availableAt: row.availableAt.toISOString(), reason: row.reason,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

async function activeAgentMembership(user: ReturnType<typeof actor>) {
  const [membership] = await db.select().from(salesAgents)
    .where(and(eq(salesAgents.userId, user.id), eq(salesAgents.status, "active")));
  if (!membership) return null;
  const [team] = await db.select().from(salesTeams).where(and(
    eq(salesTeams.id, membership.teamId), eq(salesTeams.status, "active"),
  ));
  return team ? { team, agent: membership } : null;
}

async function memberTeam(user: ReturnType<typeof actor>, requestedTeamId?: string) {
  if (requestedTeamId) {
    const [team] = await db.select().from(salesTeams).where(eq(salesTeams.id, requestedTeamId));
    if (!team) throw new PlatformError(404, "Sales team not found.");
    if (isSuperAdmin(user) || can(user, ["team-head"], team.id)) {
      return { team, agent: null as typeof salesAgents.$inferSelect | null };
    }
    const [membership] = await db.select().from(salesAgents).where(and(
      eq(salesAgents.userId, user.id), eq(salesAgents.teamId, team.id),
    ));
    if (membership) return { team, agent: membership };
    throw new PlatformError(403, "You do not have access to this sales team.");
  }
  const [headTeam] = await db.select().from(salesTeams).where(eq(salesTeams.teamHeadId, user.id));
  if (headTeam && can(user, ["team-head"], headTeam.id)) return { team: headTeam, agent: null as typeof salesAgents.$inferSelect | null };
  const [membership] = await db.select().from(salesAgents).where(eq(salesAgents.userId, user.id));
  if (membership) {
    const [team] = await db.select().from(salesTeams).where(eq(salesTeams.id, membership.teamId));
    if (team) return { team, agent: membership };
  }
  throw new PlatformError(403, "An active Team Head or Agent role is required.");
}

router.get("/v1/sales/dashboard", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  res.setHeader("Cache-Control", "no-store");
  const [teams, settingsRows] = await Promise.all([
    getVisibleTeams(user),
    db.select().from(salesCommissionSettings).where(eq(salesCommissionSettings.id, "default")),
  ]);
  const agentMembership = await db.select().from(salesAgents).where(eq(salesAgents.userId, user.id)).then((rows) => rows[0] ?? null);
  const [agentTeamRow] = agentMembership
    ? await db.select().from(salesTeams).where(eq(salesTeams.id, agentMembership.teamId))
    : [];
  const teamsDTO = await Promise.all(teams.map((team) => getTeamDTO(team, user)));
  const roles: ("super-administrator" | "finance" | "team-head" | "sales-agent")[] = [];
  if (isSuperAdmin(user)) roles.push("super-administrator");
  if (isFinance(user)) roles.push("finance");
  if (hasGrant(user, ["team-head"])) roles.push("team-head");
  if (agentMembership) roles.push("sales-agent");
  const role = isSuperAdmin(user) ? "super-administrator"
    : isFinance(user) ? "finance"
    : hasGrant(user, ["team-head"]) ? "team-head"
      : agentMembership ? "sales-agent" : "none";
  res.json(GetSalesDashboardResponse.parse({
    role, roles, teams: teamsDTO,
    agentTeam: agentTeamRow ? await getTeamDTO(agentTeamRow, user) : null,
    settings: settingsDTO(settingsRows[0]),
    canCreateTeam: isSuperAdmin(user), canManageSettings: isSuperAdmin(user),
    canRequestWithdrawal: roles.includes("team-head") || roles.includes("sales-agent"),
    canReviewWithdrawals: isSuperAdmin(user) || isFinance(user),
  }));
});

router.get("/v1/sales/history-agents", identify, async (req, res): Promise<void> => {
  const user = actor(req), { teamId } = ListSalesHistoryAgentsQueryParams.parse(req.query);
  let agentFilter: SQL | undefined;
  if (teamId) {
    const { team } = await memberTeam(user, teamId);
    if (isSuperAdmin(user) || isFinance(user) || can(user, ["team-head"], team.id)) {
      agentFilter = eq(salesAgents.teamId, team.id);
    } else {
      const [agent] = await db.select({ id: salesAgents.id }).from(salesAgents).where(and(
        eq(salesAgents.userId, user.id), eq(salesAgents.teamId, team.id),
      ));
      if (!agent) throw new PlatformError(403, "Agent membership is required.");
      agentFilter = eq(salesAgents.id, agent.id);
    }
  } else if (!isSuperAdmin(user) && !isFinance(user)) {
    const teams = await getVisibleTeams(user);
    if (!teams.length) throw new PlatformError(403, "Sales team access is required.");
    if (teams.some((team) => can(user, ["team-head"], team.id))) {
      agentFilter = inArray(salesAgents.teamId, teams.map((team) => team.id));
    } else {
      const [agent] = await db.select({ id: salesAgents.id }).from(salesAgents).where(and(
        eq(salesAgents.userId, user.id), inArray(salesAgents.teamId, teams.map((team) => team.id)),
      ));
      if (!agent) throw new PlatformError(403, "Agent membership is required.");
      agentFilter = eq(salesAgents.id, agent.id);
    }
  }
  const rows = await db.select({ id: salesAgents.id, displayName: platformUsers.displayName })
    .from(salesAgents).innerJoin(platformUsers, eq(platformUsers.id, salesAgents.userId))
    .where(agentFilter).orderBy(platformUsers.displayName);
  res.setHeader("Cache-Control", "no-store");
  res.json(ListSalesHistoryAgentsResponse.parse(rows));
});

router.get("/v1/sales/teams", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  const teams = await getVisibleTeams(user);
  if (!isSuperAdmin(user) && !teams.length) {
    throw new PlatformError(403, "Sales team access is required.");
  }
  res.setHeader("Cache-Control", "no-store");
  res.json(ListSalesTeamsResponse.parse(await Promise.all(teams.map((team) => getTeamDTO(team, user)))));
});

router.post("/v1/sales/teams", identify, async (req, res): Promise<void> => {
  const user = actor(req), input = CreateSalesTeamBody.parse(req.body);
  requireMfa(user);
  if (!isSuperAdmin(user)) throw new PlatformError(403, "Only a Super Admin can create a Team Head.");
  if (!safeRate(input.commissionRateBps)) throw new PlatformError(400, "Commission rate must be between 0% and 100%.");
  const team = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [head] = await tx.select().from(platformUsers).where(eq(platformUsers.id, input.teamHeadId));
    if (!head) throw new PlatformError(404, "The Team Head must sign in with mobile OTP before receiving access.");
    const [teamCount] = await tx.select({ total: count() }).from(salesTeams);
    const [agentMembership] = await tx.select().from(salesAgents).where(and(
      eq(salesAgents.userId, head.id), eq(salesAgents.status, "active"),
    )).for("update");
    const initialBootstrap = Number(teamCount?.total ?? 0) === 0;
    if (!initialBootstrap && !agentMembership) throw new PlatformError(409, "Only an active Agent can be promoted to Team Head.");
    const [agentTeam] = agentMembership
      ? await tx.select().from(salesTeams).where(and(
        eq(salesTeams.id, agentMembership.teamId), eq(salesTeams.status, "active"),
      ))
      : [];
    if (!initialBootstrap && !agentTeam) throw new PlatformError(409, "The Agent’s current team must be active before promotion.");
    const [existing] = await tx.select().from(salesTeams).where(eq(salesTeams.teamHeadId, input.teamHeadId));
    if (existing) throw new PlatformError(409, "This user already owns a sales team.");
    const [created] = await tx.insert(salesTeams).values({
      teamHeadId: input.teamHeadId, name: input.name.trim(),
      commissionRateBps: input.commissionRateBps, createdBy: user.id,
    }).returning();
    await tx.insert(roleGrants).values({
      userId: head.id, role: "team-head", scope: created.id, grantedBy: user.id, reason: input.reason.trim(),
    });
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: created.id, action: "sales-team-created",
      reason: input.reason.trim(),
      after: {
        teamHeadId: head.id, commissionRateBps: created.commissionRateBps,
        initialBootstrap,
        retainedAgentMembership: agentMembership && agentTeam
          ? { teamId: agentTeam.id, agentId: agentMembership.id }
          : null,
      },
    });
    return created;
  });
  res.status(201).json(CreateSalesTeamResponse.parse(await getTeamDTO(team, user)));
});

router.patch("/v1/sales/teams/:teamId", identify, async (req, res): Promise<void> => {
  const user = actor(req), teamId = req.params.teamId as string, input = UpdateSalesTeamBody.parse(req.body);
  requireMfa(user);
  if (!isSuperAdmin(user)) throw new PlatformError(403, "Only a Super Admin can change team commission settings.");
  if (!safeRate(input.commissionRateBps)) throw new PlatformError(400, "Commission rate must be between 0% and 100%.");
  const updated = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [current] = await tx.select().from(salesTeams).where(eq(salesTeams.id, teamId)).for("update");
    if (!current) throw new PlatformError(404, "Sales team not found.");
    const [changed] = await tx.update(salesTeams).set({
      commissionRateBps: input.commissionRateBps, status: input.status, updatedAt: new Date(),
    }).where(eq(salesTeams.id, current.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: current.id, action: "sales-team-updated",
      reason: input.reason.trim(), before: { commissionRateBps: current.commissionRateBps, status: current.status },
      after: { commissionRateBps: changed.commissionRateBps, status: changed.status },
    });
    return changed;
  });
  res.json(UpdateSalesTeamResponse.parse(await getTeamDTO(updated, user)));
});

router.post("/v1/sales/teams/:teamId/agents", identify, async (req, res): Promise<void> => {
  const user = actor(req), teamId = req.params.teamId as string, input = AddSalesAgentBody.parse(req.body);
  requireMfa(user);
  if (!isSuperAdmin(user)) throw new PlatformError(403, "Only a Super Admin can add an existing account as an Agent.");
  if (!safeRate(input.shareBps)) throw new PlatformError(400, "Agent share must be between 0% and 100% of the team commission pool.");
  const agent = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [team] = await tx.select().from(salesTeams).where(eq(salesTeams.id, teamId)).for("update");
    if (!team) {
      throw new PlatformError(404, "Sales team not found.");
    }
    if (team.status !== "active") throw new PlatformError(409, "Agents cannot be added to a suspended team.");
    const [person] = await tx.select().from(platformUsers).where(eq(platformUsers.id, input.userId));
    if (!person) throw new PlatformError(404, "The Agent must sign in with mobile OTP before receiving access.");
    if (person.id === team.teamHeadId) throw new PlatformError(409, "The Team Head cannot also be added as an Agent.");
    const [existing] = await tx.select().from(salesAgents).where(eq(salesAgents.userId, person.id)).for("update");
    if (existing && existing.teamId !== team.id) throw new PlatformError(409, "This Agent already belongs to another team.");
    const otherAgentShares = await tx.select({ shareBps: salesAgents.shareBps }).from(salesAgents)
      .where(and(eq(salesAgents.teamId, team.id), eq(salesAgents.status, "active")));
    const pendingInviteShares = await tx.select({ shareBps: salesAgentInvites.shareBps }).from(salesAgentInvites)
      .where(and(eq(salesAgentInvites.teamId, team.id), eq(salesAgentInvites.status, "open"), sql`${salesAgentInvites.expiresAt} > now()`));
    const allocatedShares = otherAgentShares.reduce((sum, row) => sum + (row.shareBps ?? 0), 0)
      - (existing?.status === "active" ? existing.shareBps : 0)
      + pendingInviteShares.reduce((sum, row) => sum + row.shareBps, 0);
    if (allocatedShares + input.shareBps > 10000) {
      throw new PlatformError(409, "Agent shares and open invitations cannot exceed 100% of the Team Head's commission pool.");
    }
    let saved: typeof salesAgents.$inferSelect;
    if (existing) {
      [saved] = await tx.update(salesAgents).set({
        shareBps: input.shareBps, status: "active", updatedAt: new Date(),
      }).where(eq(salesAgents.id, existing.id)).returning();
    } else {
      [saved] = await tx.insert(salesAgents).values({
        teamId: team.id, userId: person.id, shareBps: input.shareBps, createdBy: user.id,
      }).returning();
    }
    const grant = await tx.select().from(roleGrants).where(and(
      eq(roleGrants.userId, person.id), eq(roleGrants.role, "sales-agent"), eq(roleGrants.scope, team.id),
    ));
    if (!grant.length) await tx.insert(roleGrants).values({
      userId: person.id, role: "sales-agent", scope: team.id, grantedBy: user.id, reason: input.reason.trim(),
    });
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: saved.id, action: existing ? "sales-agent-reactivated" : "sales-agent-added",
      reason: input.reason.trim(), after: { teamId: team.id, userId: person.id, shareBps: saved.shareBps },
    });
    return saved;
  });
  const [dto] = await db.select({
    id: salesAgents.id, teamId: salesAgents.teamId, userId: salesAgents.userId,
    displayName: platformUsers.displayName, shareBps: salesAgents.shareBps, status: salesAgents.status, createdAt: salesAgents.createdAt,
  }).from(salesAgents).innerJoin(platformUsers, eq(platformUsers.id, salesAgents.userId))
    .where(eq(salesAgents.id, agent.id));
  res.status(201).json(AddSalesAgentResponse.parse({ ...dto, createdAt: dto.createdAt.toISOString() }));
});

router.post("/v1/sales/teams/:teamId/agent-invites", identify, async (req, res): Promise<void> => {
  const user = actor(req), teamId = req.params.teamId as string, input = CreateSalesAgentInviteBody.parse(req.body);
  requireMfa(user);
  if (!safeRate(input.shareBps)) throw new PlatformError(400, "Agent share must be between 0% and 100% of the team commission pool.");
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 86400_000);
  const invite = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [team] = await tx.select().from(salesTeams).where(eq(salesTeams.id, teamId)).for("update");
    if (!team || (!isSuperAdmin(user) && !can(user, ["team-head"], team.id))) {
      throw new PlatformError(404, "Sales team not found.");
    }
    if (team.status !== "active") throw new PlatformError(409, "Agents cannot be invited to a suspended team.");
    const [allocation] = await tx.select({
      agents: sql<number>`COALESCE(SUM(${salesAgents.shareBps}), 0)::int`,
      invites: sql<number>`COALESCE((SELECT SUM(share_bps) FROM pat_sales_agent_invites WHERE team_id = ${team.id} AND status = 'open' AND expires_at > now()), 0)::int`,
    }).from(salesAgents).where(and(eq(salesAgents.teamId, team.id), eq(salesAgents.status, "active")));
    if (Number(allocation?.agents ?? 0) + Number(allocation?.invites ?? 0) + input.shareBps > 10000) {
      throw new PlatformError(409, "Agent shares and open invitations cannot exceed 100% of the Team Head's commission pool.");
    }
    const [created] = await tx.insert(salesAgentInvites).values({
      tokenHash, teamId, inviterId: user.id, shareBps: input.shareBps, expiresAt,
    }).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: created.id, action: "sales-agent-invited",
      reason: input.reason.trim(), after: { teamId, shareBps: input.shareBps, expiresAt: expiresAt.toISOString() },
    });
    return created;
  });
  const inviteUrl = `/manage/sales/claim?invite=${encodeURIComponent(token)}`;
  res.status(201).json(CreateSalesAgentInviteResponse.parse({
    id: invite.id, inviteUrl, expiresAt: invite.expiresAt.toISOString(),
  }));
});

router.post("/v1/sales/agent-invites/claim", identify, async (req, res): Promise<void> => {
  const user = actor(req), input = ClaimSalesAgentInviteBody.parse(req.body);
  if (input.token.length < 40 || input.token.length > 120) throw new PlatformError(400, "The invitation link is invalid.");
  const tokenHash = createHash("sha256").update(input.token).digest("hex");
  const agent = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [invite] = await tx.select().from(salesAgentInvites)
      .where(eq(salesAgentInvites.tokenHash, tokenHash)).for("update");
    if (!invite) throw new PlatformError(404, "This invitation is invalid or has expired.");
    if (invite.status === "claimed" && invite.claimedBy === user.id && invite.agentId) {
      const [existing] = await tx.select().from(salesAgents).where(eq(salesAgents.id, invite.agentId));
      if (existing) return existing;
    }
    if (invite.status !== "open" || invite.expiresAt.valueOf() <= Date.now()) {
      throw new PlatformError(410, "This invitation is no longer available. Ask the Team Head for a new link.");
    }
    const [team] = await tx.select().from(salesTeams).where(eq(salesTeams.id, invite.teamId)).for("update");
    if (!team || team.status !== "active") throw new PlatformError(409, "This team is no longer accepting Agents.");
    if (team.teamHeadId === user.id) throw new PlatformError(409, "The Team Head cannot claim an Agent invitation.");
    const [existing] = await tx.select().from(salesAgents).where(eq(salesAgents.userId, user.id)).for("update");
    if (existing) throw new PlatformError(409, "This account already belongs to a sales team.");
    const [allocation] = await tx.select({
      agents: sql<number>`COALESCE(SUM(${salesAgents.shareBps}), 0)::int`,
      invites: sql<number>`COALESCE((SELECT SUM(share_bps) FROM pat_sales_agent_invites WHERE team_id = ${team.id} AND status = 'open' AND expires_at > now() AND id <> ${invite.id}), 0)::int`,
    }).from(salesAgents).where(and(eq(salesAgents.teamId, team.id), eq(salesAgents.status, "active")));
    if (Number(allocation?.agents ?? 0) + Number(allocation?.invites ?? 0) + invite.shareBps > 10000) {
      throw new PlatformError(409, "This invitation would exceed the Team Head's available commission pool.");
    }
    const [created] = await tx.insert(salesAgents).values({
      teamId: invite.teamId, userId: user.id, shareBps: invite.shareBps, createdBy: invite.inviterId,
    }).returning();
    await tx.insert(roleGrants).values({
      userId: user.id, role: "sales-agent", scope: invite.teamId,
      grantedBy: invite.inviterId, reason: "Claimed a Team Head invitation after mobile sign-in",
    }).onConflictDoNothing();
    await tx.update(salesAgentInvites).set({
      status: "claimed", claimedBy: user.id, agentId: created.id,
    }).where(eq(salesAgentInvites.id, invite.id));
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: created.id, action: "sales-agent-invite-claimed",
      reason: "Authenticated mobile account claimed a Team Head invitation",
      after: { teamId: invite.teamId, inviterId: invite.inviterId, inviteId: invite.id },
    });
    return created;
  });
  const [dto] = await db.select({
    id: salesAgents.id, teamId: salesAgents.teamId, userId: salesAgents.userId,
    displayName: platformUsers.displayName, shareBps: salesAgents.shareBps,
    status: salesAgents.status, createdAt: salesAgents.createdAt,
  }).from(salesAgents).innerJoin(platformUsers, eq(platformUsers.id, salesAgents.userId))
    .where(eq(salesAgents.id, agent.id));
  res.json(ClaimSalesAgentInviteResponse.parse({ ...dto, createdAt: dto.createdAt.toISOString() }));
});

router.patch("/v1/sales/agents/:agentId", identify, async (req, res): Promise<void> => {
  const user = actor(req), agentId = req.params.agentId as string, input = UpdateSalesAgentBody.parse(req.body);
  requireMfa(user);
  if (!safeRate(input.shareBps)) throw new PlatformError(400, "Agent share must be between 0% and 100% of the team commission pool.");
  const updated = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [current] = await tx.select().from(salesAgents).where(eq(salesAgents.id, agentId)).for("update");
    if (!current || (!isSuperAdmin(user) && !can(user, ["team-head"], current.teamId))) throw new PlatformError(404, "Agent not found.");
    if (input.status === "active") {
      const otherAgentShares = await tx.select({ shareBps: salesAgents.shareBps }).from(salesAgents)
        .where(and(eq(salesAgents.teamId, current.teamId), eq(salesAgents.status, "active")));
      const pendingInviteShares = await tx.select({ shareBps: salesAgentInvites.shareBps }).from(salesAgentInvites)
        .where(and(eq(salesAgentInvites.teamId, current.teamId), eq(salesAgentInvites.status, "open"), sql`${salesAgentInvites.expiresAt} > now()`));
      const allocatedShares = otherAgentShares.reduce((sum, row) => sum + row.shareBps, 0)
        - (current.status === "active" ? current.shareBps : 0)
        + pendingInviteShares.reduce((sum, row) => sum + row.shareBps, 0);
      if (allocatedShares + input.shareBps > 10000) {
        throw new PlatformError(409, "Agent shares and open invitations cannot exceed 100% of the Team Head's commission pool.");
      }
    }
    const [changed] = await tx.update(salesAgents).set({
      shareBps: input.shareBps, status: input.status, updatedAt: new Date(),
    }).where(eq(salesAgents.id, current.id)).returning();
    const grantWhere = and(eq(roleGrants.userId, current.userId), eq(roleGrants.role, "sales-agent"), eq(roleGrants.scope, current.teamId));
    const [grant] = await tx.select().from(roleGrants).where(grantWhere);
    if (!grant) await tx.insert(roleGrants).values({
      userId: current.userId, role: "sales-agent", scope: current.teamId, grantedBy: user.id, reason: input.reason.trim(),
    });
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: current.id, action: "sales-agent-updated",
      reason: input.reason.trim(), before: { shareBps: current.shareBps, status: current.status },
      after: { shareBps: changed.shareBps, status: changed.status },
    });
    return changed;
  });
  const [dto] = await db.select({
    id: salesAgents.id, teamId: salesAgents.teamId, userId: salesAgents.userId,
    displayName: platformUsers.displayName, shareBps: salesAgents.shareBps, status: salesAgents.status, createdAt: salesAgents.createdAt,
  }).from(salesAgents).innerJoin(platformUsers, eq(platformUsers.id, salesAgents.userId))
    .where(eq(salesAgents.id, updated.id));
  res.json(UpdateSalesAgentResponse.parse({ ...dto, createdAt: dto.createdAt.toISOString() }));
});

router.get("/v1/administration/sales-settings", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  if (!isSuperAdmin(user) && !isFinance(user)) throw new PlatformError(403, "Finance access is required to view withdrawal rules.");
  const [row] = await db.select().from(salesCommissionSettings).where(eq(salesCommissionSettings.id, "default"));
  res.setHeader("Cache-Control", "no-store");
  res.json(GetSalesSettingsResponse.parse(settingsDTO(row)));
});

router.patch("/v1/administration/sales-settings", identify, async (req, res): Promise<void> => {
  const user = actor(req), input = UpdateSalesSettingsBody.parse(req.body);
  requireMfa(user);
  if (!isSuperAdmin(user)) throw new PlatformError(403, "Only a Super Admin can change withdrawal rules.");
  const saved = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [before] = await tx.select().from(salesCommissionSettings).where(eq(salesCommissionSettings.id, "default")).for("update");
    const [after] = await tx.insert(salesCommissionSettings).values({
      id: "default", minimumWithdrawalPaise: input.minimumWithdrawalPaise,
      availabilityDays: input.availabilityDays, updatedBy: user.id,
    }).onConflictDoUpdate({
      target: salesCommissionSettings.id,
      set: { minimumWithdrawalPaise: input.minimumWithdrawalPaise, availabilityDays: input.availabilityDays, updatedBy: user.id, updatedAt: new Date() },
    }).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", action: "sales-withdrawal-rules-updated",
      reason: input.reason.trim(),
      before: before ? { minimumWithdrawalPaise: before.minimumWithdrawalPaise, availabilityDays: before.availabilityDays } : null,
      after: { minimumWithdrawalPaise: after.minimumWithdrawalPaise, availabilityDays: after.availabilityDays },
    });
    return after;
  });
  res.json(UpdateSalesSettingsResponse.parse(settingsDTO(saved)));
});

router.get("/v1/sales/booking-intents", identify, async (req, res): Promise<void> => {
  const user = actor(req), query = ListSalesBookingIntentsQueryParams.parse(req.query);
  const teams = query.teamId
    ? [(await memberTeam(user, query.teamId)).team]
    : await getVisibleTeams(user);
  if (!teams.length) {
    if (isSuperAdmin(user) && !teams.length) {
      res.setHeader("Cache-Control", "no-store");
      res.json(ListSalesBookingIntentsResponse.parse({ items: [], total: 0, page: query.page, pageSize: query.pageSize }));
      return;
    }
    throw new PlatformError(403, "Sales team access is required.");
  }
  const teamIds = teams.map((team) => team.id);
  const bounds = salesDateBounds(query.from, query.to);
  const clauses: (SQL | undefined)[] = [
    inArray(salesBookingIntents.teamId, teamIds),
    bounds.start ? gte(salesBookingIntents.createdAt, bounds.start) : undefined,
    bounds.end ? lt(salesBookingIntents.createdAt, bounds.end) : undefined,
    salesNameSearch(query.search, [
      sql`${workflowRecords.data}->>'name'`,
      sql`${workflowRecords.data}->>'treeName'`,
      sql`${adoptionApprovals.snapshot}->>'name'`,
    ]),
  ];
  const canReviewTeam = isSuperAdmin(user) || teams.some((team) => can(user, ["team-head"], team.id));
  if (!canReviewTeam) {
    const [agent] = await db.select().from(salesAgents).where(and(
      eq(salesAgents.userId, user.id), inArray(salesAgents.teamId, teamIds),
    ));
    if (!agent) throw new PlatformError(403, "Agent membership is required.");
    resolveRequestedSalesAgent(query.agentId, agent.id, "You can only view your own booking links.");
    clauses.push(eq(salesBookingIntents.agentId, agent.id));
  } else if (query.agentId) {
    const [agent] = await db.select({ id: salesAgents.id }).from(salesAgents).where(and(
      eq(salesAgents.id, query.agentId), inArray(salesAgents.teamId, teamIds),
    ));
    const requestedAgentId = resolveRequestedSalesAgent(
      query.agentId, agent?.id, "That Agent is outside your authorized sales teams.",
    );
    if (requestedAgentId) clauses.push(eq(salesBookingIntents.agentId, requestedAgentId));
  }
  const statusFilter = query.status === "expired"
    ? or(eq(salesBookingIntents.status, "expired"), and(eq(salesBookingIntents.status, "open"), lte(salesBookingIntents.expiresAt, new Date())))
    : query.status === "open"
      ? and(eq(salesBookingIntents.status, "open"), gt(salesBookingIntents.expiresAt, new Date()))
      : query.status ? eq(salesBookingIntents.status, query.status) : undefined;
  clauses.push(statusFilter);
  const where = and(...clauses);
  const [rows, [total]] = await Promise.all([db.select({
    intent: salesBookingIntents,
    tree: workflowRecords.data,
    approval: adoptionApprovals.snapshot,
  }).from(salesBookingIntents)
    .innerJoin(workflowRecords, eq(workflowRecords.id, salesBookingIntents.treeId))
    .innerJoin(adoptionApprovals, eq(adoptionApprovals.id, salesBookingIntents.approvalId))
    .where(where).orderBy(desc(salesBookingIntents.createdAt), desc(salesBookingIntents.id))
    .limit(query.pageSize).offset(pageOffset(query.page, query.pageSize)),
  db.select({ n: count() }).from(salesBookingIntents)
    .innerJoin(workflowRecords, eq(workflowRecords.id, salesBookingIntents.treeId))
    .innerJoin(adoptionApprovals, eq(adoptionApprovals.id, salesBookingIntents.approvalId))
    .where(where)]);
  res.setHeader("Cache-Control", "no-store");
  res.json(ListSalesBookingIntentsResponse.parse({ items: rows.map(({ intent, tree, approval }) => ({
    id: intent.id, treeId: intent.treeId,
    treeName: String(tree?.name ?? tree?.treeName ?? "Tree"),
    schemeName: String(approval?.name ?? "Harvest plan"),
    status: intent.status === "open" && intent.expiresAt.valueOf() <= Date.now() ? "expired" : intent.status,
    expiresAt: intent.expiresAt.toISOString(), createdAt: intent.createdAt.toISOString(), orderId: intent.orderId,
  })), total: Number(total?.n ?? 0), page: query.page, pageSize: query.pageSize }));
});

async function salesBookingsFor(
  user: ReturnType<typeof actor>,
  query?: ReturnType<typeof ListSalesBookingsQueryParams.parse>,
  requestedTeamId?: string,
) {
  const teamId = requestedTeamId ?? query?.teamId;
  const teams = teamId ? [(await memberTeam(user, teamId)).team] : await getVisibleTeams(user);
  if (!teams.length) {
    if (isSuperAdmin(user)) {
      return query ? { items: [], total: 0, page: query.page, pageSize: query.pageSize } : [];
    }
    throw new PlatformError(403, "Sales team access is required.");
  }
  const clauses: (SQL | undefined)[] = [inArray(salesOrderAttributions.teamId, teams.map((team) => team.id))];
  const canReviewTeam = isSuperAdmin(user) || teams.some((team) => can(user, ["team-head"], team.id));
  if (!canReviewTeam) {
    const [agent] = await db.select().from(salesAgents).where(and(
      eq(salesAgents.userId, user.id), inArray(salesAgents.teamId, teams.map((team) => team.id)),
    ));
    if (!agent) throw new PlatformError(403, "Agent membership is required.");
    clauses.push(eq(salesOrderAttributions.agentId, agent.id));
    resolveRequestedSalesAgent(query?.agentId, agent.id, "You can only view your own attributed bookings.");
  } else if (query?.agentId) {
    const [agent] = await db.select({ id: salesAgents.id }).from(salesAgents).where(and(
      eq(salesAgents.id, query.agentId), inArray(salesAgents.teamId, teams.map((team) => team.id)),
    ));
    const requestedAgentId = resolveRequestedSalesAgent(
      query.agentId, agent?.id, "That Agent is outside your authorized sales teams.",
    );
    if (!agent) throw new PlatformError(403, "That Agent is outside your authorized sales teams.");
    if (requestedAgentId) clauses.push(eq(salesOrderAttributions.agentId, requestedAgentId));
  }
  if (query) {
    const bounds = salesDateBounds(query.from, query.to);
    if (bounds.start) clauses.push(gte(adoptionOrders.createdAt, bounds.start));
    if (bounds.end) clauses.push(lt(adoptionOrders.createdAt, bounds.end));
    if (query.status) clauses.push(eq(adoptionOrders.state, query.status));
    clauses.push(salesNameSearch(query.search, [
      workflowRecords.title,
      sql`${adoptionApprovals.snapshot}->>'name'`,
    ]));
  }
  const where = and(...clauses);
  const selectRows = () => db.select({
    order: adoptionOrders,
    attribution: salesOrderAttributions,
    tree: workflowRecords.title,
    scheme: adoptionApprovals.snapshot,
    teamName: salesTeams.name,
    agentName: platformUsers.displayName,
  }).from(salesOrderAttributions)
    .innerJoin(adoptionOrders, eq(adoptionOrders.id, salesOrderAttributions.orderId))
    .innerJoin(workflowRecords, eq(workflowRecords.id, adoptionOrders.treeId))
    .innerJoin(adoptionApprovals, eq(adoptionApprovals.id, adoptionOrders.approvalId))
    .innerJoin(salesTeams, eq(salesTeams.id, salesOrderAttributions.teamId))
    .innerJoin(salesAgents, eq(salesAgents.id, salesOrderAttributions.agentId))
    .innerJoin(platformUsers, eq(platformUsers.id, salesAgents.userId))
    .where(where).orderBy(desc(adoptionOrders.createdAt), desc(adoptionOrders.id));
  const pagination = salesHistoryPagination(query);
  const rows = pagination
    ? await selectRows().limit(pagination.limit).offset(pagination.offset)
    : await selectRows();
  const items = rows.map(({ order, attribution, tree, scheme, teamName, agentName }) => {
    const poolPaise = order.mode === "live" && order.paymentId
      ? Math.floor(order.totalPaise * attribution.commissionRateBps / 10000)
      : 0;
    const agentPaise = Math.floor(poolPaise * attribution.agentShareBps / 10000);
    return {
      orderId: order.id,
      teamId: attribution.teamId,
      teamName,
      agentName,
      treeName: tree,
      schemeName: String(scheme?.name ?? "Harvest plan"),
      status: order.state,
      paymentMode: order.mode,
      totalPaise: order.totalPaise,
      commissionRateBps: attribution.commissionRateBps,
      agentShareBps: attribution.agentShareBps,
      poolPaise,
      agentPaise,
      teamHeadPaise: isSuperAdmin(user) || can(user, ["team-head"], attribution.teamId) ? poolPaise - agentPaise : null,
      createdAt: order.createdAt.toISOString(),
      paymentId: order.paymentId,
    };
  });
  if (!query) return items;
  const [total] = await db.select({ n: count() }).from(salesOrderAttributions)
    .innerJoin(adoptionOrders, eq(adoptionOrders.id, salesOrderAttributions.orderId))
    .innerJoin(workflowRecords, eq(workflowRecords.id, adoptionOrders.treeId))
    .innerJoin(adoptionApprovals, eq(adoptionApprovals.id, adoptionOrders.approvalId))
    .where(where);
  return { items, total: Number(total?.n ?? 0), page: query.page, pageSize: query.pageSize };
}

router.get("/v1/sales/bookings", identify, async (req, res): Promise<void> => {
  const query = ListSalesBookingsQueryParams.parse(req.query);
  const bookings = await salesBookingsFor(actor(req), query);
  res.setHeader("Cache-Control", "no-store");
  res.json(ListSalesBookingsResponse.parse(bookings));
});

router.get("/v1/sales/bookings.csv", identify, async (req, res): Promise<void> => {
  const { teamId } = ListSalesBookingsQueryParams.parse(req.query);
  const bookings = await salesBookingsFor(actor(req), undefined, teamId);
  const rows = Array.isArray(bookings) ? bookings : bookings.items;
  const headers = ["Order ID", "Team", "Agent", "Tree", "Scheme", "Status", "Payment mode", "Collected total (paise)", "Commission rate (bps)", "Agent share (bps)", "Pool (paise)", "Agent commission (paise)", "Team Head commission (paise)", "Created at"];
  const lines = [headers, ...rows.map((booking) => [
    booking.orderId, booking.teamName, booking.agentName, booking.treeName, booking.schemeName, booking.status,
    booking.paymentMode, booking.totalPaise, booking.commissionRateBps, booking.agentShareBps, booking.poolPaise,
    booking.agentPaise, booking.teamHeadPaise, booking.createdAt,
  ])].map((row) => row.map(csvCell).join(","));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="sales-bookings.csv"');
  res.send(`\uFEFF${lines.join("\r\n")}`);
});

async function teamCommissionSummary(user: ReturnType<typeof actor>) {
  const teams = await getVisibleTeams(user);
  if (!teams.length) {
    if (isSuperAdmin(user)) return [];
    throw new PlatformError(403, "Team Head or Super Admin access is required.");
  }
  if (!isSuperAdmin(user) && !hasGrant(user, ["team-head"])) {
    throw new PlatformError(403, "Team Head or Super Admin access is required.");
  }
  const teamIds = teams.map((team) => team.id);
  const [heads, agents, ledgerRows, withdrawalRows] = await Promise.all([
    db.select({
      teamId: salesTeams.id, teamName: salesTeams.name, userId: platformUsers.id,
      userName: platformUsers.displayName, status: salesTeams.status,
    }).from(salesTeams).innerJoin(platformUsers, eq(platformUsers.id, salesTeams.teamHeadId))
      .where(inArray(salesTeams.id, teamIds)),
    db.select({
      teamId: salesAgents.teamId, teamName: salesTeams.name, userId: platformUsers.id,
      userName: platformUsers.displayName, status: salesAgents.status, teamStatus: salesTeams.status,
    }).from(salesAgents).innerJoin(platformUsers, eq(platformUsers.id, salesAgents.userId))
      .innerJoin(salesTeams, eq(salesTeams.id, salesAgents.teamId))
      .where(inArray(salesAgents.teamId, teamIds)),
    db.select({
      teamId: salesCommissionLedger.teamId, userId: salesCommissionLedger.userId,
      earned: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionLedger.kind} = 'earned' THEN ${salesCommissionLedger.amountPaise} ELSE 0 END), 0)::int`,
      pending: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionLedger.availableAt} > now() THEN ${salesCommissionLedger.amountPaise} ELSE 0 END), 0)::int`,
      matured: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionLedger.availableAt} <= now() THEN ${salesCommissionLedger.amountPaise} ELSE 0 END), 0)::int`,
    }).from(salesCommissionLedger).where(inArray(salesCommissionLedger.teamId, teamIds))
      .groupBy(salesCommissionLedger.teamId, salesCommissionLedger.userId),
    db.select({
      teamId: salesCommissionWithdrawals.teamId, userId: salesCommissionWithdrawals.userId,
      reserved: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionWithdrawals.status} IN ('requested','approved') THEN ${salesCommissionWithdrawals.amountPaise} ELSE 0 END), 0)::int`,
      paid: sql<number>`COALESCE(SUM(CASE WHEN ${salesCommissionWithdrawals.status} = 'paid' THEN ${salesCommissionWithdrawals.amountPaise} ELSE 0 END), 0)::int`,
    }).from(salesCommissionWithdrawals).where(inArray(salesCommissionWithdrawals.teamId, teamIds))
      .groupBy(salesCommissionWithdrawals.teamId, salesCommissionWithdrawals.userId),
  ]);
  const members = [
    ...heads.map((row) => ({ ...row, role: "team-head" })),
    ...agents.map((row) => ({ ...row, role: "sales-agent", status: row.status === "active" && row.teamStatus === "active" ? "active" : "suspended" })),
  ];
  return members.map((member) => {
    const ledger = ledgerRows.find((row) => row.teamId === member.teamId && row.userId === member.userId);
    const withdrawals = withdrawalRows.find((row) => row.teamId === member.teamId && row.userId === member.userId);
    const reservedPaise = Number(withdrawals?.reserved ?? 0);
    return {
      ...member,
      earnedPaise: Number(ledger?.earned ?? 0),
      pendingPaise: Number(ledger?.pending ?? 0),
      availablePaise: Number(ledger?.matured ?? 0) - reservedPaise,
      reservedPaise,
      paidPaise: Number(withdrawals?.paid ?? 0),
    };
  });
}

router.get("/v1/sales/team-commissions", identify, async (req, res): Promise<void> => {
  res.setHeader("Cache-Control", "no-store");
  res.json(ListSalesTeamCommissionsResponse.parse(await teamCommissionSummary(actor(req))));
});

router.get("/v1/sales/team-commissions.csv", identify, async (req, res): Promise<void> => {
  const members = await teamCommissionSummary(actor(req));
  const headers = ["Team", "Member", "Role", "Status", "Earned (paise)", "Waiting (paise)", "Available (paise)", "Reserved (paise)", "Paid (paise)"];
  const lines = [headers, ...members.map((member) => [
    member.teamName, member.userName, member.role, member.status, member.earnedPaise,
    member.pendingPaise, member.availablePaise, member.reservedPaise, member.paidPaise,
  ])].map((row) => row.map(csvCell).join(","));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="sales-commission-balances.csv"');
  res.send(`\uFEFF${lines.join("\r\n")}`);
});

router.post("/v1/sales/booking-intents", identify, async (req, res): Promise<void> => {
  const user = actor(req), input = CreateSalesBookingIntentBody.parse(req.body);
  requireMfa(user);
  const teamHead = hasGrant(user, ["team-head"]);
  if (!teamHead && !hasGrant(user, ["sales-agent"])) throw new PlatformError(403, "An active Agent or Team Head is required to create customer booking links.");
  if (!paymentAvailability().acceptingPayments) {
    throw new PlatformError(409, "Booking links are available only when customer checkout is enabled.");
  }
  let team: typeof salesTeams.$inferSelect | null = null;
  let agent: typeof salesAgents.$inferSelect | null = null;
  if (teamHead) {
    if (!input.agentId) throw new PlatformError(400, "Choose an active Agent to receive credit for this booking.");
    [agent] = await db.select().from(salesAgents).where(and(
      eq(salesAgents.id, input.agentId), eq(salesAgents.status, "active"),
    ));
    if (agent && can(user, ["team-head"], agent.teamId)) {
      [team] = await db.select().from(salesTeams).where(and(
        eq(salesTeams.id, agent.teamId), eq(salesTeams.status, "active"),
      ));
    }
    if (!team || !agent) throw new PlatformError(403, "Choose an active Agent from a team you manage.");
  } else {
    const membership = await activeAgentMembership(user);
    team = membership?.team ?? null;
    agent = membership?.agent ?? null;
    if (input.agentId && input.agentId !== agent?.id) throw new PlatformError(403, "Agents can only create links attributed to their own membership.");
  }
  if (!team || !agent) throw new PlatformError(403, "An active Agent membership is required.");
  if (!agent || team.status !== "active" || agent.status !== "active") throw new PlatformError(403, "This Agent or team is not active.");
  const [tree] = await db.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, input.treeId), eq(workflowRecords.module, "trees"),
  ));
  if (!tree) throw new PlatformError(404, "Tree not found.");
  const offer = (await treeOffers(tree)).find((item) => item.id === input.offerId);
  if (!offer) throw new PlatformError(409, "This scheme is not currently approved for the selected tree.");
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 86400_000);
  const [intent] = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [currentAgent] = await tx.select().from(salesAgents).where(and(
      eq(salesAgents.id, agent.id), eq(salesAgents.status, "active"),
    )).for("update");
    const [currentTeam] = await tx.select().from(salesTeams).where(and(
      eq(salesTeams.id, team.id), eq(salesTeams.status, "active"),
    )).for("update");
    if (!currentAgent || !currentTeam) throw new PlatformError(403, "This Agent or team is no longer active.");
    return tx.insert(salesBookingIntents).values({
      tokenHash, teamId: team.id, agentId: agent.id, treeId: tree.id, approvalId: offer.id,
      commissionRateBps: currentTeam.commissionRateBps, agentShareBps: currentAgent.shareBps,
      expiresAt, createdBy: user.id,
    }).returning();
  });
  const checkoutUrl = `/checkout/${encodeURIComponent(tree.id)}?offer=${encodeURIComponent(offer.id)}&sales=${encodeURIComponent(token)}`;
  res.status(201).json(CreateSalesBookingIntentResponse.parse({ id: intent.id, checkoutUrl, expiresAt: expiresAt.toISOString() }));
});

router.get("/v1/sales/commission", identify, async (req, res): Promise<void> => {
  const user = actor(req), query = GetSalesCommissionQueryParams.parse(req.query);
  const { team } = await memberTeam(user, query.teamId);
  res.setHeader("Cache-Control", "no-store");
  res.json(GetSalesCommissionResponse.parse(await commissionTotals(user.id, { ...query, teamId: team.id })));
});

router.get("/v1/sales/withdrawals", identify, async (req, res): Promise<void> => {
  const user = actor(req), query = ListSalesWithdrawalsQueryParams.parse(req.query), { team, agent } = await memberTeam(user, query.teamId);
  const canReviewTeam = isSuperAdmin(user) || can(user, ["team-head"], team.id);
  const bounds = salesDateBounds(query.from, query.to);
  const clauses: (SQL | undefined)[] = [
    eq(salesCommissionWithdrawals.teamId, team.id),
    canReviewTeam ? undefined : eq(salesCommissionWithdrawals.userId, user.id),
    query.status ? eq(salesCommissionWithdrawals.status, query.status) : undefined,
    bounds.start ? gte(salesCommissionWithdrawals.requestedAt, bounds.start) : undefined,
    bounds.end ? lt(salesCommissionWithdrawals.requestedAt, bounds.end) : undefined,
  ];
  if (query.agentId) {
    if (canReviewTeam) {
      const [teamAgent] = await db.select({ id: salesAgents.id, userId: salesAgents.userId }).from(salesAgents).where(and(
        eq(salesAgents.id, query.agentId), eq(salesAgents.teamId, team.id),
      ));
      const requestedAgentId = resolveRequestedSalesAgent(
        query.agentId, teamAgent?.id, "That Agent is outside your authorized sales team.",
      );
      if (requestedAgentId && teamAgent) clauses.push(eq(salesCommissionWithdrawals.userId, teamAgent.userId));
    } else {
      resolveRequestedSalesAgent(query.agentId, agent?.id, "You can only view your own withdrawal history.");
    }
  }
  const where = and(...clauses);
  const [rows, [total]] = await Promise.all([
    db.select().from(salesCommissionWithdrawals).where(where)
      .orderBy(desc(salesCommissionWithdrawals.requestedAt), desc(salesCommissionWithdrawals.id))
      .limit(query.pageSize).offset(pageOffset(query.page, query.pageSize)),
    db.select({ n: count() }).from(salesCommissionWithdrawals).where(where),
  ]);
  res.setHeader("Cache-Control", "no-store");
  res.json(ListSalesWithdrawalsResponse.parse({
    items: await Promise.all(rows.map(getWithdrawalDTO)),
    total: Number(total?.n ?? 0), page: query.page, pageSize: query.pageSize,
  }));
});

router.get("/v1/sales/withdrawals.csv", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  const { teamId } = ListSalesWithdrawalsQueryParams.parse(req.query);
  if (!teamId) throw new PlatformError(400, "A sales team is required for this export.");
  const { team } = await memberTeam(user, teamId);
  const canReviewTeam = isSuperAdmin(user) || can(user, ["team-head"], team.id);
  const rows = canReviewTeam
    ? await db.select().from(salesCommissionWithdrawals).where(eq(salesCommissionWithdrawals.teamId, team.id)).orderBy(desc(salesCommissionWithdrawals.requestedAt), desc(salesCommissionWithdrawals.id))
    : await db.select().from(salesCommissionWithdrawals).where(and(
      eq(salesCommissionWithdrawals.userId, user.id), eq(salesCommissionWithdrawals.teamId, team.id),
    )).orderBy(desc(salesCommissionWithdrawals.requestedAt), desc(salesCommissionWithdrawals.id));
  const entries = await Promise.all(rows.map(getWithdrawalDTO));
  const headers = ["Request ID", "Team", "Member", "Amount (paise)", "Status", "Requested at", "Reviewed at", "Paid at", "Payout reference", "Request reason", "Decision reason"];
  const lines = [headers, ...entries.map((entry) => [
    entry.id, entry.teamName, entry.userName, entry.amountPaise, entry.status, entry.requestedAt,
    entry.reviewedAt, entry.paidAt, entry.payoutReference, entry.requestReason, entry.decisionReason,
  ])].map((row) => row.map(csvCell).join(","));
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="sales-withdrawals.csv"');
  res.send(`\uFEFF${lines.join("\r\n")}`);
});

router.post("/v1/sales/withdrawals", identify, async (req, res): Promise<void> => {
  const user = actor(req), input = RequestSalesWithdrawalBody.parse(req.body);
  requireMfa(user);
  const { team } = await memberTeam(user, input.teamId);
  const created = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [existing] = await tx.select().from(salesCommissionWithdrawals).where(and(
      eq(salesCommissionWithdrawals.userId, user.id), eq(salesCommissionWithdrawals.idempotencyKey, input.idempotencyKey),
    ));
    if (existing) {
      if (existing.amountPaise !== input.amountPaise || existing.teamId !== team.id) {
        throw new PlatformError(409, "This withdrawal reference was already used for a different amount or team.");
      }
      return existing;
    }
    const [settings] = await tx.select().from(salesCommissionSettings).where(eq(salesCommissionSettings.id, "default"));
    if (!settings) throw new PlatformError(409, "The Super Admin must configure withdrawal rules before requests can be submitted.");
    if (input.amountPaise < settings.minimumWithdrawalPaise) throw new PlatformError(409, "The request is below the configured minimum withdrawal amount.");
    const [ledgerTotals] = await tx.select({ amount: sql<number>`COALESCE(SUM(${salesCommissionLedger.amountPaise}), 0)::int` })
      .from(salesCommissionLedger).where(and(
        eq(salesCommissionLedger.userId, user.id),
        eq(salesCommissionLedger.teamId, team.id),
        sql`${salesCommissionLedger.availableAt} <= now()`,
      ));
    const [withdrawalTotals] = await tx.select({
      amount: sql<number>`COALESCE(SUM(${salesCommissionWithdrawals.amountPaise}), 0)::int`,
    }).from(salesCommissionWithdrawals).where(and(
      eq(salesCommissionWithdrawals.userId, user.id),
      eq(salesCommissionWithdrawals.teamId, team.id),
      inArray(salesCommissionWithdrawals.status, ["requested", "approved"]),
    ));
    const availablePaise = Number(ledgerTotals?.amount ?? 0) - Number(withdrawalTotals?.amount ?? 0);
    if (input.amountPaise > availablePaise) throw new PlatformError(409, "The requested amount exceeds your matured, unreserved commission balance.");
    const [row] = await tx.insert(salesCommissionWithdrawals).values({
      teamId: team.id, userId: user.id, amountPaise: input.amountPaise,
      idempotencyKey: input.idempotencyKey, requestReason: input.requestReason.trim(),
    }).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: row.id, action: "sales-withdrawal-requested",
      reason: input.requestReason.trim(), after: { amountPaise: row.amountPaise, teamId: team.id },
    });
    return row;
  });
  res.status(201).json(RequestSalesWithdrawalResponse.parse(await getWithdrawalDTO(created)));
});

router.get("/v1/administration/sales-withdrawals", identify, async (req, res): Promise<void> => {
  const user = actor(req), query = ListAdminSalesWithdrawalsQueryParams.parse(req.query);
  if (!canReviewGlobalSalesWithdrawals(user.grants)) throw new PlatformError(403, "Finance access is required to review withdrawals.");
  const bounds = salesDateBounds(query.from, query.to);
  const clauses: (SQL | undefined)[] = [
    query.status ? eq(salesCommissionWithdrawals.status, query.status) : undefined,
    bounds.start ? gte(salesCommissionWithdrawals.requestedAt, bounds.start) : undefined,
    bounds.end ? lt(salesCommissionWithdrawals.requestedAt, bounds.end) : undefined,
  ];
  if (query.agentId) {
    const [agent] = await db.select({ userId: salesAgents.userId }).from(salesAgents).where(eq(salesAgents.id, query.agentId));
    if (!agent) throw new PlatformError(404, "Agent not found.");
    clauses.push(eq(salesCommissionWithdrawals.userId, agent.userId));
  }
  const where = and(...clauses);
  const [rows, [total]] = await Promise.all([
    db.select().from(salesCommissionWithdrawals).where(where)
      .orderBy(desc(salesCommissionWithdrawals.requestedAt), desc(salesCommissionWithdrawals.id))
      .limit(query.pageSize).offset(pageOffset(query.page, query.pageSize)),
    db.select({ n: count() }).from(salesCommissionWithdrawals).where(where),
  ]);
  res.setHeader("Cache-Control", "no-store");
  res.json(ListAdminSalesWithdrawalsResponse.parse({
    items: await Promise.all(rows.map(getWithdrawalDTO)),
    total: Number(total?.n ?? 0), page: query.page, pageSize: query.pageSize,
  }));
});

router.post("/v1/administration/sales-withdrawals/:withdrawalId/decision", identify, async (req, res): Promise<void> => {
  const user = actor(req), withdrawalId = req.params.withdrawalId as string, input = DecideSalesWithdrawalBody.parse(req.body);
  requireMfa(user);
  if (!canReviewGlobalSalesWithdrawals(user.grants)) throw new PlatformError(403, "Finance access is required to process withdrawals.");
  const changed = await db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [current] = await tx.select().from(salesCommissionWithdrawals).where(eq(salesCommissionWithdrawals.id, withdrawalId)).for("update");
    if (!current) throw new PlatformError(404, "Withdrawal request not found.");
    if (current.userId === user.id) throw new PlatformError(403, "You cannot review or mark your own withdrawal as paid.");
    if (input.action === "approve" && current.status !== "requested") throw new PlatformError(409, "Only a requested withdrawal can be approved.");
    if (input.action === "reject" && !["requested", "approved"].includes(current.status)) throw new PlatformError(409, "This withdrawal can no longer be rejected.");
    if (input.action === "paid" && (current.status !== "approved" || !input.payoutReference?.trim())) {
      throw new PlatformError(409, "Record the manual payout reference after approving the withdrawal.");
    }
    if (input.action === "approve") {
      const [matured] = await tx.select({
        amount: sql<number>`COALESCE(SUM(${salesCommissionLedger.amountPaise}), 0)::int`,
      }).from(salesCommissionLedger).where(and(
        eq(salesCommissionLedger.userId, current.userId),
        sql`${salesCommissionLedger.availableAt} <= now()`,
      ));
      const [reserved] = await tx.select({
        amount: sql<number>`COALESCE(SUM(${salesCommissionWithdrawals.amountPaise}), 0)::int`,
      }).from(salesCommissionWithdrawals).where(and(
        eq(salesCommissionWithdrawals.userId, current.userId),
        inArray(salesCommissionWithdrawals.status, ["requested", "approved"]),
      ));
      if (Number(matured?.amount ?? 0) - Number(reserved?.amount ?? 0) < 0) {
        throw new PlatformError(409, "Refunds or reversals reduced the balance. Reject this request before approving another withdrawal.");
      }
    }
    const now = new Date();
    const status = input.action === "paid" ? "paid" : input.action === "approve" ? "approved" : "rejected";
    const [row] = await tx.update(salesCommissionWithdrawals).set({
      status, decisionReason: input.reason.trim(), payoutReference: input.action === "paid" ? input.payoutReference!.trim() : current.payoutReference,
      reviewedBy: user.id, reviewedAt: now, paidAt: input.action === "paid" ? now : current.paidAt,
    }).where(eq(salesCommissionWithdrawals.id, current.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "sales", recordId: row.id,
      action: `sales-withdrawal-${status}`,
      reason: input.reason.trim(),
      before: { status: current.status }, after: { status, payoutReference: row.payoutReference },
    });
    if (input.action === "paid") {
      await tx.insert(salesCommissionLedger).values({
        teamId: row.teamId, userId: row.userId, orderId: null, kind: "withdrawn",
        amountPaise: -row.amountPaise, availableAt: now, sourceKey: `withdrawal:${row.id}`,
        reason: `Manual payout recorded${row.payoutReference ? ` (${row.payoutReference})` : ""}`,
      }).onConflictDoNothing();
    }
    return row;
  });
  res.json(DecideSalesWithdrawalResponse.parse(await getWithdrawalDTO(changed)));
});

export default router;
