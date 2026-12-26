import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Router, type IRouter } from "express";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  db, adoptionApprovals, adoptionOrders, auditEvents, officeBookingIntents,
  platformUsers, workflowRecords,
} from "@workspace/db";
import {
  CreateManagedSchemeBody, CreateOfficeBookingBody, CreateOfficeBookingResponse,
  ListOfficeBookingsResponse, ClaimOfficeBookingBody, ClaimOfficeBookingResponse,
  RecordOfficeCashPaymentBody, RecordOfficeCashPaymentResponse,
} from "@workspace/api-zod";
import { actor, can, identify, isAdmin, PlatformError, requireMfa } from "../lib/platform/access";
import { paymentAvailability } from "../lib/platform/razorpay";
import { commerceLock, endOfTerm, orderDTO } from "../lib/platform/adoption-orders";
import { capacityUsed, offerFromApproval, treeOffers } from "../lib/platform/adoption-eligibility";
import { readCertificate } from "../lib/platform/certificates/certificate-data";
import { certificatePdf } from "../lib/platform/certificates/certificate-files";

const router: IRouter = Router();
const hasOfficeAccess = (user: ReturnType<typeof actor>) => isAdmin(user) || can(user, ["office-staff"]);
const phonePattern = /^\+[1-9][0-9]{7,14}$/;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const maskedPhone = (phone: string | null) => phone
  ? `${phone.slice(0, Math.max(3, phone.length - 4)).replace(/\d(?=\d{4})/g, "•")}${phone.slice(-4)}`
  : "Verified";
const endOfLink = () => new Date(Date.now() + 7 * 86400_000);

function assertOfficeUser(user: ReturnType<typeof actor>) {
  requireMfa(user);
  if (!hasOfficeAccess(user)) throw new PlatformError(403, "Office booking access is required.");
}

function bookingDTO(
  intent: typeof officeBookingIntents.$inferSelect,
  treeName: string,
  schemeName: string,
  totalPaise: number,
  order?: typeof adoptionOrders.$inferSelect | null,
  urls: { checkoutUrl?: string | null; claimUrl?: string | null } = {},
) {
  const expiredLink = intent.status === "open" && !!intent.expiresAt && intent.expiresAt.valueOf() <= Date.now();
  const expiredOrder = !!order && ["reserved", "creating-payment", "payment-pending"].includes(order.state) &&
    order.expiresAt.valueOf() <= Date.now();
  const expired = expiredLink || expiredOrder;
  const status = expired ? "expired" as const
    : order?.paymentMethod === "cash-pending" ? "cash-due" as const
    : order?.state === "active" && order.paymentMethod === "cash" && !intent.claimedBy ? "cash-received" as const
    : order?.state === "active" ? "active" as const
    : order ? "checkout-started" as const : "link-open" as const;
  return CreateOfficeBookingResponse.parse({
    id: intent.id, orderId: order?.id ?? intent.orderId ?? null,
    customerName: intent.customerName, customerPhoneMasked: maskedPhone(intent.customerPhone ?? order?.verifiedPhone ?? null),
    treeName, schemeName, totalPaise, paymentMethod: intent.paymentMethod,
    consentMethod: intent.consentMethod, status,
    checkoutUrl: urls.checkoutUrl ?? null, claimUrl: urls.claimUrl ?? null,
    certificateUrl: order?.state === "active" ? `/api/v1/office/bookings/${intent.id}/certificate.pdf` : null,
    cashReceiptReference: intent.cashReceiptReference,
    identityClaimed: !!intent.claimedBy,
    createdAt: intent.createdAt.toISOString(), expiresAt: intent.expiresAt?.toISOString() ?? null,
  });
}

router.post("/v1/office/bookings/claim", identify, async (req, res): Promise<void> => {
  const user = actor(req), input = ClaimOfficeBookingBody.parse(req.body);
  const verifiedPhone = req.patSession?.mobileIdentity?.phone;
  if (!verifiedPhone || !phonePattern.test(verifiedPhone)) throw new PlatformError(401, "Sign in with the mobile number used for this booking.");
  const tokenHash = hashToken(input.token);
  const order = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [intent] = await tx.select().from(officeBookingIntents).where(eq(officeBookingIntents.tokenHash, tokenHash)).for("update");
    if (!intent || intent.paymentMethod !== "cash" || intent.consentMethod !== "signed-paper" || !intent.orderId) {
      throw new PlatformError(404, "This office booking claim link is invalid.");
    }
    if (intent.status === "claimed") {
      if (intent.claimedBy !== user.id) throw new PlatformError(409, "This booking has already been claimed by another account.");
      const [alreadyClaimed] = await tx.select().from(adoptionOrders).where(and(
        eq(adoptionOrders.id, intent.orderId), eq(adoptionOrders.customerId, user.id),
      ));
      if (!alreadyClaimed) throw new PlatformError(409, "This booking needs staff review before it can be claimed.");
      return alreadyClaimed;
    }
    if (intent.status !== "cash-received" || intent.customerPhone !== verifiedPhone) {
      throw new PlatformError(403, "The verified mobile number must match the number recorded for this booking.");
    }
    const [existingOrder] = await tx.select().from(adoptionOrders).where(eq(adoptionOrders.id, intent.orderId)).for("update");
    if (!existingOrder || existingOrder.state !== "active" || existingOrder.paymentMethod !== "cash" ||
      !existingOrder.cashReceiptReference) throw new PlatformError(409, "This cash booking is not ready to claim.");
    const provisionalUserId = existingOrder.customerId;
    const [claimed] = await tx.update(adoptionOrders).set({
      customerId: user.id, verifiedPhone, updatedAt: new Date(),
    }).where(eq(adoptionOrders.id, existingOrder.id)).returning();
    await tx.update(officeBookingIntents).set({
      claimedBy: user.id, claimedAt: new Date(), status: "claimed", customerPhone: null, updatedAt: new Date(),
    }).where(eq(officeBookingIntents.id, intent.id));
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: existingOrder.id,
      action: "office-cash-booking-claimed",
      reason: "The OTP-verified customer claimed a staff-recorded cash adoption.",
      after: { officeBookingId: intent.id },
    });
    if (provisionalUserId !== user.id) {
      await tx.delete(platformUsers).where(eq(platformUsers.id, provisionalUserId));
    }
    return claimed!;
  });
  res.json(ClaimOfficeBookingResponse.parse(orderDTO(order)));
});

router.get("/v1/office/bookings", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  assertOfficeUser(user);
  const rows = await db.select({
    intent: officeBookingIntents, order: adoptionOrders,
    treeName: workflowRecords.title, approval: adoptionApprovals.snapshot,
  }).from(officeBookingIntents)
    .innerJoin(workflowRecords, eq(workflowRecords.id, officeBookingIntents.treeId))
    .innerJoin(adoptionApprovals, eq(adoptionApprovals.id, officeBookingIntents.approvalId))
    .leftJoin(adoptionOrders, eq(adoptionOrders.id, officeBookingIntents.orderId))
    .where(isAdmin(user) ? undefined : eq(officeBookingIntents.createdBy, user.id))
    .orderBy(desc(officeBookingIntents.createdAt), desc(officeBookingIntents.id)).limit(100);
  res.setHeader("Cache-Control", "private, no-store");
  res.json(ListOfficeBookingsResponse.parse({
    items: rows.map(({ intent, order, treeName, approval }) => {
      const parsed = CreateManagedSchemeBody.parse({
        name: String(approval.name ?? ""),
        configuration: approval.configuration,
      }).configuration;
      const total = order?.totalPaise ?? parsed.feePaise + Math.round(parsed.feePaise * parsed.taxBps / 10000) +
        (intent.fulfilment === "delivery" ? parsed.deliveryFeePaise : 0);
      return bookingDTO(intent, treeName, String(approval.name ?? ""), total, order);
    }),
  }));
});

router.post("/v1/office/bookings/:bookingId/cash", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  assertOfficeUser(user);
  const bookingId = z.string().uuid().parse(req.params.bookingId);
  const input = RecordOfficeCashPaymentBody.parse(req.body);
  const payment = paymentAvailability();
  if (payment.mode !== "live" || !payment.acceptingPayments) {
    throw new PlatformError(409, "Cash collection requires owner-enabled live adoption collection.");
  }
  const order = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [intent] = await tx.select().from(officeBookingIntents).where(eq(officeBookingIntents.id, bookingId)).for("update");
    if (!intent || (!isAdmin(user) && intent.createdBy !== user.id) || !intent.orderId) {
      throw new PlatformError(404, "Office booking not found.");
    }
    if (intent.paymentMethod !== "cash" || intent.consentMethod !== "customer-otp" || !intent.claimedBy) {
      throw new PlatformError(409, "Only an OTP-consented cash booking can be collected here.");
    }
    const [current] = await tx.select().from(adoptionOrders).where(eq(adoptionOrders.id, intent.orderId)).for("update");
    if (!current) throw new PlatformError(404, "Office booking order not found.");
    if (current.state === "active" && current.paymentMethod === "cash" &&
      current.cashReceiptReference === input.cashReceiptReference.trim()) return { intent, order: current };
    if (current.state !== "reserved" || current.paymentMethod !== "cash-pending" || current.expiresAt.valueOf() <= Date.now()) {
      throw new PlatformError(409, "This office cash reservation has expired or already changed. Check its status before collecting cash.");
    }
    const [receiptInUse] = await tx.select({ id: adoptionOrders.id }).from(adoptionOrders)
      .where(eq(adoptionOrders.cashReceiptReference, input.cashReceiptReference.trim()));
    if (receiptInUse) throw new PlatformError(409, "This cash receipt reference was already recorded.");
    const now = new Date();
    const [updated] = await tx.update(adoptionOrders).set({
      state: "active", paymentMethod: "cash", cashReceiptReference: input.cashReceiptReference.trim(),
      cashRecordedBy: user.id, activatedAt: now, endsAt: endOfTerm(now, Number(current.agreement.durationMonths)),
      updatedAt: now,
    }).where(eq(adoptionOrders.id, current.id)).returning();
    const [updatedIntent] = await tx.update(officeBookingIntents).set({
      cashReceiptReference: input.cashReceiptReference.trim(), status: "cash-received", updatedAt: now,
    }).where(eq(officeBookingIntents.id, intent.id)).returning();
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: current.id, action: "office-cash-payment-recorded",
      reason: "Office staff confirmed cash after the customer signed in with OTP and accepted the agreement.",
      after: { officeBookingId: intent.id, receiptReference: input.cashReceiptReference.trim(), totalPaise: current.totalPaise },
    });
    return { intent: updatedIntent!, order: updated! };
  });
  const response = bookingDTO(order.intent, String(order.order.treeSnapshot.name ?? "Tree"),
    String(order.order.agreement.name ?? "Adoption"), order.order.totalPaise, order.order);
  res.json(RecordOfficeCashPaymentResponse.parse(response));
});

router.post("/v1/office/bookings", identify, async (req, res): Promise<void> => {
  const user = actor(req), input = CreateOfficeBookingBody.parse(req.body);
  assertOfficeUser(user);
  if (!phonePattern.test(input.customerPhone)) throw new PlatformError(400, "Enter the customer's mobile number in international format.");
  if (input.paymentMethod === "cash") {
    if (input.consentMethod === "signed-paper" && (!input.consentReference?.trim() || !input.cashReceiptReference?.trim())) {
      throw new PlatformError(400, "Cash bookings with signed-paper consent require a consent reference and cash receipt reference.");
    }
    if (input.consentMethod === "customer-otp" && (input.consentReference || input.cashReceiptReference)) {
      throw new PlatformError(400, "Cash bookings with customer OTP consent collect the receipt after the customer accepts online.");
    }
    const payment = paymentAvailability();
    if (payment.mode !== "live" || !payment.acceptingPayments) {
      throw new PlatformError(409, "Cash bookings require owner-enabled live adoption collection.");
    }
  } else {
    if (input.consentMethod !== "customer-otp" || input.cashReceiptReference || input.consentReference) {
      throw new PlatformError(400, "Online links require customer OTP consent and must not include cash receipt or paper-consent details.");
    }
    const payment = paymentAvailability();
    if (payment.mode !== "live" || !payment.acceptingPayments) {
      throw new PlatformError(409, "Office payment links require owner-enabled live customer checkout.");
    }
  }
  if (input.fulfilment === "delivery") {
    const address = input.deliveryAddress?.trim() ?? "";
    if (address.length < 10 || !/(?:^|\D)[1-9]\d{5}(?:\D|$)/.test(address)) {
      throw new PlatformError(400, "Enter the full delivery address with street/town and 6-digit PIN code.");
    }
  }
  const consentReference = input.consentReference?.trim() ?? null;
  const cashReceiptReference = input.cashReceiptReference?.trim() ?? null;

  if (input.paymentMethod === "online" || input.consentMethod === "customer-otp") {
    const [tree] = await db.select().from(workflowRecords).where(and(
      eq(workflowRecords.id, input.treeId), eq(workflowRecords.module, "trees"),
    ));
    if (!tree) throw new PlatformError(404, "Tree not found.");
    const approval = (await treeOffers(tree)).find((offer) => offer.id === input.offerId);
    if (!approval) throw new PlatformError(409, "This scheme is not currently approved for the selected tree.");
    const offer = offerFromApproval(approval);
    if (!offer.fulfilmentMethods.includes(input.fulfilment)) throw new PlatformError(400, "Choose an allowed harvest fulfilment option.");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = endOfLink();
    const [intent] = await db.insert(officeBookingIntents).values({
      tokenHash: hashToken(token), createdBy: user.id, treeId: tree.id, approvalId: approval.id,
      customerName: input.customerName.trim(), customerPhone: input.customerPhone,
      fulfilment: input.fulfilment, deliveryAddress: input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "",
      paymentMethod: input.paymentMethod, consentMethod: "customer-otp", status: "open", expiresAt,
    }).returning();
    await db.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: intent!.id, action: "office-payment-link-created",
      reason: input.paymentMethod === "cash"
        ? "Office staff created a customer OTP-consent link; cash remains due at the office."
        : "Office staff created a customer-specific online checkout link; payment remains customer-controlled.",
      after: { treeId: tree.id, approvalId: approval.id, paymentMethod: input.paymentMethod, consentMethod: "customer-otp" },
    });
    const c = CreateManagedSchemeBody.parse({ name: approval.snapshot.name, configuration: approval.snapshot.configuration }).configuration;
    const total = c.feePaise + Math.round(c.feePaise * c.taxBps / 10000) +
      (input.fulfilment === "delivery" ? c.deliveryFeePaise : 0);
    const checkoutUrl = `/checkout/${encodeURIComponent(tree.id)}?offer=${encodeURIComponent(approval.id)}&office=${encodeURIComponent(token)}` +
      (input.paymentMethod === "cash" ? "&officePayment=cash" : "");
    res.status(201).json(CreateOfficeBookingResponse.parse(bookingDTO(
      intent!, tree.title, offer.name, total, null, { checkoutUrl },
    )));
    return;
  }

  const claimToken = randomBytes(32).toString("base64url");
  const result = await db.transaction(async (tx) => {
    await tx.execute(commerceLock);
    const [tree] = await tx.select().from(workflowRecords).where(and(
      eq(workflowRecords.id, input.treeId), eq(workflowRecords.module, "trees"),
    )).for("update");
    if (!tree) throw new PlatformError(404, "Tree not found.");
    const approval = (await treeOffers(tree, tx)).find((offer) => offer.id === input.offerId);
    if (!approval) throw new PlatformError(409, "This scheme is not currently approved for the selected tree.");
    const offer = offerFromApproval(approval);
    if (!offer.fulfilmentMethods.includes(input.fulfilment)) throw new PlatformError(400, "Choose an allowed harvest fulfilment option.");
    const configuration = CreateManagedSchemeBody.parse({
      name: approval.snapshot.name, configuration: approval.snapshot.configuration,
    }).configuration;
    const used = await capacityUsed(tree.id, "live", tx);
    const capacityBps = configuration.allocationType === "fixed-quantity"
      ? Math.ceil(10000 / configuration.maxAdopters)
      : configuration.allocationType === "exclusive-harvest" ? 10000 : Math.ceil(configuration.sharePercent * 100);
    if (used.reduce((sum, entry) => sum + entry.capacityBps, 0) + capacityBps > 10000 ||
      used.filter((entry) => entry.approvalId === approval.id).reduce((sum, entry) => sum + entry.slots, 0) >= configuration.maxAdopters) {
      throw new PlatformError(409, "This tree's approved harvest allocation is currently reserved.");
    }
    const now = new Date();
    const taxPaise = Math.round(configuration.feePaise * configuration.taxBps / 10000);
    const deliveryFeePaise = input.fulfilment === "delivery" ? configuration.deliveryFeePaise : 0;
    const totalPaise = configuration.feePaise + taxPaise + deliveryFeePaise;
    const provisionalAuthId = `office-unclaimed:${randomUUID()}`;
    const [provisional] = await tx.insert(platformUsers).values({
      authId: provisionalAuthId, displayName: input.customerName.trim(),
      profile: { officeBooking: true, mobileClaimPending: true },
    }).returning();
    const [farm] = await tx.select({ title: workflowRecords.title }).from(workflowRecords).where(eq(workflowRecords.id, tree.farmId!));
    const [intent] = await tx.insert(officeBookingIntents).values({
      tokenHash: hashToken(claimToken), createdBy: user.id, treeId: tree.id, approvalId: approval.id,
      customerName: input.customerName.trim(), customerPhone: input.customerPhone,
      fulfilment: input.fulfilment, deliveryAddress: input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "",
      paymentMethod: "cash", consentMethod: "signed-paper", consentReference: consentReference!,
      cashReceiptReference: cashReceiptReference!, status: "cash-received",
    }).returning();
    const [order] = await tx.insert(adoptionOrders).values({
      id: randomUUID(), customerId: provisional!.id, treeId: tree.id, approvalId: approval.id,
      idempotencyKey: randomUUID(), state: "active", mode: "live", capacityBps,
      feePaise: configuration.feePaise, taxPaise, deliveryFeePaise, totalPaise,
      fulfilment: input.fulfilment, customerName: input.customerName.trim(), verifiedPhone: "",
      deliveryAddress: input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "",
      treeSnapshot: { name: tree.title, treeCode: tree.data.treeCode, farmId: tree.farmId,
        sourceVersion: tree.version, farmName: farm?.title, species: tree.data.species, variety: tree.data.variety },
      agreement: { ...offer }, consentMethod: "signed-paper", consentReference: consentReference!,
      paymentMethod: "cash", cashReceiptReference: cashReceiptReference!, cashRecordedBy: user.id,
      expiresAt: now, activatedAt: now, endsAt: endOfTerm(now, configuration.durationMonths),
    }).returning();
    await tx.update(officeBookingIntents).set({ orderId: order!.id, updatedAt: now }).where(eq(officeBookingIntents.id, intent!.id));
    await tx.insert(auditEvents).values({
      actorId: user.id, module: "adoptions", recordId: order!.id, action: "office-cash-booking-created",
      reason: "Office staff recorded a cash adoption with signed-consent evidence and an auditable receipt reference.",
      after: { officeBookingId: intent!.id, paymentMethod: "cash", receiptReference: cashReceiptReference!,
        totalPaise, treeId: tree.id, approvalId: approval.id },
    });
    return { intent: { ...intent!, orderId: order!.id }, order, provisional: provisional!, treeName: tree.title, schemeName: offer.name, totalPaise };
  });
  const claimUrl = `/claim-office-booking?token=${encodeURIComponent(claimToken)}`;
  const certificateUrl = `/api/v1/office/bookings/${result.intent.id}/certificate.pdf`;
  const response = bookingDTO(result.intent, result.treeName, result.schemeName, result.totalPaise, result.order, { claimUrl });
  res.status(201).json(CreateOfficeBookingResponse.parse({ ...response, certificateUrl }));
});

router.get("/v1/office/bookings/:bookingId/certificate.pdf", identify, async (req, res): Promise<void> => {
  const user = actor(req);
  assertOfficeUser(user);
  const bookingId = z.string().uuid().parse(req.params.bookingId);
  const [intent] = await db.select().from(officeBookingIntents).where(eq(officeBookingIntents.id, bookingId));
  if (!intent || (!isAdmin(user) && intent.createdBy !== user.id)) throw new PlatformError(404, "Office booking not found.");
  if (!intent.orderId) throw new PlatformError(409, "This booking has no completed payment yet; its certificate is not available.");
  const [order] = await db.select().from(adoptionOrders).where(eq(adoptionOrders.id, intent.orderId));
  if (!order) throw new PlatformError(404, "Office booking order not found.");
  const data = await readCertificate(order.id, order.customerId, false);
  const pdf = await certificatePdf(data);
  res.set({
    "Content-Type": "application/pdf", "Cache-Control": "private, no-store",
    "Content-Disposition": `attachment; filename="Pick-My-Tree-${data.id}.pdf"`,
    "X-Content-Type-Options": "nosniff",
  });
  res.send(Buffer.from(pdf));
});

export default router;
