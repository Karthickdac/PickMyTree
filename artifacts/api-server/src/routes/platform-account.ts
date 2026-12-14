import { Router, type IRouter } from "express";
import rateLimit from "express-rate-limit";
import { and, eq, desc, inArray } from "drizzle-orm";
import {
  db, platformUsers, workflowRecords, auditEvents, consentEvents, adoptionOrders, careOrders, careOfferEvents, customerNotifications, harvestAllocations,
  giftOrders, giftCertificates, supportCases, supportMessages,
} from "@workspace/db";
import { GetMeResponse, UpdateProfileBody, UpdateProfileResponse, GetCustomerDashboardResponse, GetPhoneAuthConfigResponse, GetMyDataExportResponse } from "@workspace/api-zod";
import { identify, actor } from "../lib/platform/access";
import { phoneAuthConfigured } from "../middlewares/auth0";
import { orderDTO } from "../lib/platform/adoption-orders";
import { PlatformError } from "../lib/platform/access";
import { notificationDTO } from "../lib/platform/notifications";
import { normalizeAddressBook } from "../lib/platform/profile-addresses";
const router: IRouter = Router();
const dataExportLimit = rateLimit({
  windowMs: 60 * 60_000, limit: 3, standardHeaders: "draft-8", legacyHeaders: false,
  keyGenerator: req => actor(req).id,
  message: { error: "Please wait before requesting another data export." },
});
router.get("/v1/auth/config", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json(GetPhoneAuthConfigResponse.parse({ configured: phoneAuthConfigured, loginPath: "/api/auth/login", logoutPath: "/api/auth/logout" }));
});
router.use("/v1/me", (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
function profileResponse(a: ReturnType<typeof actor>) {
  return { id: a.id, displayName: a.displayName, roles: [...new Set(a.grants.map(g => g.role))], profile: a.profile };
}
router.get("/v1/me", identify, (req, res) => {
  const a = actor(req);
  res.json(GetMeResponse.parse(profileResponse({ ...a, profile: { ...a.profile, phone: req.patSession!.mobileIdentity!.phone } })));
});
router.get("/v1/me/export", identify, dataExportLimit, async (req, res): Promise<void> => {
  const a = actor(req);
  const [account] = await db.select({
    displayName: platformUsers.displayName,
    profile: platformUsers.profile,
    createdAt: platformUsers.createdAt,
    updatedAt: platformUsers.updatedAt,
  }).from(platformUsers).where(eq(platformUsers.id, a.id));
  if (!account) throw new PlatformError(404, "Account not found.");

  const [orders, carePurchaseOrders, careDecisions, records, inbox, consents, gifts] = await Promise.all([
    db.select().from(adoptionOrders).where(eq(adoptionOrders.customerId, a.id)).orderBy(desc(adoptionOrders.createdAt)),
    db.select().from(careOrders).where(eq(careOrders.customerId, a.id)).orderBy(desc(careOrders.createdAt)),
    db.select().from(careOfferEvents).where(eq(careOfferEvents.customerId, a.id)).orderBy(desc(careOfferEvents.createdAt)),
    db.select().from(workflowRecords).where(eq(workflowRecords.customerId, a.id)).orderBy(desc(workflowRecords.createdAt)),
    db.select().from(customerNotifications).where(eq(customerNotifications.userId, a.id)).orderBy(desc(customerNotifications.createdAt)),
    db.select().from(consentEvents).where(eq(consentEvents.userId, a.id)).orderBy(desc(consentEvents.createdAt)),
    db.select().from(giftOrders).where(eq(giftOrders.customerId, a.id)).orderBy(desc(giftOrders.createdAt)),
  ]);
  const ownTickets = records.filter(record => record.module === "tickets");
  const ticketIds = ownTickets.map(record => record.id);
  const cases = ticketIds.length ? await db.select().from(supportCases).where(inArray(supportCases.ticketId, ticketIds)) : [];
  const messages = ticketIds.length ? await db.select().from(supportMessages).where(and(
    inArray(supportMessages.ticketId, ticketIds), eq(supportMessages.audience, "customer"),
  )) : [];
  const certificates = gifts.length ? await db.select({
      orderId: giftCertificates.orderId,
      sequence: giftCertificates.sequence,
      claimedAt: giftCertificates.claimedAt,
    }).from(giftCertificates).where(inArray(giftCertificates.orderId, gifts.map(gift => gift.id))) : [];

  const exportedAt = new Date();
  const exportData = GetMyDataExportResponse.parse({
    exportedAt: exportedAt.toISOString(),
    scope: [
      "Account profile and saved delivery addresses",
      "Your adoption orders, accepted terms and payment status",
      "Your optional care purchases, offer decisions and payment/application status",
      "Your customer-created records and privacy requests",
      "Your customer-visible support messages; internal staff notes are excluded",
      "Your gift orders and certificate claim status; recipient contact details and private QR tokens are excluded",
      "Your notification and consent history",
    ],
    data: {
      account: {
        displayName: account.displayName,
        profile: { ...account.profile, phone: req.patSession!.mobileIdentity!.phone },
        createdAt: account.createdAt.toISOString(),
        updatedAt: account.updatedAt.toISOString(),
      },
      adoptionOrders: orders.map(order => ({
        ...orderDTO(order),
        adopterName: order.customerName,
        deliveryAddress: order.deliveryAddress,
      })),
      careOrders: carePurchaseOrders.map(order => ({
        id: order.id, adoptionOrderId: order.adoptionOrderId, recommendationId: order.recommendationId,
        recommendationVersion: order.recommendationVersion, state: order.state, mode: order.mode,
        amountPaise: order.amountPaise, snapshot: order.snapshot,
        paidAt: order.paidAt?.toISOString() ?? null, createdAt: order.createdAt.toISOString(),
      })),
      careOfferDecisions: careDecisions.map(event => ({
        recommendationId: event.recommendationId, recommendationVersion: event.recommendationVersion,
        event: event.event, snapshot: event.snapshot, createdAt: event.createdAt.toISOString(),
      })),
      customerRecords: records.filter(record => record.module !== "tickets").map(record => ({
        id: record.id, module: record.module, title: record.title, status: record.status,
        version: record.version, createdAt: record.createdAt.toISOString(), data: record.data,
      })),
      supportThreads: ownTickets.map(ticket => {
        const supportCase = cases.find(row => row.ticketId === ticket.id);
        return {
          id: ticket.id, title: ticket.title, status: ticket.status,
          createdAt: ticket.createdAt.toISOString(),
          responseDueAt: supportCase?.responseDueAt.toISOString() ?? null,
          resolutionDueAt: supportCase?.resolutionDueAt.toISOString() ?? null,
          firstResponseAt: supportCase?.firstResponseAt?.toISOString() ?? null,
          resolvedAt: supportCase?.resolvedAt?.toISOString() ?? null,
          rating: supportCase?.rating ?? null, feedback: supportCase?.feedback ?? null,
          messages: messages.filter(message => message.ticketId === ticket.id)
            .sort((left, right) => left.createdAt.valueOf() - right.createdAt.valueOf())
            .map(message => ({ author: message.authorName, body: message.body, createdAt: message.createdAt.toISOString() })),
        };
      }),
      giftOrders: gifts.map(gift => ({
        id: gift.id, status: gift.state, mode: gift.mode, quantity: gift.quantity,
        totalPaise: gift.totalPaise, unitFeePaise: gift.unitFeePaise, unitTaxPaise: gift.unitTaxPaise,
        schemeName: typeof gift.agreement.name === "string" ? gift.agreement.name : "Gift scheme",
        createdAt: gift.createdAt.toISOString(), paidAt: gift.paidAt?.toISOString() ?? null,
        endsAt: gift.endsAt?.toISOString() ?? null, redeemUntil: gift.redeemUntil?.toISOString() ?? null,
        certificates: certificates.filter(certificate => certificate.orderId === gift.id)
          .sort((left, right) => left.sequence - right.sequence)
          .map(certificate => ({ sequence: certificate.sequence, claimedAt: certificate.claimedAt?.toISOString() ?? null })),
      })),
      notifications: inbox.map(notification => ({
        title: notification.title, body: notification.body, titleTamil: notification.titleTa, bodyTamil: notification.bodyTa,
        href: notification.href, readAt: notification.readAt?.toISOString() ?? null,
        createdAt: notification.createdAt.toISOString(),
      })),
      consents: consents.map(consent => ({
        purpose: consent.purpose, version: consent.version, decision: consent.accepted,
        createdAt: consent.createdAt.toISOString(),
      })),
    },
  });
  res.set({
    "Cache-Control": "private, no-store",
    "Content-Disposition": `attachment; filename="Pick-My-Tree-data-${exportedAt.toISOString().slice(0, 10)}.json"`,
    "X-Content-Type-Options": "nosniff",
  });
  res.json(exportData);
});
router.patch("/v1/me/profile", identify, async (req, res): Promise<void> => {
  const a = actor(req), input = UpdateProfileBody.parse(req.body);
  const verifiedPhone = req.patSession!.mobileIdentity!.phone;
  if (input.phone !== undefined && input.phone !== verifiedPhone) throw new PlatformError(400, "Your sign-in number is verified. Sign in with a new verified number to change identity; a profile edit cannot change it.");
  let profile: Record<string, unknown>;
  if (input.addresses !== undefined) {
    const addressBook = normalizeAddressBook(input.addresses);
    if (!addressBook.ok) throw new PlatformError(400, addressBook.error);
    const { addresses: _addresses, ...profileInput } = input;
    profile = { ...a.profile, ...profileInput, addresses: addressBook.addresses, address: addressBook.defaultAddress, phone: verifiedPhone };
  } else profile = { ...a.profile, ...input, phone: verifiedPhone };
  const name = input.displayName?.trim() || a.displayName;
  await db.transaction(async tx => {
    await tx.update(platformUsers).set({ displayName: name, profile, updatedAt: new Date() }).where(eq(platformUsers.id, a.id));
    for (const key of ["emailNotifications", "smsNotifications", "whatsappNotifications"] as const) {
      if (input[key] !== undefined && input[key] !== a.profile[key]) {
        await tx.insert(consentEvents).values({ userId: a.id, purpose: key, version: "notification-preferences-1", accepted: String(input[key]) });
      }
    }
    await tx.insert(auditEvents).values({ actorId: a.id, action: "profile-updated", module: "profile", recordId: a.id, reason: "Customer updated profile or channel preferences", before: null, after: { changedFields: Object.keys(input) } });
  });
  res.json(UpdateProfileResponse.parse(profileResponse({ ...a, displayName: name, profile })));
});
router.get("/v1/me/dashboard", identify, async (req, res): Promise<void> => {
  const a = actor(req);
  const records = await db.select().from(workflowRecords).where(eq(workflowRecords.customerId, a.id));
  const list = (module: string) => records.filter(r => r.module === module).map(r => ({ id: r.id, title: r.title, status: r.status, version: r.version, createdAt: r.createdAt.toISOString(), data: r.data }));
  const saved = await db.select().from(adoptionOrders).where(eq(adoptionOrders.customerId, a.id)).orderBy(desc(adoptionOrders.createdAt));
  const harvestRows = await db.select().from(harvestAllocations).where(eq(harvestAllocations.customerId, a.id)).orderBy(desc(harvestAllocations.createdAt));
  const inbox = await db.select().from(customerNotifications).where(eq(customerNotifications.userId, a.id)).orderBy(desc(customerNotifications.createdAt)).limit(10);
  const orders = saved.map(o => { const d = orderDTO(o); return {
    id: o.id, title: `${d.schemeName} · ${d.treeName}`, status: d.status, version: d.schemeVersion,
    createdAt: d.createdAt, data: { treeId: o.treeId, treeCode: d.treeCode, schemeName: d.schemeName,
      totalPaise: d.totalPaise, fulfilment: d.fulfilment, paymentMode: o.mode === "test" ? "Non-live" : "Live",
      receipt: `/adoption-orders/${o.id}`, ...(d.status === "active" ? { passport: `/portal/trees/${o.id}` } : {}), endsAt: d.endsAt, message: d.message },
  }; });
  const harvests = harvestRows.map(row => {
    const scheme = row.schemeSnapshot, harvest = row.harvestSnapshot;
    const schemeName = String(scheme.name ?? "Adoption plan"), treeName = String(harvest.treeName ?? "Your tree");
    return {
      id: row.id, title: `${schemeName} · ${treeName}`, status: row.status,
      version: Number(scheme.version ?? 1), createdAt: row.createdAt.toISOString(),
      data: {
        lotCode: String(harvest.lotCode ?? ""), harvestDate: String(harvest.harvestDate ?? ""),
        harvestTime: harvest.harvestTime ? String(harvest.harvestTime) : null,
        season: row.season, treeName, treeCode: String(harvest.treeCode ?? ""),
        schemeName, schemeVersion: Number(scheme.version ?? 1), allocatedGrams: row.allocatedGrams,
        fulfilment: row.fulfilment, deliveryStatus: "Not recorded yet",
        message: "This quantity comes from an independently verified harvest lot. Packing and delivery are not yet recorded.",
      },
    };
  });
  res.json(GetCustomerDashboardResponse.parse({ adoptions: orders.filter(o => o.status === "active"), harvests, orders,
    notifications: inbox.map(n => { const d = notificationDTO(n, a.profile.language); return { id: d.id, title: d.title, status: d.readAt ? "read" : "unread", version: 1, createdAt: d.createdAt, data: { body: d.body, href: d.href } }; }),
    tickets: list("tickets") }));
});
export default router;
