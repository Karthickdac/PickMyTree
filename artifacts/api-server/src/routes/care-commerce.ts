import { randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, adoptionOrders, auditEvents, careOfferEvents, careOrders, platformUsers, productSafetyEvidence, roleGrants, workflowRecords } from "@workspace/db";
import {
  GetMyCareResponse, GetMyCareOrderParams, GetMyCareOrderResponse,
  RecordCareOfferViewParams, RecordCareOfferViewBody, RecordCareOfferViewResponse,
  DeclineCareOfferParams, DeclineCareOfferBody, DeclineCareOfferResponse,
  StartCareCheckoutParams, StartCareCheckoutBody, StartCareCheckoutResponse,
  VerifyCarePaymentParams, VerifyCarePaymentBody, VerifyCarePaymentResponse,
} from "@workspace/api-zod";
import { actor, identify, PlatformError } from "../lib/platform/access";
import { businessDay, calendarDate } from "../lib/platform/adoption-eligibility";
import { paymentAvailability, razorpayRequest, verifyCheckoutSignature, type GatewayOrder, type GatewayPayment } from "../lib/platform/razorpay";
import { notify } from "../lib/platform/notifications";
import { logger } from "../lib/logger";

const router: IRouter = Router();
const lock = sql`SELECT pg_advisory_xact_lock(73421973)`;
const nonEmpty = (value: unknown) => typeof value === "string" && value.trim().length > 0;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function offerSnapshot(recommendation: typeof workflowRecords.$inferSelect, adoptionOrder: typeof adoptionOrders.$inferSelect, tree: typeof workflowRecords.$inferSelect) {
  const d = recommendation.data;
  return {
    recommendationId: recommendation.id, version: recommendation.version, adoptionOrderId: adoptionOrder.id,
    treeId: tree.id, treeTitle: tree.title,
    purpose: String(d.purpose), product: String(d.product), dose: String(d.dose),
    quantity: String(d.quantity), quantityUnits: Number(d.quantityUnits), unit: String(d.unit),
    method: String(d.method), timing: String(d.timing), safety: String(d.safety),
    customerTerms: String(d.customerTerms), purposeTa: String(d.purposeTa), methodTa: String(d.methodTa),
    timingTa: String(d.timingTa), safetyTa: String(d.safetyTa), customerTermsTa: String(d.customerTermsTa),
    pricePaise: Number(d.pricePaise), validUntil: String(d.validUntil),
  };
}

async function approvedBy(tx: Tx, record: typeof workflowRecords.$inferSelect, role?: string) {
  const events = await tx.select().from(auditEvents).where(and(
    eq(auditEvents.recordId, record.id), eq(auditEvents.module, record.module), eq(auditEvents.action, "transitioned"),
  )).orderBy(desc(auditEvents.createdAt));
  for (const event of events) {
    if (event.actorId === record.createdBy || event.after?.status !== "approved" || event.after?.version !== record.version) continue;
    if (!role) return true;
    if (!event.actorId) continue;
    const grants = await tx.select({ id: roleGrants.id }).from(roleGrants).where(and(
      eq(roleGrants.userId, event.actorId), eq(roleGrants.role, role),
      record.farmId ? inArray(roleGrants.scope, ["*", record.farmId]) : eq(roleGrants.scope, "*"),
    )).limit(1);
    if (grants.length) return true;
  }
  return false;
}

async function currentOffer(tx: Tx, customerId: string, recommendationId: string, version?: number) {
  const [recommendation] = await tx.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, recommendationId), eq(workflowRecords.module, "recommendations"), eq(workflowRecords.status, "approved"),
  ));
  if (!recommendation || (version !== undefined && recommendation.version !== version)) {
    throw new PlatformError(409, "This care offer changed or is no longer available. Refresh the page.");
  }
  const data = recommendation.data;
  if (!recommendation.farmId || !recommendation.treeId || !nonEmpty(data.customerTerms) ||
      !nonEmpty(data.customerTermsTa) || !nonEmpty(data.purposeTa) || !nonEmpty(data.methodTa) ||
      !nonEmpty(data.timingTa) || !nonEmpty(data.safetyTa) ||
      !Number.isSafeInteger(data.pricePaise) || Number(data.pricePaise) <= 0 ||
      !Number.isSafeInteger(data.quantityUnits) || Number(data.quantityUnits) <= 0 ||
      !calendarDate(String(data.validUntil ?? "")) || String(data.validUntil) < businessDay()) {
    throw new PlatformError(409, "This recommendation is not a complete, current customer offer.");
  }
  if (!await approvedBy(tx, recommendation, "agronomist")) throw new PlatformError(409, "The recommendation needs current independent agronomist approval.");
  const adoptions = await tx.select().from(adoptionOrders).where(and(
    eq(adoptionOrders.customerId, customerId), eq(adoptionOrders.treeId, recommendation.treeId), eq(adoptionOrders.state, "active"),
  ));
  const adoption = adoptions.find(o => o.mode === paymentAvailability().mode);
  if (!adoption) throw new PlatformError(404, "A matching active adoption was not found.");
  const [tree] = await tx.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, recommendation.treeId), eq(workflowRecords.module, "trees"),
  ));
  if (!tree || tree.farmId !== recommendation.farmId) throw new PlatformError(409, "The recommendation no longer matches the adopted tree.");
  const [assessment] = await tx.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, String(data.assessmentId ?? "")), eq(workflowRecords.module, "assessments"),
    eq(workflowRecords.status, "approved"), eq(workflowRecords.treeId, tree.id), eq(workflowRecords.farmId, tree.farmId!),
  ));
  if (!assessment || !await approvedBy(tx, assessment, "agronomist")) throw new PlatformError(409, "The assessment is no longer current and independently approved.");
  const [product] = await tx.select().from(workflowRecords).where(and(
    eq(workflowRecords.id, String(data.productId ?? "")), eq(workflowRecords.module, "products"), eq(workflowRecords.status, "approved"),
  ));
  const codes = String(product?.data.approvedUseCodes ?? "").split(/[\n,;]+/).map(code => code.trim().toUpperCase()).filter(Boolean);
  if (!product || !codes.includes(String(data.approvedUseCode ?? "").trim().toUpperCase()) || !await approvedBy(tx, product)) {
    throw new PlatformError(409, "The product or approved-use code is no longer current.");
  }
  const [safety] = await tx.select({ id: productSafetyEvidence.id }).from(productSafetyEvidence).where(and(
    eq(productSafetyEvidence.productId, product.id), eq(productSafetyEvidence.status, "approved"),
    eq(productSafetyEvidence.approvedVersion, product.version),
  )).limit(1);
  if (!safety) throw new PlatformError(409, "The product no longer has a current approved safety document.");
  return { recommendation, adoption, tree, snapshot: offerSnapshot(recommendation, adoption, tree) };
}

async function recordEvent(customerId: string, recommendationId: string, input: z.infer<typeof RecordCareOfferViewBody>, event: "viewed" | "declined" | "accepted") {
  return db.transaction(async tx => {
    await tx.execute(lock);
    const current = await currentOffer(tx, customerId, recommendationId, input.recommendationVersion);
    const [prior] = await tx.select().from(careOfferEvents).where(and(
      eq(careOfferEvents.customerId, customerId), eq(careOfferEvents.recommendationId, recommendationId),
      eq(careOfferEvents.recommendationVersion, input.recommendationVersion), eq(careOfferEvents.event, event),
    ));
    if (prior) return prior;
    const [inserted] = await tx.insert(careOfferEvents).values({
      customerId, recommendationId, recommendationVersion: input.recommendationVersion, event,
      requestId: input.requestId, snapshot: current.snapshot,
    }).onConflictDoNothing().returning();
    if (inserted) return inserted;
    const [existing] = await tx.select().from(careOfferEvents).where(and(
      eq(careOfferEvents.customerId, customerId), eq(careOfferEvents.recommendationId, recommendationId),
      eq(careOfferEvents.recommendationVersion, input.recommendationVersion), eq(careOfferEvents.event, event),
    ));
    if (!existing) throw new PlatformError(409, "This care decision was already used for another request.");
    return existing;
  });
}

async function careOrderDto(order: typeof careOrders.$inferSelect) {
  const [task] = order.applicationTaskId ? await db.select().from(workflowRecords).where(eq(workflowRecords.id, order.applicationTaskId)) : [];
  const state = task?.status === "completed" ? "verified"
    : task?.status === "evidence-submitted" ? "evidence-submitted"
    : task?.status === "blocked" || task?.status === "delayed-by-weather" || task?.status === "cancelled" ? "paused"
    : task && ["assigned", "accepted", "in-progress"].includes(task.status) ? "in-progress"
    : order.state;
  if (state === "verified" && order.state !== "verified") {
    await db.update(careOrders).set({ state: "verified", verifiedAt: new Date(), updatedAt: new Date() }).where(eq(careOrders.id, order.id));
  } else if (state !== order.state) {
    await db.update(careOrders).set({ state, updatedAt: new Date() }).where(eq(careOrders.id, order.id));
  }
  const snapshot = order.snapshot;
  return GetMyCareOrderResponse.parse({
    id: order.id, recommendationId: order.recommendationId, recommendationVersion: order.recommendationVersion,
    adoptionOrderId: order.adoptionOrderId, state, mode: order.mode, amountPaise: order.amountPaise,
    currency: "INR", treeTitle: String(snapshot.treeTitle ?? "Your adopted tree"),
    terms: { care: snapshot.customerTerms, cancellation: "No cancellations or refunds after purchase." },
    expiresAt: order.expiresAt.toISOString(), paidAt: order.paidAt?.toISOString() ?? null,
    taskStatus: task?.status ?? null, verifiedAt: (state === "verified" ? order.verifiedAt ?? new Date() : order.verifiedAt)?.toISOString() ?? null,
    createdAt: order.createdAt.toISOString(),
  });
}

router.use("/v1/me/care", identify, (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
router.use("/v1/me/care-offers", identify, (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
router.use("/v1/me/care-orders", identify, (_req, res, next) => { res.setHeader("Cache-Control", "private, no-store"); next(); });
router.get("/v1/me/care", async (req, res): Promise<void> => {
  const user = actor(req), mode = paymentAvailability().mode;
  const adoptions = await db.select().from(adoptionOrders).where(and(
    eq(adoptionOrders.customerId, user.id), eq(adoptionOrders.state, "active"), eq(adoptionOrders.mode, mode),
  ));
  const offers = [];
  for (const adoption of adoptions) {
    const recommendations = await db.select().from(workflowRecords).where(and(
      eq(workflowRecords.module, "recommendations"), eq(workflowRecords.status, "approved"), eq(workflowRecords.treeId, adoption.treeId),
    ));
    for (const recommendation of recommendations) {
      try {
        const current = await currentOffer(db as unknown as Tx, user.id, recommendation.id, recommendation.version);
        if (current.adoption.id !== adoption.id) continue;
        const [declined] = await db.select({ id: careOfferEvents.id }).from(careOfferEvents).where(and(
          eq(careOfferEvents.customerId, user.id), eq(careOfferEvents.recommendationId, recommendation.id),
          eq(careOfferEvents.recommendationVersion, recommendation.version), eq(careOfferEvents.event, "declined"),
        ));
        const [ordered] = await db.select({ id: careOrders.id }).from(careOrders).where(and(
          eq(careOrders.customerId, user.id), eq(careOrders.recommendationId, recommendation.id),
          eq(careOrders.recommendationVersion, recommendation.version),
        ));
        if (!declined && !ordered) {
          offers.push(current.snapshot);
          const viewed = await db.select({ id: careOfferEvents.id }).from(careOfferEvents).where(and(
            eq(careOfferEvents.customerId, user.id), eq(careOfferEvents.recommendationId, recommendation.id),
            eq(careOfferEvents.recommendationVersion, recommendation.version), eq(careOfferEvents.event, "viewed"),
          ));
          if (!viewed.length) await db.insert(careOfferEvents).values({
            customerId: user.id, recommendationId: recommendation.id, recommendationVersion: recommendation.version,
            event: "viewed", requestId: randomUUID(), snapshot: current.snapshot,
          }).onConflictDoNothing();
        }
      } catch (error) {
        if (!(error instanceof PlatformError) || ![404, 409].includes(error.status)) throw error;
      }
    }
  }
  const orders = await db.select().from(careOrders).where(eq(careOrders.customerId, user.id)).orderBy(desc(careOrders.createdAt)).limit(50);
  res.json(GetMyCareResponse.parse({
    offers, orders: await Promise.all(orders.map(careOrderDto)),
    payment: { mode, acceptingPayments: paymentAvailability().acceptingPayments },
  }));
});

router.post("/v1/me/care-offers/:recommendationId/view", async (req, res): Promise<void> => {
  const { recommendationId } = RecordCareOfferViewParams.parse(req.params);
  const input = RecordCareOfferViewBody.parse(req.body);
  const event = await recordEvent(actor(req).id, recommendationId, input, "viewed");
  res.json(RecordCareOfferViewResponse.parse({ id: event.id, message: "Care offer view recorded." }));
});
router.post("/v1/me/care-offers/:recommendationId/decline", async (req, res): Promise<void> => {
  const { recommendationId } = DeclineCareOfferParams.parse(req.params);
  const input = DeclineCareOfferBody.parse(req.body);
  const event = await recordEvent(actor(req).id, recommendationId, input, "declined");
  res.json(DeclineCareOfferResponse.parse({ id: event.id, message: "Care offer declined." }));
});

router.post("/v1/me/care-offers/:recommendationId/checkout", async (req, res): Promise<void> => {
  const { recommendationId } = StartCareCheckoutParams.parse(req.params);
  const user = actor(req), input = StartCareCheckoutBody.parse(req.body);
  if (!input.explicitConsent) throw new PlatformError(400, "Confirm the separate care fee and terms before checkout.");
  const payment = paymentAvailability();
  if (!payment.acceptingPayments) throw new PlatformError(503, "Care payments are not enabled in this environment.");
  let order = await db.transaction(async tx => {
    await tx.execute(lock);
    const [existingByIdempotency] = await tx.select().from(careOrders).where(and(
      eq(careOrders.customerId, user.id), eq(careOrders.idempotencyKey, input.idempotencyKey),
    ));
    if (existingByIdempotency) return existingByIdempotency;
    const current = await currentOffer(tx, user.id, recommendationId, input.recommendationVersion);
    if (current.adoption.mode !== payment.mode) throw new PlatformError(409, "This adoption belongs to a different payment environment.");
    const [declined] = await tx.select().from(careOfferEvents).where(and(
      eq(careOfferEvents.customerId, user.id), eq(careOfferEvents.recommendationId, current.recommendation.id),
      eq(careOfferEvents.recommendationVersion, current.recommendation.version), eq(careOfferEvents.event, "declined"),
    ));
    if (declined) throw new PlatformError(409, "You declined this recommendation version. Ask the agronomy team for a new review.");
    const [prior] = await tx.select().from(careOrders).where(and(
      eq(careOrders.customerId, user.id), eq(careOrders.recommendationId, current.recommendation.id),
      eq(careOrders.recommendationVersion, current.recommendation.version),
    ));
    if (prior) {
      if (prior.providerOrderId) return prior;
      throw new PlatformError(409, "Checkout for this care offer is already being processed. Check your care orders.");
    }
    const accepted = await tx.insert(careOfferEvents).values({
      customerId: user.id, recommendationId: current.recommendation.id,
      recommendationVersion: current.recommendation.version, event: "accepted",
      requestId: input.requestId, snapshot: current.snapshot,
    }).onConflictDoNothing().returning();
    let consentEvent = accepted[0];
    if (!consentEvent) {
      const [existing] = await tx.select().from(careOfferEvents).where(and(
        eq(careOfferEvents.customerId, user.id), eq(careOfferEvents.recommendationId, current.recommendation.id),
        eq(careOfferEvents.recommendationVersion, current.recommendation.version), eq(careOfferEvents.event, "accepted"),
      ));
      if (!existing) throw new PlatformError(409, "This consent request was already used.");
      consentEvent = existing;
    }
    const snapshot = { ...current.snapshot, cancellation: "No cancellations or refunds after purchase." };
    const [created] = await tx.insert(careOrders).values({
      customerId: user.id, adoptionOrderId: current.adoption.id, recommendationId: current.recommendation.id,
      recommendationVersion: current.recommendation.version, consentEventId: consentEvent.id,
      idempotencyKey: input.idempotencyKey, state: "creating-payment", mode: payment.mode,
      amountPaise: Number(current.recommendation.data.pricePaise), snapshot,
      expiresAt: new Date(Date.now() + 10 * 60_000),
    }).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "care", recordId: created!.id, action: "care-consent-accepted",
      reason: "Customer explicitly accepted the separately priced care offer and disclosed no-cancellation/no-refund terms",
      after: { recommendationId: current.recommendation.id, recommendationVersion: current.recommendation.version, amountPaise: created!.amountPaise },
    });
    return created!;
  });
  if (order.providerOrderId) {
    const profile = await db.select({ displayName: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, user.id)).then(rows => rows[0]);
    const mobile = req.patSession?.mobileIdentity?.phone;
    if (!mobile) throw new PlatformError(401, "Verified mobile identity is required.");
    res.json(StartCareCheckoutResponse.parse({
      order: await careOrderDto(order), keyId: process.env.RAZORPAY_KEY_ID!, providerOrderId: order.providerOrderId,
      amount: order.amountPaise, currency: "INR", name: profile?.displayName ?? "Pick My Tree customer", contact: mobile,
    }));
    return;
  }
  try {
    const external = await razorpayRequest<GatewayOrder>("/orders", {
      amount: order.amountPaise, currency: "INR", receipt: `CARE${order.id.replaceAll("-", "")}`,
      notes: { care_order_id: order.id },
    });
    if (!/^order_[A-Za-z0-9]+$/.test(external.id) || external.amount !== order.amountPaise || external.currency !== "INR") {
      throw new PlatformError(502, "The payment provider returned an inconsistent care order.");
    }
    [order] = await db.update(careOrders).set({
      providerOrderId: external.id, state: "payment-pending", updatedAt: new Date(),
    }).where(eq(careOrders.id, order.id)).returning() as [typeof order];
  } catch (error) {
    await db.update(careOrders).set({ state: "payment-review", updatedAt: new Date() }).where(eq(careOrders.id, order.id));
    throw error;
  }
  const [profile] = await db.select({ displayName: platformUsers.displayName }).from(platformUsers).where(eq(platformUsers.id, user.id));
  const mobile = req.patSession?.mobileIdentity?.phone;
  if (!mobile) throw new PlatformError(401, "Verified mobile identity is required.");
  res.json(StartCareCheckoutResponse.parse({
    order: await careOrderDto(order), keyId: process.env.RAZORPAY_KEY_ID!, providerOrderId: order.providerOrderId!,
    amount: order.amountPaise, currency: "INR", name: profile?.displayName ?? "Pick My Tree customer", contact: mobile,
  }));
});

async function applyCapturedPayment(order: typeof careOrders.$inferSelect, paymentId: string) {
  return db.transaction(async tx => {
    await tx.execute(lock);
    const [current] = await tx.select().from(careOrders).where(eq(careOrders.id, order.id)).for("update");
    if (!current) throw new PlatformError(404, "Care order not found.");
    if (current.state === "application-pending" || current.state === "in-progress" || current.state === "evidence-submitted" || current.state === "verified") return current;
    if (current.expiresAt.valueOf() <= Date.now() || current.state !== "payment-pending") {
      const [review] = await tx.update(careOrders).set({ state: "payment-review", paymentId, paidAt: new Date(), updatedAt: new Date() }).where(eq(careOrders.id, current.id)).returning();
      await tx.insert(auditEvents).values({
        actorId: null, module: "care", recordId: current.id, action: "care-payment-review",
        reason: "Provider captured payment after care checkout expiry or inconsistent state; no application was scheduled",
        after: { paymentId, amountPaise: current.amountPaise },
      });
      return review!;
    }
    if (current.mode === "test") {
      const [tested] = await tx.update(careOrders).set({
        state: "test-payment-verified", paymentId, paidAt: new Date(), updatedAt: new Date(),
      }).where(eq(careOrders.id, current.id)).returning();
      await tx.insert(auditEvents).values({
        actorId: null, module: "care", recordId: current.id, action: "care-test-payment-verified",
        reason: "Test payment verified; test mode never schedules a live care application",
        after: { paymentId, amountPaise: current.amountPaise },
      });
      return tested!;
    }
    const [rec] = await tx.select().from(workflowRecords).where(and(
      eq(workflowRecords.id, current.recommendationId), eq(workflowRecords.version, current.recommendationVersion),
      eq(workflowRecords.status, "approved"),
    ));
    if (!rec) {
      const [review] = await tx.update(careOrders).set({ state: "payment-review", paymentId, paidAt: new Date(), updatedAt: new Date() }).where(eq(careOrders.id, current.id)).returning();
      return review!;
    }
    const snapshot = current.snapshot;
    const [task] = await tx.insert(workflowRecords).values({
      module: "tasks", title: `Optional care application: ${String(snapshot.treeTitle ?? "Adopted tree")}`,
      status: "planned", farmId: rec.farmId, treeId: rec.treeId, createdBy: null, assigneeId: null,
      data: {
        farmId: rec.farmId, treeId: rec.treeId, careOrderId: current.id, recommendationId: rec.id,
        category: "care application", dueDate: "", instructions: `${String(snapshot.method)} Timing: ${String(snapshot.timing)} Safety: ${String(snapshot.safety)}`,
        completionNotes: "", evidenceIds: "",
      },
    }).returning();
    const [paid] = await tx.update(careOrders).set({
      state: "application-pending", paymentId, paidAt: new Date(), applicationTaskId: task!.id, updatedAt: new Date(),
    }).where(eq(careOrders.id, current.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: null, module: "care", recordId: current.id, action: "care-payment-verified",
      reason: "Provider-confirmed payment created a farm-scoped task for review and independently verified application evidence",
      after: { paymentId, applicationTaskId: task!.id, amountPaise: current.amountPaise },
    });
    await notify(tx, {
      userId: current.customerId, eventKey: `care:${current.id}:paid`, title: "Care payment verified",
      body: "Your care payment is confirmed. The farm team will review and schedule the application.",
      titleTa: "பராமரிப்பு கட்டணம் உறுதி செய்யப்பட்டது",
      bodyTa: "உங்கள் கட்டணம் உறுதி செய்யப்பட்டது. பண்ணைக் குழு பயன்பாட்டை ஆய்வு செய்து திட்டமிடும்.",
      href: "/portal/care", templateKey: "care-paid",
    });
    return paid!;
  });
}

export async function checkCarePayment(order: typeof careOrders.$inferSelect, paymentId?: string) {
  if (!order.providerOrderId || order.state !== "payment-pending" || order.mode !== paymentAvailability().mode) return order;
  const payment = paymentId ? await razorpayRequest<GatewayPayment>(`/payments/${paymentId}`) :
    (await razorpayRequest<{ items: GatewayPayment[] }>(`/orders/${order.providerOrderId}/payments`)).items.find(item => item.status === "captured" || item.status === "authorized");
  if (!payment) return order;
  if (!/^pay_[A-Za-z0-9]+$/.test(payment.id) || payment.order_id !== order.providerOrderId || payment.amount !== order.amountPaise || payment.currency !== "INR") {
    throw new PlatformError(409, "The provider payment does not match this care order.");
  }
  let confirmed = payment;
  if (payment.status === "authorized" && paymentAvailability().acceptingPayments && order.expiresAt.valueOf() > Date.now()) {
    confirmed = await razorpayRequest<GatewayPayment>(`/payments/${payment.id}/capture`, { amount: order.amountPaise, currency: "INR" });
  }
  return confirmed.status === "captured" ? applyCapturedPayment(order, confirmed.id) : order;
}

let reconcilingCare = false;
export async function reconcilePendingCarePayments() {
  if (reconcilingCare || !paymentAvailability().configured) return;
  reconcilingCare = true;
  try {
    const pending = await db.select().from(careOrders).where(and(
      eq(careOrders.state, "payment-pending"), eq(careOrders.mode, paymentAvailability().mode),
      isNotNull(careOrders.providerOrderId), gt(careOrders.createdAt, new Date(Date.now() - 7 * 86400_000)),
      or(isNull(careOrders.lastCheckedAt), lt(careOrders.lastCheckedAt, new Date(Date.now() - 60_000))),
    )).orderBy(sql`${careOrders.lastCheckedAt} ASC NULLS FIRST`, desc(careOrders.createdAt)).limit(5);
    for (const order of pending) {
      try { await checkCarePayment(order); }
      catch { logger.warn({ event: "care-payment-reconciliation-delayed", careOrderId: order.id }, "Care payment reconciliation will retry"); }
      await db.update(careOrders).set({ lastCheckedAt: new Date() }).where(eq(careOrders.id, order.id));
    }
  } finally { reconcilingCare = false; }
}

router.get("/v1/me/care-orders/:orderId", async (req, res): Promise<void> => {
  const { orderId } = GetMyCareOrderParams.parse(req.params), user = actor(req);
  let [order] = await db.select().from(careOrders).where(and(eq(careOrders.id, orderId), eq(careOrders.customerId, user.id)));
  if (!order) throw new PlatformError(404, "Care order not found.");
  if (order.providerOrderId && order.state === "payment-pending") {
    try { order = await checkCarePayment(order); } catch { req.log.warn({ event: "care-payment-refresh-delayed", careOrderId: order.id }, "Payment status refresh deferred"); }
  }
  res.json(await careOrderDto(order));
});
router.post("/v1/me/care-orders/:orderId/verify", async (req, res): Promise<void> => {
  const { orderId } = VerifyCarePaymentParams.parse(req.params), input = VerifyCarePaymentBody.parse(req.body), user = actor(req);
  const [order] = await db.select().from(careOrders).where(and(eq(careOrders.id, orderId), eq(careOrders.customerId, user.id)));
  if (!order) throw new PlatformError(404, "Care order not found.");
  if (!order.providerOrderId || order.providerOrderId !== input.providerOrderId ||
      !verifyCheckoutSignature(order.providerOrderId, input.paymentId, input.signature)) {
    throw new PlatformError(400, "Payment signature verification failed. No care application has been scheduled.");
  }
  res.json(VerifyCarePaymentResponse.parse(await careOrderDto(await checkCarePayment(order, input.paymentId))));
});

export default router;
