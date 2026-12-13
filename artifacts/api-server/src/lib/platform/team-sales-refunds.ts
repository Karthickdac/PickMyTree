import { and, eq, sql } from "drizzle-orm";
import {
  db, adoptionOrders, auditEvents, salesCommissionLedger,
  salesCommissionRefunds, salesOrderAttributions, salesAgents, salesTeams,
} from "@workspace/db";
import { PlatformError } from "./access";

const salesLock = sql`SELECT pg_advisory_xact_lock(73421893)`;

export async function recordSalesCommissionRefund(providerRefundId: string, paymentId: string, amountPaise: number) {
  if (!/^rfnd_[A-Za-z0-9]+$/.test(providerRefundId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
    !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new PlatformError(400, "The provider refund details are invalid.");
  }
  return db.transaction(async (tx) => {
    await tx.execute(salesLock);
    const [order] = await tx.select().from(adoptionOrders).where(eq(adoptionOrders.paymentId, paymentId));
    if (!order || order.mode !== "live") return { recorded: false };
    const [attribution] = await tx.select().from(salesOrderAttributions)
      .where(eq(salesOrderAttributions.orderId, order.id));
    if (!attribution) return { recorded: false };
    const [created] = await tx.insert(salesCommissionRefunds).values({
      orderId: order.id, providerRefundId, amountPaise,
    }).onConflictDoNothing().returning();
    if (!created) return { recorded: false };

    const refunds = await tx.select({ amountPaise: salesCommissionRefunds.amountPaise })
      .from(salesCommissionRefunds).where(eq(salesCommissionRefunds.orderId, order.id));
    const totalRefundedPaise = refunds.reduce((sum, item) => sum + item.amountPaise, 0);
    if (totalRefundedPaise > order.totalPaise) {
      throw new PlatformError(409, "Recorded provider refunds exceed the captured order amount.");
    }

    const [team] = await tx.select().from(salesTeams).where(eq(salesTeams.id, attribution.teamId));
    const [agent] = await tx.select().from(salesAgents).where(eq(salesAgents.id, attribution.agentId));
    if (!team || !agent) throw new PlatformError(409, "Sales attribution is incomplete; the refund needs staff review.");
    const poolToReverse = Math.floor(totalRefundedPaise * attribution.commissionRateBps / 10000);
    const agentToReverse = Math.floor(poolToReverse * attribution.agentShareBps / 10000);
    const headToReverse = poolToReverse - agentToReverse;
    const previousReversals = await tx.select({
      userId: salesCommissionLedger.userId,
      amount: sql<number>`COALESCE(SUM(${salesCommissionLedger.amountPaise}), 0)::int`,
    }).from(salesCommissionLedger).where(and(
      eq(salesCommissionLedger.orderId, order.id), eq(salesCommissionLedger.kind, "reversal"),
    )).groupBy(salesCommissionLedger.userId);
    const reversedFor = (userId: string) => Math.max(0, -(Number(previousReversals.find((row) => row.userId === userId)?.amount ?? 0)));
    const headDelta = Math.max(0, headToReverse - reversedFor(team.teamHeadId));
    const agentDelta = Math.max(0, agentToReverse - reversedFor(agent.userId));
    const now = new Date();
    if (headDelta) await tx.insert(salesCommissionLedger).values({
      teamId: team.id, userId: team.teamHeadId, orderId: order.id, kind: "reversal",
      amountPaise: -headDelta, availableAt: now, sourceKey: `${providerRefundId}:team-head`,
      reason: "Commission reversal for a verified customer refund",
    }).onConflictDoNothing();
    if (agentDelta) await tx.insert(salesCommissionLedger).values({
      teamId: team.id, userId: agent.userId, orderId: order.id, kind: "reversal",
      amountPaise: -agentDelta, availableAt: now, sourceKey: `${providerRefundId}:agent`,
      reason: "Commission reversal for a verified customer refund",
    }).onConflictDoNothing();
    await tx.insert(auditEvents).values({
      actorId: order.customerId, module: "sales", recordId: order.id, action: "sales-commission-reversed",
      reason: "Verified provider refund created compensating commission ledger entries",
      after: { providerRefundId, paymentId, amountPaise, totalRefundedPaise, headDelta, agentDelta },
    });
    return { recorded: true, headDelta, agentDelta };
  });
}
