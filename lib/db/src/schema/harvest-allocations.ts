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

export const harvestFulfilments = pgTable("pat_harvest_fulfilments", {
  id: uuid("id").defaultRandom().primaryKey(),
  lotId: uuid("lot_id").notNull().references(() => harvestLots.id),
  lotRevision: integer("lot_revision").notNull(),
  harvestAllocationId: uuid("harvest_allocation_id").references(() => harvestAllocations.id),
  giftHarvestAllocationId: uuid("gift_harvest_allocation_id").references(() => giftHarvestAllocations.id),
  farmId: uuid("farm_id").notNull().references(() => workflowRecords.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  season: text("season").notNull(),
  fulfilmentMethod: text("fulfilment_method").notNull(),
  quantityGrams: integer("quantity_grams").notNull(),
  packageReference: text("package_reference").notNull(),
  carrierName: text("carrier_name").notNull().default(""),
  trackingReference: text("tracking_reference").notNull().default(""),
  status: text("status").notNull().default("packed"),
  resumeStatus: text("resume_status"),
  lastEvidenceReference: text("last_evidence_reference").notNull().default(""),
  packedBy: uuid("packed_by").notNull().references(() => platformUsers.id),
  updatedBy: uuid("updated_by").notNull().references(() => platformUsers.id),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_harvest_fulfilment_package_reference").on(t.farmId, t.packageReference),
  index("pat_harvest_fulfilment_allocation").on(t.harvestAllocationId, t.createdAt),
  index("pat_harvest_fulfilment_gift_allocation").on(t.giftHarvestAllocationId, t.createdAt),
  index("pat_harvest_fulfilment_farm_status").on(t.farmId, t.status, t.createdAt),
  check("pat_harvest_fulfilment_source", sql`(${t.harvestAllocationId} IS NOT NULL AND ${t.giftHarvestAllocationId} IS NULL) OR (${t.harvestAllocationId} IS NULL AND ${t.giftHarvestAllocationId} IS NOT NULL)`),
  check("pat_harvest_fulfilment_revision", sql`${t.lotRevision} > 0`),
  check("pat_harvest_fulfilment_method", sql`${t.fulfilmentMethod} IN ('pickup','delivery')`),
  check("pat_harvest_fulfilment_quantity", sql`${t.quantityGrams} > 0`),
  check("pat_harvest_fulfilment_reference", sql`length(trim(${t.packageReference})) BETWEEN 2 AND 120`),
  check("pat_harvest_fulfilment_status", sql`${t.status} IN ('packed','ready','dispatched','delivered','collected','received','exception','cancelled')`),
  check("pat_harvest_fulfilment_resume", sql`${t.resumeStatus} IS NULL OR ${t.resumeStatus} IN ('packed','ready','dispatched','delivered','collected')`),
  check("pat_harvest_fulfilment_received", sql`${t.receivedAt} IS NULL OR ${t.status} = 'received'`),
]);

export const harvestFulfilmentEvents = pgTable("pat_harvest_fulfilment_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  fulfilmentId: uuid("fulfilment_id").notNull().references(() => harvestFulfilments.id),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  action: text("action").notNull(),
  reason: text("reason").notNull(),
  evidenceReference: text("evidence_reference").notNull().default(""),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  actorId: uuid("actor_id").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  index("pat_harvest_fulfilment_event_history").on(t.fulfilmentId, t.createdAt),
  check("pat_harvest_fulfilment_event_status", sql`${t.toStatus} IN ('packed','ready','dispatched','delivered','collected','received','exception','cancelled')`),
  check("pat_harvest_fulfilment_event_reason", sql`length(trim(${t.reason})) >= 5`),
]);

export const harvestFulfilmentEvidence = pgTable("pat_harvest_fulfilment_evidence", {
  id: uuid("id").defaultRandom().primaryKey(),
  fulfilmentId: uuid("fulfilment_id").notNull().references(() => harvestFulfilments.id),
  uploaderId: uuid("uploader_id").notNull().references(() => platformUsers.id),
  action: text("action").notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("pending"),
  reviewReason: text("review_reason"),
  sourcePath: text("source_path").notNull(),
  originalContentType: text("original_content_type").notNull(),
  originalByteSize: integer("original_byte_size").notNull(),
  objectPath: text("object_path"),
  byteSize: integer("byte_size"),
  sha256: text("sha256"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  index("pat_harvest_fulfilment_evidence_history").on(t.fulfilmentId, t.createdAt),
  index("pat_harvest_fulfilment_evidence_status").on(t.status, t.createdAt),
  check("pat_harvest_fulfilment_evidence_action", sql`${t.action} IN ('packing','dispatch','delivery','pickup','exception','other')`),
  check("pat_harvest_fulfilment_evidence_status_check", sql`${t.status} IN ('pending','ready','rejected')`),
  check("pat_harvest_fulfilment_evidence_bytes", sql`${t.originalByteSize} BETWEEN 1 AND 10485760 AND (${t.byteSize} IS NULL OR ${t.byteSize} BETWEEN 1 AND 10485760)`),
]);
