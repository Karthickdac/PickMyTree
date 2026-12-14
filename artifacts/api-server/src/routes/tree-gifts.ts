import { Router, type IRouter, type RequestHandler } from "express";
import rateLimit from "express-rate-limit";
import { and, desc, eq, inArray } from "drizzle-orm";
import { db, auditEvents, giftCampaigns, giftOrders, giftCertificates, giftHarvestAllocations } from "@workspace/db";
import * as api from "@workspace/api-zod";
import { actor, identify, PlatformError } from "../lib/platform/access";
import { commerceLock } from "../lib/platform/adoption-orders";
import { campaignDTO, catalogue, giftStaff, saveCampaign } from "../lib/platform/gifts/campaigns";
import { reserveGift, ownGiftOrder, giftOrderDTO } from "../lib/platform/gifts/orders";
import { startGiftPayment, checkGiftPayment } from "../lib/platform/gifts/payments";
import { inspectGiftCode, redemptionDTO, claimGift, claimDTO, ownGiftClaim } from "../lib/platform/gifts/redemption";
import { giftCertificateData, requirePaidGift, verifyCertificate } from "../lib/platform/gifts/certificates";
import { certificatePdf, certificatePdfPages } from "../lib/platform/certificates/certificate-files";
import { verifyCheckoutSignature } from "../lib/platform/razorpay";

const router: IRouter = Router();
const noStore: RequestHandler = (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store"); res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff"); next();
};
const scanLimit = rateLimit({ windowMs: 60_000, limit: 40, standardHeaders: "draft-8", legacyHeaders: false,
  message: { error: "Too many scan attempts. Please wait a minute." } });
const printLimit = rateLimit({ windowMs: 60_000, limit: 12, keyGenerator: req => actor(req).id,
  standardHeaders: "draft-8", legacyHeaders: false, message: { error: "Please wait before printing another batch." } });
router.post("/v1/certificates/verify", noStore, scanLimit, async (req, res): Promise<void> => {
  const { code } = api.VerifyPurchaseCertificateBody.parse(req.body);
  res.json(api.VerifyPurchaseCertificateResponse.parse(await verifyCertificate(code)));
});
router.get("/v1/public/gift-campaigns", noStore, async (_req, res): Promise<void> => { res.json(await catalogue()); });
router.use("/v1/management/gift-campaigns", noStore, identify);
router.get("/v1/management/gift-campaigns", async (req, res): Promise<void> => {
  giftStaff(actor(req));
  const rows = await db.select().from(giftCampaigns).orderBy(desc(giftCampaigns.updatedAt));
  res.json(api.ListGiftCampaignsResponse.parse(await Promise.all(rows.map(campaignDTO))));
});
router.post("/v1/management/gift-campaigns", async (req, res): Promise<void> => {
  const row = await saveCampaign(actor(req), api.CreateGiftCampaignBody.parse(req.body));
  res.status(201).json(api.CreateGiftCampaignResponse.parse(await campaignDTO(row)));
});
router.put("/v1/management/gift-campaigns/:id", async (req, res): Promise<void> => {
  const { id } = api.UpdateGiftCampaignParams.parse(req.params);
  const row = await saveCampaign(actor(req), api.UpdateGiftCampaignBody.parse(req.body), id);
  res.json(api.UpdateGiftCampaignResponse.parse(await campaignDTO(row)));
});
router.use("/v1/gift-orders", noStore, identify);
router.get("/v1/gift-orders", async (req, res): Promise<void> => {
  const rows = await db.select().from(giftOrders).where(eq(giftOrders.customerId, actor(req).id)).orderBy(desc(giftOrders.createdAt));
  res.json(api.ListGiftOrdersResponse.parse(await Promise.all(rows.map(giftOrderDTO))));
});
router.post("/v1/gift-orders", async (req, res): Promise<void> => {
  const row = await reserveGift(actor(req), req.patSession!.mobileIdentity!.phone, api.ReserveGiftOrderBody.parse(req.body));
  res.status(201).json(api.ReserveGiftOrderResponse.parse(await giftOrderDTO(row)));
});
router.get("/v1/gift-orders/:id", async (req, res): Promise<void> => {
  const { id } = api.GetGiftOrderParams.parse(req.params);
  let order = await ownGiftOrder(id, actor(req).id);
  if (order.providerOrderId && !["active", "revoked", "payment-review"].includes(order.state)) {
    try { order = await checkGiftPayment(order); } catch { req.log.warn({ orderId: id }, "Gift payment status refresh deferred"); }
  }
  res.json(api.GetGiftOrderResponse.parse(await giftOrderDTO(order)));
});
router.patch("/v1/gift-orders/:id/recipients", async (req, res): Promise<void> => {
  const { id } = api.GetGiftOrderParams.parse(req.params);
  const input = api.UpdateGiftRecipientsBody.parse(req.body);
  const sequences = input.recipients.map((item: { sequence: number }) => item.sequence);
  if (new Set(sequences).size !== sequences.length) throw new PlatformError(400, "Choose each certificate number only once.");
  const order = await db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [owned] = await tx.select().from(giftOrders)
      .where(and(eq(giftOrders.id, id), eq(giftOrders.customerId, actor(req).id))).for("update");
    if (!owned) throw new PlatformError(404, "Gift order not found.");
    if (owned.state !== "active" || !owned.paymentId || !owned.paidAt) throw new PlatformError(409, "Names can be added after the gift payment is confirmed.");
    if (!owned.redeemUntil || owned.redeemUntil.valueOf() <= Date.now()) throw new PlatformError(409, "The certificate claim window has ended.");
    const certificates = await tx.select().from(giftCertificates).where(eq(giftCertificates.orderId, owned.id)).for("update");
    const bySequence = new Map(certificates.map(item => [item.sequence, item]));
    for (const item of input.recipients) {
      const certificate = bySequence.get(item.sequence);
      if (!certificate) throw new PlatformError(400, "A recipient number is outside this order.");
      if (certificate.claimedBy && certificate.recipientName !== item.recipientName.trim()) {
        throw new PlatformError(409, "A claimed certificate's recipient name can no longer be changed.");
      }
    }
    const changed: number[] = [];
    for (const item of input.recipients) {
      const certificate = bySequence.get(item.sequence)!;
      const recipientName = item.recipientName.trim();
      if (!recipientName || recipientName === certificate.recipientName) continue;
      await tx.update(giftCertificates).set({ recipientName }).where(eq(giftCertificates.id, certificate.id));
      changed.push(certificate.sequence);
    }
    if (changed.length) await tx.insert(auditEvents).values({
      actorId: actor(req).id, module: "gifts", recordId: owned.id, action: "gift-recipient-names-updated",
      reason: "Purchaser added recipient names without providing recipient contact details.",
      after: { sequences: changed },
    });
    return owned;
  });
  res.json(api.UpdateGiftRecipientsResponse.parse(await giftOrderDTO(order)));
});
router.post("/v1/gift-orders/:id/payment", async (req, res): Promise<void> => {
  const { id } = api.StartGiftPaymentParams.parse(req.params);
  res.json(api.StartGiftPaymentResponse.parse(await startGiftPayment(id, actor(req).id)));
});
router.post("/v1/gift-orders/:id/verify", async (req, res): Promise<void> => {
  const { id } = api.VerifyGiftPaymentParams.parse(req.params), input = api.VerifyGiftPaymentBody.parse(req.body);
  const order = await ownGiftOrder(id, actor(req).id);
  if (!order.providerOrderId || order.providerOrderId !== input.providerOrderId ||
    !verifyCheckoutSignature(order.providerOrderId, input.paymentId, input.signature)) throw new PlatformError(400, "Payment signature verification failed. No gift certificates were issued.");
  res.json(api.VerifyGiftPaymentResponse.parse(await giftOrderDTO(await checkGiftPayment(order, input.paymentId))));
});
router.get("/v1/gift-orders/:id/certificates.pdf", printLimit, async (req, res): Promise<void> => {
  const { id } = api.DownloadGiftBatchParams.parse(req.params), { from, count } = api.DownloadGiftBatchQueryParams.parse(req.query);
  const order = await ownGiftOrder(id, actor(req).id);
  requirePaidGift(order);
  if (from > order.quantity || from + count - 1 > order.quantity) throw new PlatformError(400, "Choose a print range within the purchased quantity.");
  const rows = await db.select().from(giftCertificates).where(eq(giftCertificates.orderId, id)).orderBy(giftCertificates.sequence);
  const data = await Promise.all(rows.slice(from - 1, from - 1 + count).map(item => giftCertificateData(item, order, true)));
  const pdf = await certificatePdfPages(data);
  res.type("application/pdf").setHeader("Content-Disposition", `attachment; filename="Pick-My-Tree-${order.mode === "test" ? "TEST-" : ""}Gifts-${id}-${from}-${from + count - 1}.pdf"`);
  res.send(Buffer.from(pdf));
});
router.post("/v1/gifts/inspect", noStore, scanLimit, async (req, res): Promise<void> => {
  const { code } = api.InspectGiftBody.parse(req.body), found = await inspectGiftCode(code);
  res.json(api.InspectGiftResponse.parse(redemptionDTO(found.item, found.order)));
});
router.post("/v1/gifts/redeem", noStore, scanLimit, identify, async (req, res): Promise<void> => {
  res.json(api.RedeemGiftResponse.parse(await claimGift(actor(req), api.RedeemGiftBody.parse(req.body))));
});
router.get("/v1/me/gifts", noStore, identify, async (req, res): Promise<void> => {
  const rows = await db.select({ item: giftCertificates, order: giftOrders }).from(giftCertificates)
    .innerJoin(giftOrders, eq(giftCertificates.orderId, giftOrders.id)).where(eq(giftCertificates.claimedBy, actor(req).id)).orderBy(desc(giftCertificates.claimedAt));
  const allocations = rows.length ? await db.select().from(giftHarvestAllocations)
    .where(inArray(giftHarvestAllocations.giftCertificateId, rows.map(row => row.item.id)))
    .orderBy(desc(giftHarvestAllocations.createdAt)) : [];
  const byCertificate = new Map<string, typeof allocations>();
  for (const allocation of allocations) {
    const list = byCertificate.get(allocation.giftCertificateId) ?? [];
    list.push(allocation); byCertificate.set(allocation.giftCertificateId, list);
  }
  res.json(api.ListMyGiftsResponse.parse(rows.map(row =>
    claimDTO(row.item, row.order, byCertificate.get(row.item.id) ?? []))));
});
router.get("/v1/me/gifts/:id/certificate.pdf", noStore, identify, printLimit, async (req, res): Promise<void> => {
  const { id } = api.DownloadClaimedGiftCertificateParams.parse(req.params), found = await ownGiftClaim(id, actor(req).id);
  const pdf = await certificatePdf(await giftCertificateData(found.item, found.order, false));
  res.type("application/pdf").setHeader("Content-Disposition", `attachment; filename="Pick-My-Tree-${found.order.mode === "test" ? "TEST-" : ""}Gift-${id}.pdf"`);
  res.send(Buffer.from(pdf));
});
export default router;
