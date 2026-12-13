import { and, desc, eq } from "drizzle-orm";
import { db, giftOrders, giftCampaigns, giftCertificates, giftAllocations, auditEvents, type GiftOrderRecord } from "@workspace/db";
import { GetGiftOrderResponse, ReserveGiftOrderBody } from "@workspace/api-zod";
import type { z } from "zod";
import { PlatformError, type Actor } from "../access";
import { commerceLock } from "../adoption-orders";
import { campaignAvailability, giftPrice } from "./campaigns";
import { makeGiftCode, printingReady } from "../certificates/qr-codes";
import { paymentAvailability } from "../razorpay";

export function giftNumber(id: string, test: boolean) { return `PMT-${test ? "TEST-" : ""}GIFT-${id.replaceAll("-", "").toUpperCase()}`; }
export function giftState(order: GiftOrderRecord, claimed: boolean) {
  if (order.state !== "active" || !order.paymentId || !order.paidAt) return order.state === "revoked" || order.state === "payment-review" ? "unavailable" : "awaiting-payment";
  if (claimed) return "claimed";
  return !order.redeemUntil || order.redeemUntil.valueOf() <= Date.now() ? "expired" : "unclaimed";
}
export function endOfGiftTerm(start: Date, months: number) {
  const end = new Date(start), day = end.getUTCDate();
  end.setUTCDate(1); end.setUTCMonth(end.getUTCMonth() + months);
  const last = new Date(end); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
  end.setUTCDate(Math.min(day, last.getUTCDate())); return end;
}
export async function ownGiftOrder(id: string, customerId: string) {
  const [order] = await db.select().from(giftOrders).where(and(eq(giftOrders.id, id), eq(giftOrders.customerId, customerId)));
  if (!order) throw new PlatformError(404, "Gift order not found.");
  return order;
}
export async function giftOrderDTO(order: GiftOrderRecord) {
  const items = await db.select().from(giftCertificates).where(eq(giftCertificates.orderId, order.id)).orderBy(giftCertificates.sequence);
  const expired = order.expiresAt.valueOf() <= Date.now() && ["reserved", "creating-payment", "payment-pending"].includes(order.state);
  const baseUnitFeePaise = Number(order.campaignSnapshot.baseUnitFeePaise ?? order.unitFeePaise);
  const discountBps = Number(order.campaignSnapshot.discountBps ?? 0);
  return GetGiftOrderResponse.parse({
    ...order, title: order.campaignSnapshot.title, occasion: order.campaignSnapshot.occasion, message: order.campaignSnapshot.message,
    allocationMode: order.campaignSnapshot.allocationMode, groupTreeCode: order.campaignSnapshot.groupTreeCode ?? null,
    schemeName: order.agreement.name, benefit: order.agreement.benefit, testOnly: order.mode === "test",
    baseUnitFeePaise, discountBps,
    status: expired ? "expired" : order.state,
    certificates: items.map(i => ({ id: i.id, number: giftNumber(i.id, order.mode === "test"), sequence: i.sequence,
      status: giftState(order, Boolean(i.claimedBy)), claimedAt: i.claimedAt, recipientName: i.recipientName })),
  });
}
export async function reserveGift(a: Actor, verifiedPhone: string, input: z.infer<typeof ReserveGiftOrderBody>) {
  const payment = paymentAvailability();
  if (!payment.acceptingPayments || payment.mode === "unconfigured" || !printingReady(payment.mode === "test")) throw new PlatformError(503, "Gift checkout and printable certificate links are not configured.");
  if (!input.acceptedTerms) throw new PlatformError(400, "Accept the displayed gift scheme terms before continuing.");
  return db.transaction(async tx => {
    await tx.execute(commerceLock);
    const [retry] = await tx.select().from(giftOrders).where(and(eq(giftOrders.customerId, a.id), eq(giftOrders.idempotencyKey, input.idempotencyKey)));
    if (retry) {
      if (retry.campaignId !== input.campaignId || retry.quantity !== input.quantity || retry.customerName !== input.name.trim() ||
        retry.campaignSnapshot.occasion !== input.occasion.trim() || retry.campaignSnapshot.message !== input.message.trim() ||
        retry.campaignSnapshot.version !== input.campaignVersion || retry.agreement.version !== input.schemeVersion) throw new PlatformError(409, "This retry reference belongs to different gift order details.");
      return retry;
    }
    const [campaign] = await tx.select().from(giftCampaigns).where(eq(giftCampaigns.id, input.campaignId)).for("update");
    if (!campaign?.published || campaign.version !== input.campaignVersion) throw new PlatformError(409, "This gift plan changed. Reload before paying.");
    const available = await campaignAvailability(campaign, tx), agreement = available.agreement;
    if (!agreement || agreement.version !== input.schemeVersion) throw new PlatformError(409, "The scheme terms changed. Review the current version.");
    if (input.quantity < campaign.minQuantity || input.quantity > available.available) throw new PlatformError(409, "That gift quantity is not available. Refresh the current plan.");
    const price = giftPrice(agreement.feePaise, campaign.priceTiers, input.quantity);
    const { baseUnitFeePaise: baseFee, discountBps, tier: priceTier, unitFeePaise: fee } = price;
    const tax = Math.round(fee * agreement.taxBps / 10000), total = (fee + tax) * input.quantity;
    if (!Number.isSafeInteger(total) || total < 100 || total > 2_000_000_000) throw new PlatformError(400, "Choose a smaller batch quantity for this plan.");
    const [order] = await tx.insert(giftOrders).values({
      customerId: a.id, verifiedPhone, campaignId: campaign.id, idempotencyKey: input.idempotencyKey,
      customerName: input.name.trim(), quantity: input.quantity, mode: payment.mode,
      totalPaise: total, unitFeePaise: fee, unitTaxPaise: tax, agreement,
      campaignSnapshot: { title: campaign.title, version: campaign.version, occasion: input.occasion.trim(), message: input.message.trim(),
        allocationMode: campaign.allocationMode, redemptionDays: campaign.redemptionDays, farmName: available.farmName,
        baseUnitFeePaise: baseFee, discountBps, unitFeePaise: fee, appliedPriceTier: priceTier ?? null,
        schemeConfiguration: available.c,
        groupTreeCode: campaign.allocationMode === "shared-tree" ? available.slots[0]?.tree.data.treeCode ?? null : null },
      expiresAt: new Date(Date.now() + 10 * 60_000),
    }).returning();
    let remaining = input.quantity;
    for (const candidate of available.slots) {
      const count = Math.min(remaining, candidate.slots);
      if (!count) break;
      await tx.insert(giftAllocations).values({
        orderId: order!.id, treeId: candidate.tree.id, approvalId: candidate.approvalId, slots: count,
        capacityBps: Math.min(10000, count * candidate.capacityBps),
        certificateSequenceStart: input.quantity - remaining + 1,
      });
      remaining -= count;
    }
    if (remaining) throw new PlatformError(409, "Backing harvest capacity changed. Please reload.");
    // Codes exist privately while reserved but cannot be printed or redeemed
    // before captured-payment verification. Only hashes are used for lookup.
    await tx.insert(giftCertificates).values(Array.from({ length: input.quantity }, (_, index) => {
      const token = makeGiftCode();
      return { orderId: order!.id, sequence: index + 1, tokenHash: token.tokenHash, encryptedToken: token.encryptedToken,
        entitlementSnapshot: { benefit: agreement.benefit, schemeName: agreement.name, allocationMode: campaign.allocationMode,
          groupTreeCode: order!.campaignSnapshot.groupTreeCode, farmName: available.farmName } };
    }));
    await tx.insert(auditEvents).values({ actorId: a.id, module: "gifts", recordId: order!.id, action: "gift-batch-reserved",
      reason: "Purchaser accepted the saved scheme version and prepaid per-recipient benefit",
      after: { quantity: input.quantity, mode: payment.mode, totalPaise: total, allocationMode: campaign.allocationMode } });
    return order!;
  });
}
