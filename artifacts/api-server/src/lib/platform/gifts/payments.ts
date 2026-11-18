import { and, eq } from "drizzle-orm";
import { db, giftOrders, giftAllocations, workflowRecords, auditEvents, type GiftOrderRecord } from "@workspace/db";
import { commerceLock } from "../adoption-orders";
import { capacityUsed, treeOffers } from "../adoption-eligibility";
import { PlatformError } from "../errors";
import { paymentAvailability, razorpayRequest, type GatewayOrder, type GatewayPayment } from "../razorpay";
import { endOfGiftTerm, ownGiftOrder, giftOrderDTO } from "./orders";

export async function startGiftPayment(id: string, customerId: string) {
  let create = false;
  let order = await db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [row] = await tx.select().from(giftOrders).where(and(eq(giftOrders.id, id), eq(giftOrders.customerId, customerId))).for("update");
    if (!row) throw new PlatformError(404, "Gift order not found.");
    const env = paymentAvailability();
    if (!env.acceptingPayments || row.mode !== env.mode) throw new PlatformError(503, "This order's payment environment is not enabled.");
    if (["active", "payment-review", "revoked"].includes(row.state) || row.expiresAt.valueOf() <= Date.now()) throw new PlatformError(409, "Check the saved payment status before starting another payment.");
    if (row.providerOrderId) return row;
    if (row.state === "creating-payment") throw new PlatformError(409, "Payment setup is already being processed. Refresh this order.");
    create = true;
    const [saved] = await tx.update(giftOrders).set({ state: "creating-payment" }).where(eq(giftOrders.id, id)).returning();
    return saved!;
  });
  if (create) {
    try {
      const external = await razorpayRequest<GatewayOrder>("/orders", { amount: order.totalPaise, currency: "INR", receipt: `PMTG${order.id.replaceAll("-", "")}`, notes: { gift_order_id: order.id } });
      if (!/^order_[A-Za-z0-9]+$/.test(external.id) || external.amount !== order.totalPaise || external.currency !== "INR") throw new PlatformError(502, "The gateway order does not match this gift batch.");
      const [saved] = await db.update(giftOrders).set({ providerOrderId: external.id, state: "payment-pending" }).where(eq(giftOrders.id, id)).returning();
      order = saved!;
    } catch (error) {
      await db.update(giftOrders).set({ state: "payment-review" }).where(eq(giftOrders.id, id));
      throw error;
    }
  }
  return { keyId: process.env.RAZORPAY_KEY_ID!, providerOrderId: order.providerOrderId!, amount: order.totalPaise,
    currency: "INR", name: order.customerName, contact: order.verifiedPhone, order: await giftOrderDTO(order) };
}
export async function applyGiftPayment(order: GiftOrderRecord, payment: GatewayPayment) {
  return db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [current] = await tx.select().from(giftOrders).where(eq(giftOrders.id, order.id)).for("update");
    if (!current) throw new PlatformError(404, "Gift order not found.");
    if (current.state === "active") {
      if (current.paymentId !== payment.id) throw new PlatformError(409, "This batch already has a recorded payment.");
      return current;
    }
    if (current.state === "revoked" || current.state === "payment-review" && current.paymentId) return current;
    if (!/^pay_[A-Za-z0-9]+$/.test(payment.id) || payment.order_id !== current.providerOrderId ||
      payment.amount !== current.totalPaise || payment.currency !== "INR" || payment.status !== "captured" || payment.captured !== true) {
      throw new PlatformError(409, "Captured payment does not match this batch. No redeemable certificates were issued.");
    }
    let valid = Number.isFinite(payment.created_at) && payment.created_at * 1000 <= current.expiresAt.valueOf();
    const allocations = await tx.select().from(giftAllocations).where(eq(giftAllocations.orderId, current.id));
    valid &&= allocations.reduce((sum, a) => sum + a.slots, 0) === current.quantity;
    if (current.mode === "live") {
      for (const allocation of allocations) {
        const [tree] = await tx.select().from(workflowRecords).where(eq(workflowRecords.id, allocation.treeId)).for("update");
        const approvals = tree ? await treeOffers(tree, tx) : [];
        const used = (await capacityUsed(allocation.treeId, "live", tx)).filter(o => o.id !== `gift:${current.id}`);
        if (!approvals.some(a => a.id === allocation.approvalId) || used.reduce((sum, o) => sum + o.capacityBps, 0) + allocation.capacityBps > 10000) valid = false;
      }
    }
    const now = new Date(), endsAt = endOfGiftTerm(now, Number(current.agreement.durationMonths));
    const redeemUntil = new Date(Math.min(endsAt.valueOf(), now.valueOf() + Number(current.campaignSnapshot.redemptionDays) * 86400000));
    const [saved] = await tx.update(giftOrders).set({ state: valid ? "active" : "payment-review", paymentId: payment.id,
      paidAt: valid ? now : null, endsAt: valid ? endsAt : null, redeemUntil: valid ? redeemUntil : null }).where(eq(giftOrders.id, current.id)).returning();
    await tx.insert(auditEvents).values({ actorId: current.customerId, module: "gifts", recordId: current.id,
      action: valid ? "gift-payment-verified" : "gift-payment-needs-review",
      reason: valid ? "Verified captured batch payment, saved scheme terms and backing yield capacity" : "Captured payment needs review before issuance",
      after: { mode: current.mode, quantity: current.quantity, totalPaise: current.totalPaise } });
    return saved!;
  });
}
export async function checkGiftPayment(order: GiftOrderRecord, paymentId?: string) {
  if (!order.providerOrderId || ["active", "revoked"].includes(order.state) || order.mode !== paymentAvailability().mode) return order;
  const payment = paymentId ? await razorpayRequest<GatewayPayment>(`/payments/${paymentId}`) :
    (await razorpayRequest<{ items: GatewayPayment[] }>(`/orders/${order.providerOrderId}/payments`)).items.find(p => p.status === "captured" || p.status === "authorized");
  if (!payment) return order;
  if (!/^pay_[A-Za-z0-9]+$/.test(payment.id) || payment.order_id !== order.providerOrderId || payment.amount !== order.totalPaise || payment.currency !== "INR") throw new PlatformError(409, "Gateway payment does not match the saved gift order.");
  let captured = payment;
  if (payment.status === "authorized" && paymentAvailability().acceptingPayments && order.expiresAt.valueOf() > Date.now()) {
    captured = await razorpayRequest<GatewayPayment>(`/payments/${payment.id}/capture`, { amount: order.totalPaise, currency: "INR" });
  }
  return captured.status === "captured" ? applyGiftPayment(order, captured) : order;
}
