import { Router, type IRouter } from "express";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  adoptionOrders, adoptionRefundRequests, db, platformUsers, workflowRecords, auditEvents,
} from "@workspace/db";
import {
  DecideAdoptionRefundRequestBody, ExecuteAdoptionRefundResponse,
  ListAdminAdoptionRefundRequestsResponse, ListOwnAdoptionRefundRequestsResponse,
  ReconcileAdoptionRefundBody, RequestAdoptionRefundBody, RequestAdoptionRefundResponse,
} from "@workspace/api-zod";
import { actor, can, identify, PlatformError, requireMfa } from "../lib/platform/access";
import { commerceLock, ownOrder } from "../lib/platform/adoption-orders";
import { paymentAvailability, razorpayRequest } from "../lib/platform/razorpay";
import { recordSalesCommissionRefund } from "../lib/platform/team-sales-refunds";

const router: IRouter = Router();
const reservedStatuses = ["requested", "approved", "submitting", "provider-pending", "processed", "review-required"];

function canReviewRefunds(user: ReturnType<typeof actor>) {
  return can(user, ["finance", "administrator", "super-administrator"]);
}

type RefundRow = typeof adoptionRefundRequests.$inferSelect;

async function refundDto(row: RefundRow) {
  const [[person], [tree]] = await Promise.all([
    db.select({ displayName: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, row.customerId)),
    db.select({ title: workflowRecords.title }).from(workflowRecords)
      .innerJoin(adoptionOrders, eq(adoptionOrders.treeId, workflowRecords.id))
      .where(eq(adoptionOrders.id, row.orderId)),
  ]);
  return RequestAdoptionRefundResponse.parse({
    id: row.id, orderId: row.orderId, customerName: person?.displayName ?? "Customer",
    treeName: tree?.title ?? "Tree", amountPaise: row.amountPaise, status: row.status,
    requestReason: row.requestReason, decisionReason: row.decisionReason,
    providerStatus: row.providerStatus, providerRefundId: row.providerRefundId,
    requestedAt: row.requestedAt.toISOString(), reviewedAt: row.reviewedAt?.toISOString() ?? null,
    processedAt: row.processedAt?.toISOString() ?? null,
    message: row.lastError ?? statusMessage(row.status),
  });
}

function statusMessage(status: string) {
  if (status === "requested") return "Your request is waiting for staff review. A request is not a refund approval.";
  if (status === "approved") return "Your request was approved and is awaiting provider submission.";
  if (status === "submitting") return "The provider submission is in progress. Do not submit another request.";
  if (status === "provider-pending") return "The provider has accepted the request; final settlement is pending.";
  if (status === "processed") return "The provider confirmed the refund.";
  if (status === "failed") return "The provider declined the refund. Contact support if you need help.";
  if (status === "review-required") return "The provider result needs manual reconciliation. Do not submit another refund.";
  if (status === "rejected") return "The request was not approved. See the staff reason below.";
  return "Refund status is being checked.";
}

router.get("/v1/adoption-orders/:orderId/refund-requests", identify, async (req, res): Promise<void> => {
  const user = actor(req), order = await ownOrder(req.params.orderId as string, user.id);
  const rows = await db.select().from(adoptionRefundRequests)
    .where(eq(adoptionRefundRequests.orderId, order.id)).orderBy(desc(adoptionRefundRequests.requestedAt));
  res.setHeader("Cache-Control", "no-store");
  res.json(ListOwnAdoptionRefundRequestsResponse.parse(await Promise.all(rows.map(refundDto))));
});

router.post("/v1/adoption-orders/:orderId/refund-requests", identify, async (req, res): Promise<void> => {
  const user = actor(req), orderId = req.params.orderId as string;
  const input = RequestAdoptionRefundBody.parse(req.body);
  const created = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [existing] = await tx.select().from(adoptionRefundRequests).where(and(
      eq(adoptionRefundRequests.customerId, user.id), eq(adoptionRefundRequests.idempotencyKey, input.idempotencyKey),
    ));
    if (existing) {
      if (existing.orderId !== orderId || existing.amountPaise !== input.amountPaise || existing.requestReason !== input.requestReason.trim()) {
        throw new PlatformError(409, "This request reference was already used for different refund details.");
      }
      return existing;
    }
    const [order] = await tx.select().from(adoptionOrders).where(and(
      eq(adoptionOrders.id, orderId), eq(adoptionOrders.customerId, user.id),
    )).for("update");
    if (!order) throw new PlatformError(404, "Adoption order not found.");
    if (order.mode !== "live" || !order.paymentId || !["active", "payment-review"].includes(order.state)) {
      throw new PlatformError(409, "Only a captured live adoption payment can have a refund request.");
    }
    const [reserved] = await tx.select({
      amount: sql<number>`COALESCE(SUM(${adoptionRefundRequests.amountPaise}), 0)::int`,
    }).from(adoptionRefundRequests).where(and(
      eq(adoptionRefundRequests.orderId, order.id),
      inArray(adoptionRefundRequests.status, reservedStatuses),
    ));
    const remainingPaise = order.totalPaise - Number(reserved?.amount ?? 0);
    if (input.amountPaise > remainingPaise) {
      throw new PlatformError(409, "The request exceeds the payment amount not already reserved or refunded.");
    }
    const [row] = await tx.insert(adoptionRefundRequests).values({
      orderId: order.id, customerId: user.id, amountPaise: input.amountPaise,
      idempotencyKey: input.idempotencyKey, requestReason: input.requestReason.trim(),
    }).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: order.id, action: "refund-requested",
      reason: input.requestReason.trim(), after: { refundRequestId: row.id, amountPaise: row.amountPaise },
    });
    return row;
  });
  res.status(201).json(RequestAdoptionRefundResponse.parse(await refundDto(created)));
});

router.get("/v1/administration/adoption-refunds", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  if (!canReviewRefunds(user)) throw new PlatformError(403, "Finance or administrator access is required.");
  const rows = await db.select().from(adoptionRefundRequests)
    .orderBy(desc(adoptionRefundRequests.requestedAt)).limit(300);
  res.setHeader("Cache-Control", "no-store");
  res.json(ListAdminAdoptionRefundRequestsResponse.parse(await Promise.all(rows.map(refundDto))));
});

router.post("/v1/administration/adoption-refunds/:refundRequestId/decision", identify, async (req, res): Promise<void> => {
  const user = actor(req), refundRequestId = req.params.refundRequestId as string;
  const input = DecideAdoptionRefundRequestBody.parse(req.body);
  requireMfa(user);
  if (!canReviewRefunds(user)) throw new PlatformError(403, "Finance or administrator access is required.");
  const changed = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [row] = await tx.select().from(adoptionRefundRequests)
      .where(eq(adoptionRefundRequests.id, refundRequestId)).for("update");
    if (!row) throw new PlatformError(404, "Refund request not found.");
    if (row.customerId === user.id) throw new PlatformError(403, "You cannot review your own refund request.");
    if (row.status !== "requested") throw new PlatformError(409, "Only a new refund request can be approved or rejected.");
    const [updated] = await tx.update(adoptionRefundRequests).set({
      status: input.action === "approve" ? "approved" : "rejected",
      decisionReason: input.reason.trim(), reviewerId: user.id, reviewedAt: new Date(), updatedAt: new Date(),
    }).where(eq(adoptionRefundRequests.id, row.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: row.orderId,
      action: input.action === "approve" ? "refund-approved" : "refund-rejected",
      reason: input.reason.trim(), before: { refundRequestId: row.id, status: row.status },
      after: { refundRequestId: row.id, status: updated.status, amountPaise: row.amountPaise },
    });
    return updated;
  });
  res.json(await refundDto(changed));
});

router.post("/v1/administration/adoption-refunds/:refundRequestId/execute", identify, async (req, res): Promise<void> => {
  const user = actor(req), refundRequestId = req.params.refundRequestId as string;
  requireMfa(user);
  if (!canReviewRefunds(user)) throw new PlatformError(403, "Finance or administrator access is required.");
  if (paymentAvailability().mode !== "live") {
    throw new PlatformError(409, "Provider refund submission requires the live Razorpay account that received the payment.");
  }
  const submission = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [row] = await tx.select().from(adoptionRefundRequests)
      .where(eq(adoptionRefundRequests.id, refundRequestId)).for("update");
    if (!row) throw new PlatformError(404, "Refund request not found.");
    if (row.customerId === user.id) throw new PlatformError(403, "You cannot execute your own refund request.");
    if (row.reviewerId === user.id) throw new PlatformError(403, "A different staff member must submit an approved refund.");
    if (row.status !== "approved") throw new PlatformError(409, "Only an approved refund can be sent to the provider.");
    const [order] = await tx.select().from(adoptionOrders).where(eq(adoptionOrders.id, row.orderId)).for("update");
    if (!order?.paymentId || order.mode !== "live") throw new PlatformError(409, "The original live payment could not be verified.");
    const [other] = await tx.select({ id: adoptionRefundRequests.id }).from(adoptionRefundRequests).where(and(
      eq(adoptionRefundRequests.orderId, order.id),
      inArray(adoptionRefundRequests.status, ["submitting", "provider-pending", "review-required"]),
    ));
    if (other) throw new PlatformError(409, "Another refund for this payment is unresolved. Reconcile it before sending another.");
    const [reserved] = await tx.select({
      amount: sql<number>`COALESCE(SUM(${adoptionRefundRequests.amountPaise}), 0)::int`,
    }).from(adoptionRefundRequests).where(and(
      eq(adoptionRefundRequests.orderId, order.id),
      inArray(adoptionRefundRequests.status, reservedStatuses),
    ));
    if (Number(reserved?.amount ?? 0) > order.totalPaise) {
      throw new PlatformError(409, "The approved refund exceeds the remaining captured balance.");
    }
    const [updated] = await tx.update(adoptionRefundRequests).set({
      status: "submitting", lastError: null, updatedAt: new Date(),
    }).where(eq(adoptionRefundRequests.id, row.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: row.orderId, action: "refund-provider-submission-started",
      reason: "Finance initiated the previously approved refund once",
      after: { refundRequestId: row.id, paymentId: order.paymentId, amountPaise: row.amountPaise },
    });
    return { row: updated, paymentId: order.paymentId };
  });

  let provider: { id: string; payment_id: string; amount: number; status: string };
  try {
    provider = await razorpayRequest(`/payments/${encodeURIComponent(submission.paymentId)}/refund`, {
      amount: submission.row.amountPaise,
      notes: { adoption_refund_request_id: submission.row.id },
    });
    if (!/^rfnd_[A-Za-z0-9]+$/.test(provider.id) || provider.payment_id !== submission.paymentId ||
      provider.amount !== submission.row.amountPaise || !["pending", "processed", "failed"].includes(provider.status)) {
      throw new Error("Provider returned an inconsistent refund record.");
    }
  } catch {
    const [updated] = await db.update(adoptionRefundRequests).set({
      status: "review-required",
      lastError: "The provider result could not be confirmed. Check the Razorpay dashboard before retrying.",
      updatedAt: new Date(),
    }).where(and(
      eq(adoptionRefundRequests.id, submission.row.id),
      eq(adoptionRefundRequests.status, "submitting"),
    )).returning();
    if (!updated) {
      const [current] = await db.select().from(adoptionRefundRequests).where(eq(adoptionRefundRequests.id, submission.row.id));
      if (current?.status !== "processed" && current?.status !== "provider-pending") {
        throw new PlatformError(502, "The provider result is uncertain. Reconcile it before attempting another refund.");
      }
    } else {
      await db.insert(auditEvents).values({
        actorId: user.id, module: "adoptions", recordId: submission.row.orderId, action: "refund-provider-result-uncertain",
        reason: "Provider response was unavailable or inconsistent; automatic resubmission is blocked",
        after: { refundRequestId: updated.id, paymentId: submission.paymentId, amountPaise: updated.amountPaise },
      });
    }
    const [current] = await db.select().from(adoptionRefundRequests).where(eq(adoptionRefundRequests.id, submission.row.id));
    res.status(202).json(ExecuteAdoptionRefundResponse.parse(await refundDto(current!)));
    return;
  }

  const status = provider.status === "processed" ? "processed"
    : provider.status === "failed" ? "failed" : "provider-pending";
  const [updated] = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [current] = await tx.select().from(adoptionRefundRequests)
      .where(eq(adoptionRefundRequests.id, submission.row.id)).for("update");
    if (!current) throw new PlatformError(404, "Refund request not found.");
    if (current.providerRefundId && current.providerRefundId !== provider.id) {
      const [review] = await tx.update(adoptionRefundRequests).set({
        status: "review-required", lastError: "Provider identifiers did not match. Reconcile this refund before proceeding.",
        updatedAt: new Date(),
      }).where(eq(adoptionRefundRequests.id, current.id)).returning();
      return [review];
    }
    const finalStatus = ["processed", "failed", "review-required"].includes(current.status) ? current.status : status;
    const [saved] = await tx.update(adoptionRefundRequests).set({
      status: finalStatus,
      providerRefundId: provider.id, providerStatus: current.providerStatus && finalStatus !== "submitting" ? current.providerStatus : provider.status,
      processedAt: finalStatus === "processed" ? current.processedAt ?? new Date() : current.processedAt,
      lastError: null, updatedAt: new Date(),
    }).where(eq(adoptionRefundRequests.id, current.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: current.orderId, action: "refund-provider-response-recorded",
      reason: "Saved the provider refund result for reconciliation",
      after: { refundRequestId: saved.id, providerRefundId: provider.id, providerStatus: provider.status, amountPaise: saved.amountPaise },
    });
    return [saved];
  });
  if (status === "processed") {
    try { await recordSalesCommissionRefund(provider.id, provider.payment_id, provider.amount); }
    catch (error) { req.log.error({ event: "refund-commission-reconciliation-failed", refundRequestId: updated!.id }, "Refund is processed; commission reversal will be reconciled by replay or operations review"); }
  }
  res.json(ExecuteAdoptionRefundResponse.parse(await refundDto(updated!)));
});

router.post("/v1/administration/adoption-refunds/:refundRequestId/reconcile", identify, async (req, res): Promise<void> => {
  const user = actor(req), refundRequestId = req.params.refundRequestId as string;
  const input = ReconcileAdoptionRefundBody.parse(req.body);
  requireMfa(user);
  if (!canReviewRefunds(user)) throw new PlatformError(403, "Finance or administrator access is required.");
  const reconciled = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [row] = await tx.select().from(adoptionRefundRequests)
      .where(eq(adoptionRefundRequests.id, refundRequestId)).for("update");
    if (!row) throw new PlatformError(404, "Refund request not found.");
    if (row.customerId === user.id) throw new PlatformError(403, "You cannot reconcile your own refund request.");
    if (!["submitting", "provider-pending", "review-required"].includes(row.status)) {
      throw new PlatformError(409, "Only an unresolved provider submission can be reconciled.");
    }
    if (row.status === "submitting" && Date.now() - row.updatedAt.getTime() < 60_000) {
      throw new PlatformError(409, "Wait for the provider request to finish before reconciling its result.");
    }
    const [order] = await tx.select().from(adoptionOrders).where(eq(adoptionOrders.id, row.orderId)).for("update");
    if (!order?.paymentId || order.mode !== "live") throw new PlatformError(409, "The original live payment could not be verified.");

    if (input.action === "confirmed-not-created" && row.providerRefundId) {
      throw new PlatformError(409, "A provider refund is already recorded. Reconcile its provider status instead.");
    }
    if (input.action !== "confirmed-not-created") {
      if (!input.providerRefundId) throw new PlatformError(400, "Enter the refund ID shown in the Razorpay dashboard.");
      if (row.providerRefundId && row.providerRefundId !== input.providerRefundId) {
        throw new PlatformError(409, "This request already has a different provider refund ID. Escalate it for review.");
      }
      const [duplicate] = await tx.select({ id: adoptionRefundRequests.id }).from(adoptionRefundRequests)
        .where(eq(adoptionRefundRequests.providerRefundId, input.providerRefundId));
      if (duplicate && duplicate.id !== row.id) throw new PlatformError(409, "That provider refund ID is already attached to another request.");
    }

    const status = input.action === "confirmed-not-created" ? "approved"
      : input.action === "processed" ? "processed"
      : input.action === "failed" ? "failed" : "provider-pending";
    const [updated] = await tx.update(adoptionRefundRequests).set({
      status, providerRefundId: input.action === "confirmed-not-created" ? null : input.providerRefundId!,
      providerStatus: input.action === "confirmed-not-created" ? null : status === "provider-pending" ? "pending" : status,
      decisionReason: `Manual provider reconciliation: ${input.reason.trim()}`,
      reviewerId: user.id, reviewedAt: new Date(),
      processedAt: status === "processed" ? new Date() : row.processedAt,
      lastError: null, updatedAt: new Date(),
    }).where(eq(adoptionRefundRequests.id, row.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: row.orderId, action: "refund-manually-reconciled",
      reason: input.reason.trim(), before: { refundRequestId: row.id, status: row.status, providerRefundId: row.providerRefundId },
      after: { refundRequestId: row.id, status: updated.status, providerRefundId: updated.providerRefundId, amountPaise: row.amountPaise },
    });
    return { row: updated, paymentId: order.paymentId };
  });
  if (reconciled.row.status === "processed" && reconciled.row.providerRefundId) {
    try { await recordSalesCommissionRefund(reconciled.row.providerRefundId, reconciled.paymentId, reconciled.row.amountPaise); }
    catch { req.log.error({ event: "refund-manual-commission-reconciliation-failed", refundRequestId }, "Refund is confirmed; commission reversal needs operations review"); }
  }
  res.json(await refundDto(reconciled.row));
});

export async function recordAdoptionRefundWebhook(refundId: string, paymentId: string, amountPaise: number, providerStatus: string) {
  if (!/^rfnd_[A-Za-z0-9]+$/.test(refundId) || !/^pay_[A-Za-z0-9]+$/.test(paymentId) ||
    !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || !["pending", "processed", "failed"].includes(providerStatus)) {
    throw new PlatformError(400, "Invalid provider refund update.");
  }
  const [order] = await db.select().from(adoptionOrders).where(eq(adoptionOrders.paymentId, paymentId));
  if (!order) return false;
  const [matched] = await db.select().from(adoptionRefundRequests).where(and(
    eq(adoptionRefundRequests.providerRefundId, refundId),
    eq(adoptionRefundRequests.orderId, order.id),
  )).limit(1);
  const [request] = matched ? [matched] : await db.select().from(adoptionRefundRequests).where(and(
    eq(adoptionRefundRequests.orderId, order.id), eq(adoptionRefundRequests.amountPaise, amountPaise),
    inArray(adoptionRefundRequests.status, ["submitting", "review-required"]),
    isNull(adoptionRefundRequests.providerRefundId),
  )).orderBy(desc(adoptionRefundRequests.requestedAt)).limit(1);
  if (request) {
    await db.transaction(async (tx) => {
      await tx.execute(commerceLock);
      const [current] = await tx.select().from(adoptionRefundRequests).where(eq(adoptionRefundRequests.id, request.id)).for("update");
      if (!current || current.amountPaise !== amountPaise || (current.providerRefundId && current.providerRefundId !== refundId)) {
        if (current) await tx.update(adoptionRefundRequests).set({
          status: "review-required", lastError: "Provider refund does not match the saved request. Reconcile before retrying.",
          updatedAt: new Date(),
        }).where(eq(adoptionRefundRequests.id, current.id));
        return;
      }
      if (["processed", "failed"].includes(current.status) && current.status !== providerStatus) {
        await tx.update(adoptionRefundRequests).set({
          status: "review-required",
          lastError: "Provider events conflict with the saved terminal status. Reconcile in Razorpay before proceeding.",
          updatedAt: new Date(),
        }).where(eq(adoptionRefundRequests.id, current.id));
        return;
      }
      await tx.update(adoptionRefundRequests).set({
        providerRefundId: refundId, providerStatus,
        status: providerStatus === "processed" ? "processed" : providerStatus === "failed" ? "failed" : "provider-pending",
        processedAt: providerStatus === "processed" ? new Date() : current.processedAt,
        lastError: null, updatedAt: new Date(),
      }).where(eq(adoptionRefundRequests.id, current.id));
    });
  }
  if (providerStatus === "processed") {
    await recordSalesCommissionRefund(refundId, paymentId, amountPaise);
  }
  return !!request;
}

export default router;
