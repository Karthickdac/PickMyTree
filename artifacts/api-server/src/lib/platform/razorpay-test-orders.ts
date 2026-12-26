import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, razorpayTestOrders, type RazorpayTestOrder } from "@workspace/db";
import { GetAdoptionOrderResponse, ReserveAdoptionBody } from "@workspace/api-zod";
import type { z } from "zod";
import { PlatformError } from "./access";
import { commerceLock } from "./adoption-orders";
import { publishedPlanListings } from "./public-schemes";
import { paymentAvailability, razorpayRequest, type GatewayOrder, type GatewayPayment } from "./razorpay";

export function requireTestMode() {
  if (paymentAvailability().mode !== "test") throw new PlatformError(409, "This checkout is available only with Razorpay Test Mode keys. No live payment was started.");
}
export async function testOffersForTree(treeId: string, listings?: Awaited<ReturnType<typeof publishedPlanListings>>) {
  if (paymentAvailability().mode !== "test") return [];
  return (listings ?? await publishedPlanListings()).filter(p => p.trees.some(t => t.id === treeId)).map(p => ({
    id: p.id, schemeId: p.id, name: p.name, version: p.version, feePaise: p.feePaise,
    taxBps: p.taxBps, deliveryFeePaise: p.deliveryFeePaise, durationMonths: p.durationMonths,
    benefit: p.entitlement, fulfilmentMethods: p.fulfilmentMethods, deliveryRegions: p.deliveryRegions,
    fulfilmentPolicy: p.fulfilmentPolicy, inclusions: p.inclusions, exclusions: p.exclusions,
    risks: p.risks, shortfallPolicy: p.shortfallPolicy, cancellationPolicy: p.cancellationPolicy,
    agreementVersion: `test-v${p.version}`,
    terms: "Razorpay Test Mode only. No real money is collected. This checkout does not reserve a tree, create an adoption, or grant any harvest, delivery or sale-proceeds entitlement. The plan details above are used only to test the payment flow.",
  }));
}
export function testOrderDTO(row: RazorpayTestOrder) {
  const expired = row.expiresAt.valueOf() <= Date.now() && ["reserved", "creating-payment", "payment-pending"].includes(row.state);
  return GetAdoptionOrderResponse.parse({
    id: row.id, treeId: row.treeId, treeName: row.treeSnapshot.name, treeCode: row.treeSnapshot.treeCode,
    schemeName: row.agreement.name, schemeVersion: row.agreement.version,
    status: expired ? "expired" : row.state, feePaise: row.feePaise, taxPaise: row.taxPaise,
    deliveryFeePaise: row.deliveryFeePaise, totalPaise: row.totalPaise, fulfilment: row.fulfilment,
    expiresAt: row.expiresAt.toISOString(), createdAt: row.createdAt.toISOString(),
    activatedAt: null, endsAt: null, paymentId: row.paymentId, paymentMode: "test", paymentMethod: "razorpay", cashReceiptReference: null, testOnly: true,
    agreement: row.agreement,
    message: row.state === "active" ? "Your Razorpay test payment was verified. No real money was collected and no adoption or tree reservation was created."
      : row.state === "payment-review" ? "Test payment setup or verification needs review. Refresh the status before trying another payment."
      : expired ? "This test checkout has expired. Check its status if you already completed a test payment."
      : "Complete this test checkout before the displayed expiry. No tree is reserved and no real money will be collected.",
  });
}
export async function ownTestOrder(id: string, customerId: string) {
  const [row] = await db.select().from(razorpayTestOrders).where(and(eq(razorpayTestOrders.id, id), eq(razorpayTestOrders.customerId, customerId)));
  if (!row) throw new PlatformError(404, "Test payment not found.");
  return row;
}
export async function createTestOrder(customerId: string, phone: string, input: z.infer<typeof ReserveAdoptionBody>) {
  requireTestMode();
  if (!input.acceptedTerms || input.name.trim().length < 2) throw new PlatformError(400, "Enter your name and accept the Test Mode notice.");
  if (input.fulfilment === "delivery") {
    const address = input.deliveryAddress?.trim() ?? "";
    if (address.length < 10 || address.length > 2000 || !/(?:^|\D)[1-9]\d{5}(?:\D|$)/.test(address))
      throw new PlatformError(400, "Enter your full delivery address with street/town and 6-digit PIN code.");
  }
  return db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [existing] = await tx.select().from(razorpayTestOrders).where(and(eq(razorpayTestOrders.customerId, customerId), eq(razorpayTestOrders.idempotencyKey, input.idempotencyKey)));
    if (existing) {
      if (existing.treeId !== input.treeId || existing.schemeId !== input.offerId || existing.agreement.version !== input.offerVersion ||
        existing.fulfilment !== input.fulfilment || existing.customerName !== input.name.trim() ||
        existing.deliveryAddress !== (input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "")) throw new PlatformError(409, "This retry reference belongs to different test checkout details.");
      return existing;
    }
    const listings = await publishedPlanListings();
    const offer = (await testOffersForTree(input.treeId, listings)).find(p => p.id === input.offerId);
    if (!offer || offer.version !== input.offerVersion) throw new PlatformError(409, "This plan changed or is unavailable. Reload the plans before continuing.");
    if (!offer.fulfilmentMethods.includes(input.fulfilment)) throw new PlatformError(400, "Choose a configured harvest option.");
    const plan = listings.find(p => p.id === offer.id)!;
    const tree = plan.trees.find(t => t.id === input.treeId)!;
    const taxPaise = Math.round(offer.feePaise * offer.taxBps / 10000);
    const deliveryFeePaise = input.fulfilment === "delivery" ? offer.deliveryFeePaise : 0;
    const [row] = await tx.insert(razorpayTestOrders).values({
      id: randomUUID(), customerId, treeId: input.treeId, schemeId: offer.id, idempotencyKey: input.idempotencyKey,
      feePaise: offer.feePaise, taxPaise, deliveryFeePaise, totalPaise: offer.feePaise + taxPaise + deliveryFeePaise,
      fulfilment: input.fulfilment, customerName: input.name.trim(), verifiedPhone: phone,
      deliveryAddress: input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "",
      treeSnapshot: { name: tree.name, treeCode: tree.treeCode, farmName: tree.farmName, species: tree.species, variety: tree.variety }, agreement: offer,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    }).returning();
    return row!;
  });
}
export async function startTestPayment(id: string, customerId: string) {
  requireTestMode();
  let create = false;
  let row = await db.transaction(async tx => {
    await tx.execute(commerceLock);
    const row = await ownTestOrder(id, customerId);
    if (!["reserved", "payment-pending"].includes(row.state) || row.expiresAt.valueOf() <= Date.now()) throw new PlatformError(409, "This test order cannot start another payment. Refresh its status.");
    if (row.providerOrderId) return row;
    create = true;
    const [changed] = await tx.update(razorpayTestOrders).set({ state: "creating-payment", updatedAt: new Date() }).where(eq(razorpayTestOrders.id, id)).returning();
    return changed!;
  });
  if (create) {
    try {
      requireTestMode();
      const external = await razorpayRequest<GatewayOrder>("/orders", { amount: row.totalPaise, currency: "INR", receipt: `PMTT${row.id.replaceAll("-", "")}`, notes: { test_payment_id: row.id, test_only: "true" } });
      if (!/^order_[A-Za-z0-9]+$/.test(external.id) || external.amount !== row.totalPaise || external.currency !== "INR") throw new PlatformError(502, "Razorpay returned an inconsistent test order.");
      [row] = await db.update(razorpayTestOrders).set({ providerOrderId: external.id, state: "payment-pending", updatedAt: new Date() }).where(eq(razorpayTestOrders.id, id)).returning() as [RazorpayTestOrder];
    } catch (error) {
      await db.update(razorpayTestOrders).set({ state: "payment-review", updatedAt: new Date() }).where(eq(razorpayTestOrders.id, id));
      throw error;
    }
  }
  return { keyId: process.env.RAZORPAY_KEY_ID!, providerOrderId: row.providerOrderId!, amount: row.totalPaise, currency: "INR" as const,
    name: row.customerName, contact: row.verifiedPhone, order: testOrderDTO(row) };
}
export async function checkTestPayment(row: RazorpayTestOrder, paymentId?: string) {
  requireTestMode();
  if (row.state === "active" && paymentId && row.paymentId !== paymentId) throw new PlatformError(409, "This test order already has a different verified payment.");
  if (!row.providerOrderId || row.state === "active") return row;
  let payment = paymentId ? await razorpayRequest<GatewayPayment>(`/payments/${paymentId}`) :
    (await razorpayRequest<{ items: GatewayPayment[] }>(`/orders/${row.providerOrderId}/payments`)).items.find(p => ["captured", "authorized"].includes(p.status));
  if (!payment) return row;
  if (payment.order_id !== row.providerOrderId || payment.amount !== row.totalPaise || payment.currency !== "INR") throw new PlatformError(409, "The test payment does not match this order.");
  if (payment.status === "authorized") {
    requireTestMode();
    payment = await razorpayRequest<GatewayPayment>(`/payments/${payment.id}/capture`, { amount: row.totalPaise, currency: "INR" });
  }
  if (payment.status !== "captured" || !payment.captured) return row;
  return completeTestPayment(row, payment);
}
export async function completeTestPayment(row: RazorpayTestOrder, payment: GatewayPayment) {
  requireTestMode();
  if (payment.order_id !== row.providerOrderId || payment.amount !== row.totalPaise || payment.currency !== "INR" ||
    payment.status !== "captured" || !payment.captured || !/^pay_[A-Za-z0-9]+$/.test(payment.id)) throw new PlatformError(409, "The captured test payment does not match this order.");
  return db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [current] = await tx.select().from(razorpayTestOrders).where(eq(razorpayTestOrders.id, row.id)).for("update");
    if (!current || current.providerOrderId !== payment.order_id || current.totalPaise !== payment.amount) throw new PlatformError(409, "The test order changed during verification.");
    if (current.state === "active") {
      if (current.paymentId !== payment.id) throw new PlatformError(409, "This test order already has a different verified payment.");
      return current;
    }
    const [completed] = await tx.update(razorpayTestOrders).set({ state: "active", paymentId: payment.id, completedAt: new Date(), updatedAt: new Date() })
      .where(eq(razorpayTestOrders.id, current.id)).returning();
    return completed!;
  });
}
