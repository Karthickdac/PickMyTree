import { eq } from "drizzle-orm";
import { db, adoptionOrders, razorpayTestOrders, giftCertificates, giftOrders, type GiftCertificateRecord, type GiftOrderRecord } from "@workspace/db";
import { VerifyPurchaseCertificateResponse } from "@workspace/api-zod";
import { PlatformError } from "../errors";
import { readCertificate, type CertificateData } from "../certificates/certificate-data";
import { decodeVerificationCode, giftUrl, verificationUrl } from "../certificates/qr-codes";
import { giftNumber, giftState } from "./orders";

export function requirePaidGift(order: GiftOrderRecord) {
  if (order.state !== "active" || !order.paidAt || !/^pay_[A-Za-z0-9]+$/.test(order.paymentId ?? "") ||
    !/^order_[A-Za-z0-9]+$/.test(order.providerOrderId ?? "")) {
    throw new PlatformError(409, "Certificates are issued only after the gift batch payment is verified.");
  }
}
export async function giftCertificateData(item: GiftCertificateRecord, order: GiftOrderRecord, redeemable: boolean): Promise<CertificateData> {
  requirePaidGift(order);
  const testOnly = order.mode === "test", shared = order.campaignSnapshot.allocationMode === "shared-tree";
  return {
    id: giftNumber(item.id, testOnly), orderId: order.id, testOnly, certificateKind: shared ? "shared-tree-gift" : "yield-gift",
    adopterName: item.recipientName.trim() || order.customerName,
    treeName: shared ? "Shared harvest group" : "Scheme yield entitlement",
    treeCode: String(item.entitlementSnapshot.groupTreeCode ?? "Harvest pool"),
    farmName: String(item.entitlementSnapshot.farmName ?? ""),
    schemeName: String(order.agreement.name), harvestBenefit: String(item.entitlementSnapshot.benefit),
    durationMonths: Number(order.agreement.durationMonths), issuedAt: order.paidAt!,
    startsAt: testOnly ? null : order.paidAt, endsAt: testOnly ? null : order.endsAt,
    giftTitle: String(order.campaignSnapshot.title), giftMessage: String(order.campaignSnapshot.message),
    redeemUntil: order.redeemUntil, giftRedeemable: redeemable,
    verificationUrl: redeemable ? giftUrl(item.encryptedToken, testOnly) : await verificationUrl("g", item.id, testOnly),
  };
}
export async function verifyCertificate(code: string) {
  const unavailable = { status: "unavailable", testOnly: false, certificateId: null, kind: "adoption", schemeName: null,
    benefit: null, treeCode: null, issuedAt: null, message: "This certificate could not be verified. Check the QR or contact Pick My Tree." };
  const source = await decodeVerificationCode(code);
  if (!source) return VerifyPurchaseCertificateResponse.parse(unavailable);
  if (source.kind === "g") {
    const [found] = await db.select({ item: giftCertificates, order: giftOrders }).from(giftCertificates)
      .innerJoin(giftOrders, eq(giftCertificates.orderId, giftOrders.id)).where(eq(giftCertificates.id, source.id));
    if (!found) return VerifyPurchaseCertificateResponse.parse(unavailable);
    try { requirePaidGift(found.order); } catch { return VerifyPurchaseCertificateResponse.parse(unavailable); }
    const test = found.order.mode === "test";
    return VerifyPurchaseCertificateResponse.parse({
      status: test ? "test" : "verified", testOnly: test, certificateId: giftNumber(found.item.id, test),
      kind: found.order.campaignSnapshot.allocationMode === "shared-tree" ? "shared-tree-gift" : "yield-gift",
      schemeName: found.order.agreement.name, benefit: found.item.entitlementSnapshot.benefit,
      treeCode: found.item.entitlementSnapshot.groupTreeCode ?? null, issuedAt: found.order.paidAt,
      message: test ? "Test Mode certificate. No real payment or harvest entitlement was created." :
        `Prepaid harvest gift purchase verified. Gift status: ${giftState(found.order, Boolean(found.item.claimedBy))}. This is not an exclusive tree adoption.`,
    });
  }
  const table = source.kind === "t" ? razorpayTestOrders : adoptionOrders;
  const [order] = await db.select().from(table).where(eq(table.id, source.id));
  if (!order) return VerifyPurchaseCertificateResponse.parse(unavailable);
  const cashReceiptVerified = source.kind === "a" && "paymentMethod" in order && order.paymentMethod === "cash" &&
    !!order.cashReceiptReference && !!order.cashRecordedBy &&
    ["signed-paper", "customer-otp"].includes(order.consentMethod);
  let certificate: CertificateData;
  try { certificate = await readCertificate(order.id, order.customerId, source.kind === "t", false); }
  catch (error) { if (!(error instanceof PlatformError)) throw error; return VerifyPurchaseCertificateResponse.parse(unavailable); }
  const expired = !!certificate.endsAt && certificate.endsAt.valueOf() <= Date.now();
  return VerifyPurchaseCertificateResponse.parse({
    status: certificate.testOnly ? "test" : "verified", testOnly: certificate.testOnly, certificateId: certificate.id,
    kind: "adoption", schemeName: certificate.schemeName, benefit: certificate.harvestBenefit, treeCode: certificate.treeCode,
    issuedAt: certificate.issuedAt,
    message: certificate.testOnly ? "Test Mode certificate. No real payment or adoption was created." :
      expired ? "Purchase verified. The recorded adoption term has ended." :
        cashReceiptVerified ? "Adoption verified against the office-recorded cash receipt and signed-consent record." :
          "Purchase verified against Pick My Tree's recorded, captured payment.",
  });
}
