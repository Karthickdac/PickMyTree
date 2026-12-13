import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { platformUsers } from "./identity";
import { adoptionApprovals, adoptionOrders } from "./adoption-commerce";
import { harvestLots } from "./harvest-ledger";
import { workflowRecords } from "./records";
import { giftOrders, giftCertificates } from "./tree-gifts";

// Records actual measured produce assigned to one paid, live adoption contract.
// Delivery and sale proceeds are separate workflows; this table never claims
// packing, dispatch, customer receipt or payment settlement.
export const harvestAllocations = pgTable("pat_harvest_allocations", {
  id: uuid("id").defaultRandom().primaryKey(),
  lotId: uuid("lot_id").notNull().references(() => harvestLots.id),
  lotRevision: integer("lot_revision").notNull(),
  orderId: uuid("order_id").notNull().references(() => adoptionOrders.id),
  customerId: uuid("customer_id").notNull().references(() => platformUsers.id),
  farmId: uuid("farm_id").notNull().references(() => workflowRecords.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  approvalId: uuid("approval_id").notNull().references(() => adoptionApprovals.id),
  season: text("season").notNull(),
  allocatedGrams: integer("allocated_grams").notNull(),
  entitlementGrams: integer("entitlement_grams"),
  fulfilment: text("fulfilment").notNull(),
  status: text("status").notNull().default("allocated"),
  schemeSnapshot: jsonb("scheme_snapshot").$type<Record<string, unknown>>().notNull(),
  harvestSnapshot: jsonb("harvest_snapshot").$type<Record<string, unknown>>().notNull(),
  reason: text("reason").notNull(),
  allocatedBy: uuid("allocated_by").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_harvest_allocation_lot_order").on(t.lotId, t.lotRevision, t.orderId),
  index("pat_harvest_allocation_customer_date").on(t.customerId, t.createdAt),
  index("pat_harvest_allocation_tree_season").on(t.treeId, t.season),
  index("pat_harvest_allocation_order").on(t.orderId, t.createdAt),
  check("pat_harvest_allocation_revision", sql`${t.lotRevision} > 0`),
  check("pat_harvest_allocation_positive", sql`${t.allocatedGrams} > 0`),
  check("pat_harvest_allocation_entitlement", sql`${t.entitlementGrams} IS NULL OR ${t.entitlementGrams} > 0`),
  check("pat_harvest_allocation_fulfilment", sql`${t.fulfilment} IN ('pickup','delivery')`),
  check("pat_harvest_allocation_status", sql`${t.status} IN ('allocated')`),
  check("pat_harvest_allocation_reason", sql`length(trim(${t.reason})) >= 5`),
]);

export const harvestAllocationRuns = pgTable("pat_harvest_allocation_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  lotId: uuid("lot_id").notNull().references(() => harvestLots.id),
  lotRevision: integer("lot_revision").notNull(),
  retainedGrams: integer("retained_grams").notNull(),
  allocatedGrams: integer("allocated_grams").notNull(),
  unallocatedGrams: integer("unallocated_grams").notNull(),
  eligibleOrderCount: integer("eligible_order_count").notNull(),
  eligibleGiftCertificateCount: integer("eligible_gift_certificate_count").notNull().default(0),
  allocationCount: integer("allocation_count").notNull(),
  reason: text("reason").notNull(),
  createdBy: uuid("created_by").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_harvest_allocation_run_revision").on(t.lotId, t.lotRevision),
  index("pat_harvest_allocation_run_date").on(t.createdAt),
  check("pat_harvest_allocation_run_revision", sql`${t.lotRevision} > 0`),
  check("pat_harvest_allocation_run_balances", sql`${t.retainedGrams} >= 0 AND ${t.allocatedGrams} >= 0 AND ${t.unallocatedGrams} >= 0 AND ${t.retainedGrams} = ${t.allocatedGrams} + ${t.unallocatedGrams}`),
  check("pat_harvest_allocation_run_counts", sql`${t.eligibleOrderCount} >= 0 AND ${t.allocationCount} >= 0`),
  check("pat_harvest_allocation_run_reason", sql`length(trim(${t.reason})) >= 10`),
]);

export const giftHarvestAllocations = pgTable("pat_gift_harvest_allocations", {
  id: uuid("id").defaultRandom().primaryKey(),
  lotId: uuid("lot_id").notNull().references(() => harvestLots.id),
  lotRevision: integer("lot_revision").notNull(),
  giftOrderId: uuid("gift_order_id").notNull().references(() => giftOrders.id),
  giftCertificateId: uuid("gift_certificate_id").notNull().references(() => giftCertificates.id),
  certificateSequence: integer("certificate_sequence").notNull(),
  farmId: uuid("farm_id").notNull().references(() => workflowRecords.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  approvalId: uuid("approval_id").notNull().references(() => adoptionApprovals.id),
  season: text("season").notNull(),
  allocatedGrams: integer("allocated_grams").notNull(),
  entitlementGrams: integer("entitlement_grams"),
  schemeSnapshot: jsonb("scheme_snapshot").$type<Record<string, unknown>>().notNull(),
  harvestSnapshot: jsonb("harvest_snapshot").$type<Record<string, unknown>>().notNull(),
  reason: text("reason").notNull(),
  allocatedBy: uuid("allocated_by").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_gift_harvest_allocation_lot_certificate").on(t.lotId, t.lotRevision, t.giftCertificateId),
  index("pat_gift_harvest_allocation_certificate").on(t.giftCertificateId, t.createdAt),
  index("pat_gift_harvest_allocation_order").on(t.giftOrderId, t.createdAt),
  check("pat_gift_harvest_allocation_revision", sql`${t.lotRevision} > 0`),
  check("pat_gift_harvest_allocation_sequence", sql`${t.certificateSequence} > 0`),
  check("pat_gift_harvest_allocation_positive", sql`${t.allocatedGrams} > 0`),
  check("pat_gift_harvest_allocation_entitlement", sql`${t.entitlementGrams} IS NULL OR ${t.entitlementGrams} > 0`),
  check("pat_gift_harvest_allocation_reason", sql`length(trim(${t.reason})) >= 5`),
]);
