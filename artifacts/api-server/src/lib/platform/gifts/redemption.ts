import { and, eq } from "drizzle-orm";
import { db, giftOrders, giftCertificates, giftHarvestAllocations, auditEvents, type GiftCertificateRecord, type GiftOrderRecord } from "@workspace/db";
import { InspectGiftResponse, RedeemGiftBody, RedeemGiftResponse } from "@workspace/api-zod";
import type { z } from "zod";
import { PlatformError, type Actor } from "../access";
import { commerceLock } from "../adoption-orders";
import { hashGiftCode } from "../certificates/qr-codes";
import { giftNumber, giftState } from "./orders";
import { giftHarvestAllocationDTO } from "./harvest";
import { notify } from "../notifications";

export function redemptionDTO(item: GiftCertificateRecord, order: GiftOrderRecord) {
  return InspectGiftResponse.parse({
    id: item.id, number: giftNumber(item.id, order.mode === "test"), title: order.campaignSnapshot.title,
    occasion: order.campaignSnapshot.occasion, message: order.campaignSnapshot.message, allocationMode: order.campaignSnapshot.allocationMode,
    groupTreeCode: item.entitlementSnapshot.groupTreeCode ?? null, benefit: item.entitlementSnapshot.benefit,
    testOnly: order.mode === "test", status: giftState(order, Boolean(item.claimedBy)), redeemUntil: order.redeemUntil,
    endsAt: order.endsAt, agreement: order.agreement,
  });
}
export function claimDTO(item: GiftCertificateRecord, order: GiftOrderRecord, allocations: (typeof giftHarvestAllocations.$inferSelect)[] = []) {
  return RedeemGiftResponse.parse({ ...redemptionDTO(item, order), recipientName: item.recipientName, fulfilment: item.fulfilment,
    deliveryAddress: item.deliveryAddress, claimedAt: item.claimedAt,
    allocations: allocations.map(row => giftHarvestAllocationDTO(row, true)) });
}
export async function inspectGiftCode(code: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) throw new PlatformError(404, "This gift code is invalid or unavailable.");
  const [found] = await db.select({ item: giftCertificates, order: giftOrders }).from(giftCertificates)
    .innerJoin(giftOrders, eq(giftCertificates.orderId, giftOrders.id)).where(eq(giftCertificates.tokenHash, hashGiftCode(code)));
  if (!found) throw new PlatformError(404, "This gift code is invalid or unavailable.");
  return found;
}
export async function claimGift(a: Actor, input: z.infer<typeof RedeemGiftBody>) {
  if (!input.acceptedTerms) throw new PlatformError(400, "Accept the displayed gift scheme terms.");
  if (!/^[A-Za-z0-9_-]{43}$/.test(input.code)) throw new PlatformError(404, "This gift code is invalid or unavailable.");
  return db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [item] = await tx.select().from(giftCertificates).where(eq(giftCertificates.tokenHash, hashGiftCode(input.code))).for("update");
    if (!item) throw new PlatformError(404, "This gift code is invalid or unavailable.");
    const [order] = await tx.select().from(giftOrders).where(eq(giftOrders.id, item.orderId)).for("update");
    if (!order || order.state !== "active" || !order.paymentId || !order.providerOrderId || !order.paidAt) throw new PlatformError(409, "This gift is not available for redemption. Contact the organiser.");
    if (item.claimedBy) {
      if (item.claimedBy === a.id) {
        const allocations = await tx.select().from(giftHarvestAllocations)
          .where(eq(giftHarvestAllocations.giftCertificateId, item.id)).orderBy(giftHarvestAllocations.createdAt);
        return claimDTO(item, order, allocations);
      }
      throw new PlatformError(409, "This gift has already been claimed. Each QR can be redeemed only once.");
    }
    if (giftState(order, false) !== "unclaimed" || !order.endsAt || order.endsAt.valueOf() <= Date.now()) throw new PlatformError(409, "This gift's redemption period has ended.");
    const methods = order.agreement.fulfilmentMethods as string[];
    if (!methods.includes(input.fulfilment) || input.fulfilment === "sale-settlement" ||
      input.fulfilment === "delivery" && Number(order.agreement.deliveryFeePaise) !== 0) throw new PlatformError(400, "Choose the plan's included pickup or delivery option. No extra payment is required.");
    if (input.fulfilment === "delivery" && (input.deliveryAddress?.trim().length ?? 0) < 10) throw new PlatformError(400, "Enter the complete delivery address.");
    const [saved] = await tx.update(giftCertificates).set({ claimedBy: a.id, claimedAt: new Date(), recipientName: input.name.trim(),
      fulfilment: input.fulfilment, deliveryAddress: input.fulfilment === "delivery" ? input.deliveryAddress!.trim() : "" })
      .where(and(eq(giftCertificates.id, item.id))).returning();
    const allocations = await tx.select().from(giftHarvestAllocations)
      .where(eq(giftHarvestAllocations.giftCertificateId, item.id)).orderBy(giftHarvestAllocations.createdAt);
    await tx.insert(auditEvents).values({ actorId: a.id, module: "gifts", recordId: item.id, action: "gift-redeemed",
      reason: "Verified mobile account claimed one prepaid scheme entitlement and accepted the saved terms",
      after: { orderId: order.id, testOnly: order.mode === "test", allocationMode: order.campaignSnapshot.allocationMode } });
    await notify(tx, { userId: a.id, eventKey: `gift:${item.id}:claimed`, title: order.mode === "test" ? "Test gift claimed" : "Your harvest gift is claimed",
      body: order.mode === "test" ? "Test Mode only. No live harvest entitlement was created." : `${order.agreement.benefit}. View your saved scheme and fulfilment details.`,
      titleTa: "உங்கள் அறுவடைப் பரிசு", bodyTa: order.mode === "test" ? "சோதனை மட்டுமே. உண்மையான அறுவடை உரிமை வழங்கப்படவில்லை." : String(order.agreement.benefit),
       href: "/portal/gifts", templateKey: "gift-claimed", variables: { benefit: String(order.agreement.benefit) } });
    return claimDTO(saved!, order, allocations);
  });
}
export async function ownGiftClaim(id: string, customerId: string) {
  const [found] = await db.select({ item: giftCertificates, order: giftOrders }).from(giftCertificates)
    .innerJoin(giftOrders, eq(giftCertificates.orderId, giftOrders.id))
    .where(and(eq(giftCertificates.id, id), eq(giftCertificates.claimedBy, customerId)));
  if (!found) throw new PlatformError(404, "Gift entitlement not found.");
  if (found.order.state !== "active") throw new PlatformError(409, "This gift is currently unavailable. Contact support.");
  return found;
}
