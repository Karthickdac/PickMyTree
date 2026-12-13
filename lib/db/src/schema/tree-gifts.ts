import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";
import { adoptionApprovals } from "./adoption-commerce";

export const giftCampaigns = pgTable("pat_gift_campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  schemeId: uuid("scheme_id").notNull().references(() => workflowRecords.id),
  allocationMode: text("allocation_mode").notNull().default("yield-pool"),
  groupTreeId: uuid("group_tree_id").references(() => workflowRecords.id),
  title: text("title").notNull(),
  occasion: text("occasion").notNull(),
  message: text("message").notNull(),
  minQuantity: integer("min_quantity").notNull().default(1),
  maxQuantity: integer("max_quantity").notNull().default(500),
  priceTiers: jsonb("price_tiers").$type<{ minimumQuantity: number; discountBps: number }[]>().notNull().default([]),
  redemptionDays: integer("redemption_days").notNull().default(90),
  published: integer("published").notNull().default(0),
  version: integer("version").notNull().default(1),
  createdBy: uuid("created_by").notNull().references(() => platformUsers.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  check("pat_gift_campaign_quantity", sql`${t.minQuantity} >= 1 AND ${t.maxQuantity} >= ${t.minQuantity} AND ${t.maxQuantity} <= 500`),
  check("pat_gift_campaign_allocation", sql`(${t.allocationMode} = 'yield-pool' AND ${t.groupTreeId} IS NULL) OR (${t.allocationMode} = 'shared-tree' AND ${t.groupTreeId} IS NOT NULL)`),
]);

export const giftOrders = pgTable("pat_gift_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => giftCampaigns.id),
  customerId: uuid("customer_id").notNull().references(() => platformUsers.id),
  idempotencyKey: uuid("idempotency_key").notNull(),
  customerName: text("customer_name").notNull(),
  verifiedPhone: text("verified_phone").notNull(),
  quantity: integer("quantity").notNull(),
  mode: text("mode").notNull(),
  state: text("state").notNull().default("reserved"),
  totalPaise: integer("total_paise").notNull(),
  unitFeePaise: integer("unit_fee_paise").notNull(),
  unitTaxPaise: integer("unit_tax_paise").notNull(),
  campaignSnapshot: jsonb("campaign_snapshot").$type<Record<string, unknown>>().notNull(),
  agreement: jsonb("agreement").$type<Record<string, unknown>>().notNull(),
  providerOrderId: text("provider_order_id"),
  paymentId: text("payment_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  redeemUntil: timestamp("redeem_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_gift_order_retry").on(t.customerId, t.idempotencyKey),
  uniqueIndex("pat_gift_order_provider").on(t.providerOrderId),
  uniqueIndex("pat_gift_order_payment").on(t.paymentId),
  check("pat_gift_order_quantity", sql`${t.quantity} BETWEEN 1 AND 500`),
  check("pat_gift_order_total", sql`${t.totalPaise} > 0 AND ${t.totalPaise} = (${t.unitFeePaise} + ${t.unitTaxPaise}) * ${t.quantity}`),
  check("pat_gift_order_mode", sql`${t.mode} IN ('test','live')`),
  check("pat_gift_order_state", sql`${t.state} IN ('reserved','creating-payment','payment-pending','active','payment-review','revoked')`),
]);

export const giftCertificates = pgTable("pat_gift_certificates", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull().references(() => giftOrders.id),
  sequence: integer("sequence").notNull(),
  entitlementSnapshot: jsonb("entitlement_snapshot").$type<Record<string, unknown>>().notNull(),
  tokenHash: text("token_hash").notNull(),
  encryptedToken: text("encrypted_token").notNull(),
  claimedBy: uuid("claimed_by").references(() => platformUsers.id),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  recipientName: text("recipient_name").notNull().default(""),
  fulfilment: text("fulfilment").notNull().default(""),
  deliveryAddress: text("delivery_address").notNull().default(""),
}, t => [
  uniqueIndex("pat_gift_certificate_sequence").on(t.orderId, t.sequence),
  uniqueIndex("pat_gift_certificate_token").on(t.tokenHash),
]);
// Reserve backing inventory for a whole paid batch, not an exclusive tree for
// each guest. Recipients own only the scheme's yield entitlement/group share.
export const giftAllocations = pgTable("pat_gift_allocations", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull().references(() => giftOrders.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  approvalId: uuid("approval_id").references(() => adoptionApprovals.id),
  slots: integer("slots").notNull(),
  capacityBps: integer("capacity_bps").notNull(),
  certificateSequenceStart: integer("certificate_sequence_start"),
}, t => [
  uniqueIndex("pat_gift_allocation_tree").on(t.orderId, t.treeId),
  index("pat_gift_allocation_tree_lookup").on(t.treeId),
  check("pat_gift_allocation_capacity", sql`${t.capacityBps} BETWEEN 1 AND 10000 AND ${t.slots} > 0`),
  check("pat_gift_allocation_sequence", sql`${t.certificateSequenceStart} IS NULL OR ${t.certificateSequenceStart} >= 1`),
]);
export const insertGiftCampaignSchema = createInsertSchema(giftCampaigns).omit({ id: true });
export const insertGiftOrderSchema = createInsertSchema(giftOrders).omit({ id: true, createdAt: true });
export const insertGiftCertificateSchema = createInsertSchema(giftCertificates).omit({ id: true });
export const insertGiftAllocationSchema = createInsertSchema(giftAllocations).omit({ id: true });
export const certificateChecks = pgTable("pat_certificate_checks", {
  id: uuid("id").defaultRandom().primaryKey(),
  sourceId: uuid("source_id").notNull(),
  sourceType: text("source_type").notNull(),
  tokenHash: text("token_hash").notNull(),
  encryptedToken: text("encrypted_token").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_certificate_check_source").on(t.sourceType, t.sourceId),
  uniqueIndex("pat_certificate_check_token").on(t.tokenHash),
  check("pat_certificate_check_type", sql`${t.sourceType} IN ('a','t','g')`),
]);
export const insertCertificateCheckSchema = createInsertSchema(certificateChecks).omit({ id: true });
export type GiftCampaignRecord = typeof giftCampaigns.$inferSelect;
export type GiftOrderRecord = typeof giftOrders.$inferSelect;
export type GiftCertificateRecord = typeof giftCertificates.$inferSelect;
