import { and, eq } from "drizzle-orm";
import { db, giftCampaigns, workflowRecords, type GiftCampaignRecord } from "@workspace/db";
import { CreateManagedSchemeBody, CreateGiftCampaignBody, GetGiftCatalogueResponse } from "@workspace/api-zod";
import type { z } from "zod";
import { isAdmin, requireMfa, PlatformError, type Actor } from "../access";
import { capacityUsed, offerFromApproval, treeOffers, type Reader } from "../adoption-eligibility";
import { testOffersForTree } from "../razorpay-test-orders";
import { paymentAvailability } from "../razorpay";
import { printingReady } from "../certificates/qr-codes";

export function giftStaff(a: Actor) {
  if (!isAdmin(a)) throw new PlatformError(403, "Only a platform administrator can manage gift schemes.");
}
export function giftPrice(baseUnitFeePaise: number, tiers: GiftCampaignRecord["priceTiers"], quantity: number) {
  const tier = [...tiers].sort((a, b) => a.minimumQuantity - b.minimumQuantity)
    .filter(item => quantity >= item.minimumQuantity).at(-1);
  const discountBps = tier?.discountBps ?? 0;
  return {
    baseUnitFeePaise, discountBps, tier: tier ?? null,
    unitFeePaise: Math.round(baseUnitFeePaise * (10000 - discountBps) / 10000),
  };
}
export async function campaignAvailability(campaign: GiftCampaignRecord, reader: Reader = db) {
  const [scheme] = await reader.select().from(workflowRecords).where(and(eq(workflowRecords.id, campaign.schemeId), eq(workflowRecords.module, "schemes")));
  const input = CreateManagedSchemeBody.safeParse({ name: scheme?.title, configuration: scheme?.data.configuration });
  if (!input.success) throw new PlatformError(409, "The linked scheme needs configuration in Scheme Management.");
  const c = input.data.configuration as z.infer<typeof CreateManagedSchemeBody>["configuration"];
  const testOnly = paymentAvailability().mode === "test";
  if (c.allocationType !== "fixed-quantity" && c.allocationType !== "harvest-share") throw new PlatformError(409, "Bulk gifts require a fixed-yield or shared-harvest scheme, not an exclusive-tree or sale-proceeds scheme.");
  if (!c.fulfilmentMethods.includes("pickup") && !(c.fulfilmentMethods.includes("delivery") && c.deliveryFeePaise === 0)) {
    throw new PlatformError(409, "Gift schemes need pickup or included delivery so recipients do not pay again.");
  }
  const treeIds = campaign.allocationMode === "shared-tree" ? [campaign.groupTreeId!] : c.treeIds;
  if (!treeIds.length || treeIds.some((id: string) => !c.treeIds.includes(id))) throw new PlatformError(409, "Choose scheme-compatible backing trees for this gift plan.");
  const trees = await reader.select().from(workflowRecords).where(eq(workflowRecords.module, "trees"));
  const candidates = trees.filter(t => treeIds.includes(t.id));
  const slots: { tree: typeof candidates[number]; approvalId: string | null; slots: number; capacityBps: number }[] = [];
  let agreement: ReturnType<typeof offerFromApproval> | null = null;
  const bps = c.allocationType === "fixed-quantity" ? Math.ceil(10000 / c.maxAdopters) : Math.ceil(c.sharePercent * 100);
  for (const tree of candidates) {
    const approval = testOnly ? undefined : (await treeOffers(tree, reader)).find(a => a.recordId === campaign.schemeId);
    const offer = testOnly ? (await testOffersForTree(tree.id)).find(o => o.schemeId === campaign.schemeId) : approval && offerFromApproval(approval);
    if (!offer) continue;
    agreement ??= offer;
    const used = testOnly ? [] : await capacityUsed(tree.id, "live", reader);
    const occupied = used.reduce((sum, o) => sum + o.capacityBps, 0);
    const schemeSlots = used.filter(o => o.approvalId === approval?.id).reduce((sum, o) => sum + (o.slots ?? 1), 0);
    const available = testOnly ? campaign.maxQuantity : Math.min(c.maxAdopters - schemeSlots, Math.floor((10000 - occupied) / bps));
    if (available > 0) slots.push({ tree, approvalId: approval?.id ?? null, slots: available, capacityBps: bps });
  }
  if (agreement) {
    // Recipients never enter a second checkout. Charged delivery / cash settlement
    // cannot be silently selected when claiming an already prepaid gift.
     agreement = { ...agreement, fulfilmentMethods: agreement.fulfilmentMethods.filter((m: string) => m === "pickup" || (m === "delivery" && c.deliveryFeePaise === 0)) };
  }
  const [farm] = c.farmId ? await reader.select().from(workflowRecords).where(eq(workflowRecords.id, c.farmId)) : [];
  return { c, scheme, agreement, slots, farmName: farm?.title ?? "", available: Math.min(campaign.maxQuantity, slots.reduce((sum, s) => sum + s.slots, 0)) };
}
export async function campaignDTO(row: GiftCampaignRecord) {
  let availability: Awaited<ReturnType<typeof campaignAvailability>> | undefined, message: string | null = null;
  try { availability = await campaignAvailability(row); } catch (error) {
    if (!(error instanceof PlatformError)) throw error;
    message = error.message;
  }
  if (!message && !availability?.agreement) message = "This gift plan is not available for checkout.";
  return {
    ...row, published: Boolean(row.published), groupTreeId: row.groupTreeId ?? null,
    schemeName: availability?.scheme?.title ?? "Configure linked scheme", benefit: availability?.agreement?.benefit ?? "",
    unitFeePaise: availability?.c.feePaise ?? 0,
    unitTaxPaise: availability ? Math.round(availability.c.feePaise * availability.c.taxBps / 10000) : 0,
    durationMonths: availability?.c.durationMonths ?? 0, availableQuantity: availability?.available ?? 0,
    agreement: availability?.agreement ?? null, unavailableMessage: message,
  };
}
export async function catalogue() {
  const rows = await db.select().from(giftCampaigns).where(eq(giftCampaigns.published, 1));
  const p = paymentAvailability(), ready = printingReady(p.mode === "test");
  return GetGiftCatalogueResponse.parse({
    campaigns: await Promise.all(rows.map(campaignDTO)), testOnly: p.mode === "test",
    paymentAvailable: p.acceptingPayments && ready, printingReady: ready,
  });
}
export async function saveCampaign(a: Actor, input: z.infer<typeof CreateGiftCampaignBody>, id?: string) {
  giftStaff(a); requireMfa(a);
  if (input.minQuantity > input.maxQuantity) throw new PlatformError(400, "Maximum quantity must be at least the minimum.");
  const priceTiers = input.priceTiers as GiftCampaignRecord["priceTiers"];
  if (priceTiers.some((tier, index) =>
    tier.minimumQuantity < input.minQuantity || tier.minimumQuantity > input.maxQuantity ||
    (index > 0 && tier.minimumQuantity <= priceTiers[index - 1]!.minimumQuantity))) {
    throw new PlatformError(400, "Price tiers must use unique, increasing quantities within the campaign range.");
  }
  if ((input.allocationMode === "shared-tree") !== Boolean(input.groupTreeId)) throw new PlatformError(400, "Choose a group tree only for shared-tree gifting.");
  const { version, ...rest } = input;
  const candidate = { ...rest, id: id ?? "", published: input.published ? 1 : 0, version: version ?? 1, createdBy: a.id, updatedAt: new Date() };
  await campaignAvailability(candidate);
  if (id) {
    if (!version) throw new PlatformError(400, "Reload the campaign before editing.");
    const [saved] = await db.update(giftCampaigns).set({ ...candidate, id, version: version + 1 })
      .where(and(eq(giftCampaigns.id, id), eq(giftCampaigns.version, version))).returning();
    if (!saved) throw new PlatformError(409, "This campaign changed. Reload before saving.");
    return saved;
  }
  const { id: ignored, ...values } = candidate;
  const [saved] = await db.insert(giftCampaigns).values(values).returning();
  return saved!;
}
