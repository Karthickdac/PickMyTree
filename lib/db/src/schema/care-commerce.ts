import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";
import { adoptionOrders } from "./adoption-commerce";

export const careOfferEvents = pgTable("pat_care_offer_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  customerId: uuid("customer_id").notNull().references(() => platformUsers.id),
  recommendationId: uuid("recommendation_id").notNull().references(() => workflowRecords.id),
  recommendationVersion: integer("recommendation_version").notNull(),
  event: text("event").notNull(),
  requestId: uuid("request_id").notNull(),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_care_event_idempotency").on(t.customerId, t.requestId),
  uniqueIndex("pat_care_event_per_version").on(t.customerId, t.recommendationId, t.recommendationVersion, t.event),
  index("pat_care_event_customer_idx").on(t.customerId, t.createdAt),
  check("pat_care_event_version", sql`${t.recommendationVersion} > 0`),
  check("pat_care_event_type", sql`${t.event} IN ('viewed','accepted','declined')`),
]);

export const careOrders = pgTable("pat_care_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  customerId: uuid("customer_id").notNull().references(() => platformUsers.id),
  adoptionOrderId: uuid("adoption_order_id").notNull().references(() => adoptionOrders.id),
  recommendationId: uuid("recommendation_id").notNull().references(() => workflowRecords.id),
  recommendationVersion: integer("recommendation_version").notNull(),
  consentEventId: uuid("consent_event_id").notNull().references(() => careOfferEvents.id),
  idempotencyKey: uuid("idempotency_key").notNull(),
  state: text("state").notNull().default("creating-payment"),
  mode: text("mode").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  providerOrderId: text("provider_order_id"),
  paymentId: text("payment_id"),
  applicationTaskId: uuid("application_task_id").references(() => workflowRecords.id),
  snapshot: jsonb("snapshot").$type<Record<string, unknown>>().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_care_order_idempotency").on(t.customerId, t.idempotencyKey),
  uniqueIndex("pat_care_provider_order").on(t.providerOrderId),
  uniqueIndex("pat_care_payment").on(t.paymentId),
  uniqueIndex("pat_care_once_per_offer").on(t.customerId, t.recommendationId, t.recommendationVersion),
  index("pat_care_customer_idx").on(t.customerId, t.createdAt),
  index("pat_care_payment_reconcile_idx").on(t.state, t.mode, t.createdAt),
  check("pat_care_order_version", sql`${t.recommendationVersion} > 0`),
  check("pat_care_order_amount", sql`${t.amountPaise} > 0`),
  check("pat_care_order_mode", sql`${t.mode} IN ('test','live')`),
  check("pat_care_order_state", sql`${t.state} IN ('creating-payment','payment-pending','payment-review','test-payment-verified','application-pending','in-progress','evidence-submitted','verified','paused')`),
]);
