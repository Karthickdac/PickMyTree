import type { z } from "zod";
import { GetAdoptionCertificateResponse } from "@workspace/api-zod";
import { ownOrder } from "../adoption-orders";
import { ownTestOrder } from "../razorpay-test-orders";
import { PlatformError } from "../access";
import { verificationUrl } from "./qr-codes";

export type CertificateData = z.infer<typeof GetAdoptionCertificateResponse> & { giftRedeemable?: boolean };
const text = (value: unknown) => typeof value === "string" && value.trim() ? value : null;

// Certificates are derived from the saved payment/agreement snapshot, never
// client input or an editable profile. Repeated downloads retain the same ID.
export async function readCertificate(orderId: string, customerId: string, testTable: boolean, includeLink = true): Promise<CertificateData> {
  const row = testTable ? await ownTestOrder(orderId, customerId) : await ownOrder(orderId, customerId);
  const testOnly = testTable || ("mode" in row && row.mode === "test");
  const issuedAt = "completedAt" in row ? row.completedAt : row.activatedAt;
  const cashRecorded = !testTable && "paymentMethod" in row && row.paymentMethod === "cash" &&
    !!row.cashReceiptReference && !!row.cashRecordedBy && ["signed-paper", "customer-otp"].includes(row.consentMethod);
  const gatewayPaymentVerified = !!row.paymentId && /^pay_[A-Za-z0-9]+$/.test(row.paymentId) &&
    !!row.providerOrderId && /^order_[A-Za-z0-9]+$/.test(row.providerOrderId);
  if (row.state !== "active" || (!cashRecorded && !gatewayPaymentVerified) || !issuedAt) {
    throw new PlatformError(409, "Your certificate becomes available after payment has been verified successfully.");
  }
  const year = new Intl.DateTimeFormat("en", { year: "numeric", timeZone: "Asia/Kolkata" }).format(issuedAt);
  return GetAdoptionCertificateResponse.parse({
    ...(includeLink ? { verificationUrl: await verificationUrl(testTable ? "t" : "a", row.id, testOnly) } : {}),
    certificateKind: "adoption",
    id: `PMT-${testOnly ? "TEST-" : ""}${year}-${row.id.replaceAll("-", "").toUpperCase()}`,
    orderId: row.id, testOnly, adopterName: row.customerName,
    treeName: row.treeSnapshot.name, treeCode: row.treeSnapshot.treeCode,
    species: text(row.treeSnapshot.species), variety: text(row.treeSnapshot.variety),
    farmName: text(row.treeSnapshot.farmName), schemeName: row.agreement.name,
    harvestBenefit: row.agreement.benefit, durationMonths: row.agreement.durationMonths,
    issuedAt: issuedAt.toISOString(),
    startsAt: !testOnly && "activatedAt" in row ? row.activatedAt?.toISOString() ?? null : null,
    endsAt: !testOnly && "endsAt" in row ? row.endsAt?.toISOString() ?? null : null,
  });
}
