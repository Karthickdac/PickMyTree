import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, gt, inArray, isNull, isNotNull, sql } from "drizzle-orm";
import {
  db, workflowRecords, adoptionApprovals, adoptionOrders, auditEvents, type AdoptionOrderRecord,
  salesAgents, salesBookingIntents, salesCommissionLedger, salesCommissionSettings,
  salesOrderAttributions, salesTeams, officeBookingIntents,
} from "@workspace/db";
import { CreateManagedSchemeBody, GetAdoptionOrderResponse, ReserveAdoptionBody } from "@workspace/api-zod";
import type { z } from "zod";
import { PlatformError, type Actor } from "./access";
import { capacityUsed, offerFromApproval, treeOffers } from "./adoption-eligibility";
import { paymentAvailability, razorpayRequest, type GatewayOrder, type GatewayPayment } from "./razorpay";
import { logger } from "../logger";
import { notify } from "./notifications";

export const commerceLock = sql`SELECT pg_advisory_xact_lock(73421891)`;
export function orderDTO(row: AdoptionOrderRecord) {
  const agreement = row.agreement;
  const expired = row.expiresAt.valueOf() <= Date.now() && ["reserved", "creating-payment", "payment-pending"].includes(row.state);
  const status = expired ? "expired" : row.state;
  const message = status === "active" ? (row.paymentMethod === "cash" ? "The office recorded your cash payment and your adoption is active." : row.mode === "test" ? "The payment simulation was verified. No live adoption or real charge was created." : "Payment was verified and your adoption is active.") :
    status === "payment-review" ? (row.paymentId ? "Payment was received, but this adoption needs staff review. Do not pay again. Contact support with this order reference." : "Payment setup needs review. No adoption has been confirmed. Check with support before creating another payment.") :
    status === "expired" ? "This reservation has expired. If a payment was completed, check its status before starting another order." :
    row.paymentMethod === "cash-pending" ? "Your agreement is recorded. Show this order reference to office staff and pay by cash to activate the adoption. Do not pay online." :
     "Your tree allocation is held until the displayed expiry. Adoption is confirmed only after server verification of captured payment.";
  return GetAdoptionOrderResponse.parse({
    id: row.id, treeId: row.treeId, treeName: row.treeSnapshot.name, treeCode: row.treeSnapshot.treeCode,
    schemeName: agreement.name, schemeVersion: agreement.version, status,
    feePaise: row.feePaise, taxPaise: row.taxPaise, deliveryFeePaise: row.deliveryFeePaise, totalPaise: row.totalPaise,
    fulfilment: row.fulfilment, expiresAt: row.expiresAt.toISOString(), createdAt: row.createdAt.toISOString(),
    activatedAt: row.activatedAt?.toISOString() ?? null, endsAt: row.endsAt?.toISOString() ?? null,
     paymentId: row.paymentId, paymentMode: row.mode, paymentMethod: row.paymentMethod,
     cashReceiptReference: row.cashReceiptReference, agreement, message,
  });
}
export async function ownOrder(id: string, customerId: string) {
  const [row] = await db.select().from(adoptionOrders).where(and(eq(adoptionOrders.id, id), eq(adoptionOrders.customerId, customerId)));
  if (!row) throw new PlatformError(404, "Adoption order not found.");
  return row;
}
export async function reserve(a: Actor, verifiedPhone: string, input: z.infer<typeof ReserveAdoptionBody>) {
  const availability = paymentAvailability();
  if (!availability.acceptingPayments || availability.mode === "unconfigured") throw new PlatformError(503, "Payment collection is not enabled. No reservation or order was created.");
  if (!input.acceptedTerms || input.name.trim().length < 2) throw new PlatformError(400, "Enter your name and explicitly accept the displayed scheme agreement.");
  if (input.fulfilment === "delivery") {
    const address = input.deliveryAddress?.trim() ?? "";
    if (address.length < 10 || address.length > 2000 || !/(?:^|\D)[1-9]\d{5}(?:\D|$)/.test(address))
      throw new PlatformError(400, "Enter your full delivery address with street/town and 6-digit PIN code.");
  }
  return db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [existing] = await tx.select().from(adoptionOrders).where(and(eq(adoptionOrders.customerId, a.id), eq(adoptionOrders.idempotencyKey, input.idempotencyKey)));
    if (existing) {
      if (existing.treeId !== input.treeId || existing.approvalId !== input.offerId || existing.fulfilment !== input.fulfilment ||
        existing.customerName !== input.name.trim() || existing.deliveryAddress !== (input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "")) throw new PlatformError(409, "This request reference was already used for different checkout details.");
      const [attribution] = await tx.select().from(salesOrderAttributions).where(eq(salesOrderAttributions.orderId, existing.id));
      if (input.salesBookingToken && input.officeBookingToken) throw new PlatformError(400, "Use only one assisted booking link.");
      if (input.salesBookingToken) {
        const tokenHash = createHash("sha256").update(input.salesBookingToken).digest("hex");
        const [intent] = await tx.select({ id: salesBookingIntents.id }).from(salesBookingIntents).where(and(
          eq(salesBookingIntents.tokenHash, tokenHash), eq(salesBookingIntents.orderId, existing.id),
          eq(salesBookingIntents.customerId, a.id),
        ));
        if (!intent || !attribution) throw new PlatformError(409, "This sales booking link was not used for this reservation.");
      } else if (attribution) {
        throw new PlatformError(409, "Continue checkout from the Agent's booking link to preserve its attribution.");
      }
      if (input.officeBookingToken) {
        const tokenHash = createHash("sha256").update(input.officeBookingToken).digest("hex");
        const [intent] = await tx.select().from(officeBookingIntents).where(and(
          eq(officeBookingIntents.tokenHash, tokenHash), eq(officeBookingIntents.orderId, existing.id),
          eq(officeBookingIntents.claimedBy, a.id),
        ));
        if (!intent) throw new PlatformError(409, "Continue checkout from the office payment link to preserve its booking details.");
      }
      return existing;
    }
    let salesIntent: typeof salesBookingIntents.$inferSelect | undefined;
    let officeIntent: typeof officeBookingIntents.$inferSelect | undefined;
    if (input.salesBookingToken && input.officeBookingToken) throw new PlatformError(400, "Use only one assisted booking link.");
    if (input.salesBookingToken) {
      if (input.salesBookingToken.length < 40 || input.salesBookingToken.length > 120) throw new PlatformError(400, "This booking link is invalid.");
      const tokenHash = createHash("sha256").update(input.salesBookingToken).digest("hex");
      [salesIntent] = await tx.select().from(salesBookingIntents).where(eq(salesBookingIntents.tokenHash, tokenHash)).for("update");
      if (!salesIntent || salesIntent.status !== "open" || salesIntent.expiresAt.valueOf() <= Date.now() ||
        salesIntent.treeId !== input.treeId || salesIntent.approvalId !== input.offerId) {
        throw new PlatformError(409, "This Agent booking link has expired, was already used, or no longer matches this tree and plan.");
      }
      const [[team], [agent]] = await Promise.all([
        tx.select().from(salesTeams).where(eq(salesTeams.id, salesIntent.teamId)),
        tx.select().from(salesAgents).where(eq(salesAgents.id, salesIntent.agentId)),
      ]);
      if (!team || team.status !== "active" || !agent || agent.status !== "active" || agent.teamId !== team.id) {
        throw new PlatformError(409, "This Agent booking link is no longer active.");
      }
    }
    if (input.officeBookingToken) {
      if (input.officeBookingToken.length < 40 || input.officeBookingToken.length > 120) throw new PlatformError(400, "This office booking link is invalid.");
      const tokenHash = createHash("sha256").update(input.officeBookingToken).digest("hex");
      [officeIntent] = await tx.select().from(officeBookingIntents).where(eq(officeBookingIntents.tokenHash, tokenHash)).for("update");
      if (!officeIntent || officeIntent.status !== "open" ||
        !officeIntent.expiresAt || officeIntent.expiresAt.valueOf() <= Date.now() || officeIntent.treeId !== input.treeId ||
        officeIntent.approvalId !== input.offerId || officeIntent.fulfilment !== input.fulfilment ||
        officeIntent.customerPhone !== verifiedPhone) {
        throw new PlatformError(409, "This office payment link is expired, already used, or does not match the verified customer and selected checkout.");
      }
    }
    const [tree] = await tx.select().from(workflowRecords).where(and(eq(workflowRecords.id, input.treeId), eq(workflowRecords.module, "trees"))).for("update");
    if (!tree) throw new PlatformError(404, "Tree not found.");
    const approval = (await treeOffers(tree, tx)).find(offer => offer.id === input.offerId);
    if (!approval) throw new PlatformError(409, "This approved scheme or tree is no longer available. Reload the current offers.");
    const offer = offerFromApproval(approval), c = CreateManagedSchemeBody.parse({ name: approval.snapshot.name, configuration: approval.snapshot.configuration }).configuration;
    if (!offer.fulfilmentMethods.includes(input.fulfilment)) throw new PlatformError(400, "Choose an allowed harvest fulfilment option.");
    const used = await capacityUsed(tree.id, availability.mode, tx);
    const capacityBps = c.allocationType === "fixed-quantity" ? Math.ceil(10000 / c.maxAdopters) : c.allocationType === "exclusive-harvest" ? 10000 : Math.ceil(c.sharePercent * 100);
    if (used.reduce((total, o) => total + o.capacityBps, 0) + capacityBps > 10000 ||
      used.filter(o => o.approvalId === approval.id).reduce((sum, o) => sum + o.slots, 0) >= c.maxAdopters) throw new PlatformError(409, "This tree's harvest allocation is currently reserved. Please choose another available tree.");
    const taxPaise = Math.round(c.feePaise * c.taxBps / 10000), deliveryFeePaise = input.fulfilment === "delivery" ? c.deliveryFeePaise : 0;
    const [farm] = await tx.select({ title: workflowRecords.title }).from(workflowRecords).where(eq(workflowRecords.id, tree.farmId!));
    const [order] = await tx.insert(adoptionOrders).values({
      id: randomUUID(), customerId: a.id, treeId: tree.id, approvalId: approval.id, idempotencyKey: input.idempotencyKey,
      state: "reserved", mode: availability.mode, capacityBps, feePaise: c.feePaise, taxPaise, deliveryFeePaise,
      totalPaise: c.feePaise + taxPaise + deliveryFeePaise, fulfilment: input.fulfilment,
       customerName: input.name.trim(), verifiedPhone, deliveryAddress: input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "",
       consentMethod: "customer-otp",
       paymentMethod: officeIntent?.paymentMethod === "cash" ? "cash-pending" : "razorpay",
      treeSnapshot: { name: tree.title, treeCode: tree.data.treeCode, farmId: tree.farmId, sourceVersion: tree.version,
        farmName: farm?.title, species: tree.data.species, variety: tree.data.variety },
      agreement: { ...offer },
      // Office cash bookings need days, not minutes, for the customer to
      // visit and pay at the counter; online payment holds stay at 10 minutes.
      expiresAt: new Date(Date.now() + (officeIntent?.paymentMethod === "cash" ? 7 * 86400_000 : 10 * 60_000)),
    }).returning();
    if (salesIntent) {
      await tx.update(salesBookingIntents).set({
        status: "claimed", customerId: a.id, orderId: order!.id,
      }).where(eq(salesBookingIntents.id, salesIntent.id));
      await tx.insert(salesOrderAttributions).values({
        orderId: order!.id, teamId: salesIntent.teamId, agentId: salesIntent.agentId,
        commissionRateBps: salesIntent.commissionRateBps, agentShareBps: salesIntent.agentShareBps,
      });
      await tx.insert(auditEvents).values({
        actorId: a.id, module: "sales", recordId: order!.id, action: "sales-booking-attributed",
        reason: "Customer used an active Agent link and completed the required customer-controlled reservation steps",
        after: { teamId: salesIntent.teamId, agentId: salesIntent.agentId },
      });
    }
    if (officeIntent) {
      await tx.update(officeBookingIntents).set({
        status: "claimed", claimedBy: a.id, customerPhone: null,
        orderId: order!.id, claimedAt: new Date(), updatedAt: new Date(),
      }).where(eq(officeBookingIntents.id, officeIntent.id));
      await tx.insert(auditEvents).values({
        actorId: a.id, module: "adoptions", recordId: order!.id, action: "office-booking-link-claimed",
        reason: "The verified customer completed checkout from an office-created payment link",
        after: { officeBookingId: officeIntent.id, consentMethod: "customer-otp" },
      });
    }
    await tx.insert(auditEvents).values({ actorId: a.id, module: "adoptions", recordId: order!.id,
      action: "adoption-reserved", reason: "Customer accepted this exact approved scheme version and price",
      after: { treeId: tree.id, approvalId: approval.id, totalPaise: order!.totalPaise, mode: availability.mode } });
    await notify(tx, { userId: a.id, eventKey: `adoption:${order!.id}:reserved`, title: "Your reservation is held",
      body: `${tree.title} is reserved for ten minutes. Payment must be verified before adoption is confirmed.`,
      titleTa: "உங்கள் முன்பதிவு செய்யப்பட்டது", bodyTa: `${tree.title} பத்து நிமிடங்களுக்கு ஒதுக்கப்பட்டுள்ளது. பணம் செலுத்தியது சரிபார்க்கப்பட்ட பிறகே தத்தெடுப்பு உறுதியாகும்.`,
      href: `/adoption-orders/${order!.id}`, templateKey: "adoption-reserved", variables: { treeName: tree.title } });
    return order!;
  });
}

export async function startPayment(id: string, customerId: string) {
  let create = false;
  let order = await db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [row] = await tx.select().from(adoptionOrders).where(and(eq(adoptionOrders.id, id), eq(adoptionOrders.customerId, customerId))).for("update");
    if (!row) throw new PlatformError(404, "Adoption order not found.");
    if (row.paymentMethod !== "razorpay") throw new PlatformError(409, "This order uses office cash collection and cannot start online payment.");
    const payment = paymentAvailability();
    if (!payment.acceptingPayments || row.mode !== payment.mode) throw new PlatformError(503, "This payment environment is not enabled for the reserved order.");
    if (row.state === "active" || row.state === "payment-review" || row.state === "expired" || row.expiresAt.valueOf() <= Date.now()) throw new PlatformError(409, "This order cannot start another payment. Check its current status.");
    if (row.providerOrderId) return row;
    if (row.state === "creating-payment") throw new PlatformError(409, "Payment setup is already being processed. Check this order's status; do not create a second payment.");
    create = true;
    const [changed] = await tx.update(adoptionOrders).set({ state: "creating-payment", updatedAt: new Date() }).where(eq(adoptionOrders.id, id)).returning();
    return changed!;
  });
  if (create) {
    try {
      const external = await razorpayRequest<GatewayOrder>("/orders", { amount: order.totalPaise, currency: "INR", receipt: `PAT${order.id.replaceAll("-", "")}`, notes: { adoption_order_id: order.id } });
      if (!/^order_[A-Za-z0-9]+$/.test(external.id) || external.amount !== order.totalPaise || external.currency !== "INR") throw new PlatformError(502, "Razorpay returned an inconsistent order. Contact support before paying.");
      [order] = await db.update(adoptionOrders).set({ providerOrderId: external.id, state: "payment-pending", updatedAt: new Date() }).where(eq(adoptionOrders.id, order.id)).returning() as [AdoptionOrderRecord];
    } catch (error) {
      await db.update(adoptionOrders).set({ state: "payment-review", updatedAt: new Date() }).where(eq(adoptionOrders.id, order.id));
      throw error;
    }
  }
  return { keyId: process.env.RAZORPAY_KEY_ID!, providerOrderId: order.providerOrderId!, amount: order.totalPaise,
    currency: "INR", name: order.customerName, contact: order.verifiedPhone, order: orderDTO(order) };
}

export function endOfTerm(start: Date, months: number) {
  const result = new Date(start), day = result.getUTCDate();
  result.setUTCDate(1); result.setUTCMonth(result.getUTCMonth() + months);
  const end = new Date(result); end.setUTCMonth(end.getUTCMonth() + 1); end.setUTCDate(0);
  result.setUTCDate(Math.min(day, end.getUTCDate())); return result;
}
export async function applyCapturedPayment(order: AdoptionOrderRecord, payment: GatewayPayment) {
  return db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [current] = await tx.select().from(adoptionOrders).where(eq(adoptionOrders.id, order.id)).for("update");
    if (!current) throw new PlatformError(404, "Adoption order not found.");
    if (current.paymentId) {
      if (current.paymentId !== payment.id) throw new PlatformError(409, "This order already has a recorded payment.");
      return current;
    }
    if (payment.order_id !== current.providerOrderId || payment.amount !== current.totalPaise || payment.currency !== "INR" || payment.status !== "captured" || payment.captured !== true) {
      throw new PlatformError(409, "Payment has not been captured for the exact reserved order and amount. No adoption has been activated.");
    }
    const [tree] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, current.treeId)).for("update");
    const available = tree && (await treeOffers(tree, tx)).some(a => a.id === current.approvalId);
    const used = await capacityUsed(current.treeId, current.mode, tx, current.id);
    const inTime = Number.isFinite(payment.created_at) && payment.created_at * 1000 <= current.expiresAt.valueOf();
    const canActivate = available && inTime && used.reduce((sum, other) => sum + other.capacityBps, 0) + current.capacityBps <= 10000;
    const now = new Date();
    const [changed] = await tx.update(adoptionOrders).set({
      state: canActivate ? "active" : "payment-review", paymentId: payment.id,
      activatedAt: canActivate ? now : null,
      endsAt: canActivate ? endOfTerm(now, Number(current.agreement.durationMonths)) : null,
      updatedAt: now, lastCheckedAt: now,
    }).where(eq(adoptionOrders.id, current.id)).returning();
    if (current.mode === "live") {
      const [attribution] = await tx.select().from(salesOrderAttributions)
        .where(eq(salesOrderAttributions.orderId, current.id));
      if (attribution) {
        const [team] = await tx.select().from(salesTeams).where(eq(salesTeams.id, attribution.teamId));
        const [agent] = await tx.select().from(salesAgents).where(eq(salesAgents.id, attribution.agentId));
        const [settings] = await tx.select().from(salesCommissionSettings).where(eq(salesCommissionSettings.id, "default"));
        if (!team || !agent) {
          await tx.insert(auditEvents).values({
            actorId: current.customerId, module: "sales", recordId: current.id, action: "sales-commission-needs-review",
            reason: "Captured payment was preserved, but a sales attribution record requires staff review",
            after: { teamId: attribution.teamId, agentId: attribution.agentId, paymentId: payment.id },
          });
        } else {
          const poolPaise = Math.floor(current.totalPaise * attribution.commissionRateBps / 10000);
          const agentPaise = Math.floor(poolPaise * attribution.agentShareBps / 10000);
          const headPaise = poolPaise - agentPaise;
          const availableAt = new Date(now.valueOf() + (settings?.availabilityDays ?? 0) * 86400_000);
          if (headPaise > 0) await tx.insert(salesCommissionLedger).values({
            teamId: team.id, userId: team.teamHeadId, orderId: current.id, kind: "earned",
            amountPaise: headPaise, availableAt, sourceKey: `${payment.id}:team-head`,
            reason: "Team Head share from a verified live adoption payment",
          }).onConflictDoNothing();
          if (agentPaise > 0) await tx.insert(salesCommissionLedger).values({
            teamId: team.id, userId: agent.userId, orderId: current.id, kind: "earned",
            amountPaise: agentPaise, availableAt, sourceKey: `${payment.id}:agent`,
            reason: "Agent share from a verified live adoption payment",
          }).onConflictDoNothing();
          if (poolPaise > 0) await tx.insert(auditEvents).values({
            actorId: current.customerId, module: "sales", recordId: current.id, action: "sales-commission-earned",
            reason: "A verified live payment created commission using booking-time team and agent settings",
            after: { teamId: team.id, agentId: agent.id, totalPaidPaise: current.totalPaise, poolPaise, headPaise, agentPaise },
          });
        }
      }
    }
    await tx.insert(auditEvents).values({ actorId: current.customerId, module: "adoptions", recordId: current.id,
      action: canActivate ? "adoption-activated" : "captured-payment-needs-review",
      reason: canActivate ? "Server verified the captured payment, accepted scheme version and available tree capacity" : "Captured payment requires review because the hold, verification or capacity changed",
      after: { paymentId: payment.id, totalPaise: current.totalPaise, mode: current.mode } });
    await notify(tx, { userId: current.customerId, eventKey: `adoption:${current.id}:${canActivate ? "active" : "review"}`,
      title: canActivate ? (current.mode === "test" ? "Non-live payment verified" : "Your adoption is active") : "Payment needs staff review",
      body: canActivate ? (current.mode === "test" ? "The non-live payment was verified. No live adoption or real charge was created." : "Your captured payment was verified. Your accepted agreement and receipt are available.") :
        "Payment was received but adoption could not be confirmed. Do not pay again; contact support with this order reference.",
      titleTa: canActivate ? (current.mode === "test" ? "நேரடி அல்லாத பணப்பரிமாற்றம் சரிபார்க்கப்பட்டது" : "உங்கள் தத்தெடுப்பு செயல்பாட்டில் உள்ளது") : "பணம் செலுத்தியதற்கு ஆய்வு தேவை",
      bodyTa: canActivate ? (current.mode === "test" ? "நேரடி அல்லாத பணப்பரிமாற்றம் சரிபார்க்கப்பட்டது. உண்மையான கட்டணம் அல்லது நேரடி தத்தெடுப்பு உருவாக்கப்படவில்லை." : "உங்கள் கட்டணம் சரிபார்க்கப்பட்டது. ஒப்பந்தம் மற்றும் ரசீதை இங்கே பார்க்கலாம்.") :
        "கட்டணம் பெறப்பட்டது, ஆனால் தத்தெடுப்பு உறுதியாகவில்லை. மீண்டும் பணம் செலுத்த வேண்டாம். உதவிக் குழுவைத் தொடர்புகொள்ளவும்.",
      href: `/adoption-orders/${current.id}`, templateKey: canActivate ? "adoption-active" : "adoption-review",
      variables: { treeName: String(current.treeSnapshot.name ?? "") } });
    return changed!;
  });
}
export async function checkPayment(order: AdoptionOrderRecord, paymentId?: string) {
  if (!order.providerOrderId || order.state === "active" || order.mode !== paymentAvailability().mode) return order;
  const payment = paymentId ? await razorpayRequest<GatewayPayment>(`/payments/${paymentId}`) :
    (await razorpayRequest<{ items: GatewayPayment[] }>(`/orders/${order.providerOrderId}/payments`)).items.find(p => p.status === "captured" || p.status === "authorized");
  if (!payment) return order;
  if (!/^pay_[A-Za-z0-9]+$/.test(payment.id) || payment.order_id !== order.providerOrderId || payment.amount !== order.totalPaise || payment.currency !== "INR") {
    throw new PlatformError(409, "The provider payment does not match this order.");
  }
  let confirmed = payment;
  if (payment.status === "authorized" && paymentAvailability().acceptingPayments) {
    if (order.expiresAt.valueOf() <= Date.now()) return order;
    const allowed = await db.transaction(async tx => {
      await tx.execute(commerceLock);
      const [tree] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, order.treeId));
      if (!tree || !(await treeOffers(tree, tx)).some(a => a.id === order.approvalId)) return false;
      const used = await capacityUsed(order.treeId, order.mode, tx, order.id);
      return used.reduce((sum, other) => sum + other.capacityBps, 0) + order.capacityBps <= 10000;
    });
    if (!allowed) return order;
    confirmed = await razorpayRequest<GatewayPayment>(`/payments/${payment.id}/capture`, { amount: order.totalPaise, currency: "INR" });
  }
  return confirmed.status === "captured" ? applyCapturedPayment(order, confirmed) : order;
}
let reconciling = false;
export async function reconcilePendingPayments() {
  if (reconciling || !paymentAvailability().configured) return;
  reconciling = true;
  try {
    const pending = await db.select().from(adoptionOrders).where(and(
      inArray(adoptionOrders.state, ["payment-pending", "payment-review"]), eq(adoptionOrders.mode, paymentAvailability().mode),
      isNotNull(adoptionOrders.providerOrderId), isNull(adoptionOrders.paymentId),
      gt(adoptionOrders.createdAt, new Date(Date.now() - 7 * 86400_000)),
    )).orderBy(sql`${adoptionOrders.lastCheckedAt} ASC NULLS FIRST`, desc(adoptionOrders.createdAt)).limit(10);
    for (const order of pending) {
      if (!order.providerOrderId || order.paymentId || order.createdAt.valueOf() < Date.now() - 7 * 86400_000) continue;
      try { await checkPayment(order); } catch { logger.warn({ event: "adoption-payment-reconciliation-delayed", orderId: order.id }, "Provider reconciliation will be retried"); }
      await db.update(adoptionOrders).set({ lastCheckedAt: new Date() }).where(eq(adoptionOrders.id, order.id));
    }
  } finally { reconciling = false; }
}
