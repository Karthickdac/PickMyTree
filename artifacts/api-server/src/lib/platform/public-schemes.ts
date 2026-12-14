import { and, eq, inArray } from "drizzle-orm";
import { db, workflowRecords, type WorkflowRecord } from "@workspace/db";
import { CreateManagedSchemeBody } from "@workspace/api-zod";
import { schemeBenefit, validateSchemePublication } from "./schemes";
import { isPublicFarm, isPublicTree } from "./catalogue";

/** Public comparison uses an explicit allowlist; no evidence, contacts or legal-review references. */
export async function publishedPlanListings() {
  const records = await db.select().from(workflowRecords).where(and(
    inArray(workflowRecords.module, ["farms", "trees", "schemes"]),
    inArray(workflowRecords.status, ["listed", "available", "temporarily-unavailable", "published", "approved"]),
  ));
  const farms = new Map(records.filter(r => r.module === "farms" && isPublicFarm(r)).map(r => [r.id, r]));
  const trees = records.filter(r => r.module === "trees" && isPublicTree(r) && !!r.farmId && farms.has(r.farmId));
  return records.filter(r => r.module === "schemes" && ["published", "approved"].includes(r.status)).flatMap(record => {
    const input = CreateManagedSchemeBody.safeParse({ name: record.title, configuration: record.data.configuration });
    if (!input.success) return [];
    const c = input.data.configuration;
    try { validateSchemePublication(c); } catch { return []; }
    const matching = trees.filter(t => t.farmId === c.farmId && c.treeIds.includes(t.id) &&
      t.data.species === c.species && (!c.variety.trim() || c.variety.trim().toLowerCase() === String(t.data.variety).trim().toLowerCase()));
    if (!matching.length) return [];
    return [{
      id: record.id, name: record.title, version: record.version, feePaise: c.feePaise,
      durationMonths: c.durationMonths, entitlement: schemeBenefit(c), description: c.description,
      species: c.species, variety: c.variety, allocationType: c.allocationType, taxBps: c.taxBps,
      fulfilmentMethods: c.fulfilmentMethods, deliveryFeePaise: c.deliveryFeePaise, deliveryRegions: c.deliveryRegions,
      fulfilmentPolicy: c.fulfilmentPolicy, inclusions: c.inclusions, exclusions: c.exclusions,
      risks: c.risks, shortfallPolicy: c.shortfallPolicy, cancellationPolicy: c.cancellationPolicy,
      disclosures: [c.risks, c.shortfallPolicy, c.cancellationPolicy,
        "Review the harvest, fulfilment, costs and cancellation terms before purchase. Availability is specific to each tree."].filter(Boolean).join("\n\n"),
      trees: matching.map(t => ({
        id: t.id, name: t.title, treeCode: t.data.treeCode, species: t.data.species,
        variety: t.data.variety, farmName: farms.get(t.farmId!)!.title,
      })),
    }];
  }).sort((a, b) => a.feePaise - b.feePaise || a.name.localeCompare(b.name));
}

// A public scheme listing is deliberately separate from treeOffers(), which
// remains the authority for immutable approved contracts and purchase eligibility.
export async function publishedSchemesForTree(tree: WorkflowRecord) {
  const records = await db.select().from(workflowRecords).where(and(eq(workflowRecords.module, "schemes"), inArray(workflowRecords.status, ["published", "approved"])));
  return records.flatMap(record => {
    const input = CreateManagedSchemeBody.safeParse({ name: record.title, configuration: record.data.configuration });
    if (!input.success) return [];
    const c = input.data.configuration;
    if (c.farmId !== tree.farmId || !c.treeIds.includes(tree.id) || c.species !== tree.data.species ||
      (c.variety.trim() && c.variety.trim().toLowerCase() !== String(tree.data.variety).trim().toLowerCase())) return [];
    try { validateSchemePublication(c); } catch { return []; }
    return [{
      id: record.id, name: record.title, version: record.version, feePaise: c.feePaise,
      durationMonths: c.durationMonths, entitlement: schemeBenefit(c),
      disclosures: [c.risks, c.shortfallPolicy, c.cancellationPolicy,
        "Review the harvest, fulfilment, costs and cancellation terms before purchase. Availability is specific to each tree."].filter(Boolean).join("\n\n"),
    }];
  });
}
