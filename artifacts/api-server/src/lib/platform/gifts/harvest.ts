import type { giftHarvestAllocations } from "@workspace/db";
import { giftNumber } from "./orders";

export function giftHarvestAllocationDTO(row: typeof giftHarvestAllocations.$inferSelect, recipientClaimed = false) {
  const harvest = row.harvestSnapshot;
  const scheme = row.schemeSnapshot;
  const previousAllocatedGrams = Number(harvest.previousAllocatedGrams ?? 0);
  return {
    id: row.id,
    giftCertificateId: row.giftCertificateId,
    certificateSequence: row.certificateSequence,
    certificateNumber: giftNumber(row.giftCertificateId, false),
    recipientClaimed,
    lotId: row.lotId,
    lotRevision: row.lotRevision,
    lotCode: String(harvest.lotCode ?? ""),
    harvestDate: String(harvest.harvestDate ?? ""),
    harvestTime: harvest.harvestTime ? String(harvest.harvestTime) : null,
    season: row.season,
    treeName: String(harvest.treeName ?? ""),
    treeCode: String(harvest.treeCode ?? ""),
    farmName: String(harvest.farmName ?? ""),
    schemeName: String(scheme.name ?? "Gift plan"),
    allocatedGrams: row.allocatedGrams,
    entitlementGrams: row.entitlementGrams,
    previousAllocatedGrams,
    remainingEntitlementGrams: row.entitlementGrams === null
      ? null
      : Math.max(0, row.entitlementGrams - previousAllocatedGrams - row.allocatedGrams),
    createdAt: row.createdAt,
  };
}
