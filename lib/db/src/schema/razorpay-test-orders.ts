import { pgTable, uuid, text, integer, jsonb, timestamp, uniqueIndex, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";

// No relationship to approvals, adoption capacity, entitlements or live receipts.
export const razorpayTestOrders = pgTable("pat_razorpay_test_orders", {
  id: uuid("id").defaultRandom().primaryKey(),
  customerId: uuid("customer_id").notNull().references(() => platformUsers.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  schemeId: uuid("scheme_id").notNull().references(() => workflowRecords.id),
  idempotencyKey: uuid("idempotency_key").notNull(),
  state: text("state").notNull().default("reserved"),
  feePaise: integer("fee_paise").notNull(),
  taxPaise: integer("tax_paise").notNull(),
  deliveryFeePaise: integer("delivery_fee_paise").notNull(),
  totalPaise: integer("total_paise").notNull(),
  fulfilment: text("fulfilment").notNull(),
  customerName: text("customer_name").notNull(),
  verifiedPhone: text("verified_phone").notNull(),
  deliveryAddress: text("delivery_address").notNull().default(""),
  treeSnapshot: jsonb("tree_snapshot").$type<Record<string, unknown>>().notNull(),
  agreement: jsonb("agreement").$type<Record<string, unknown>>().notNull(),
  providerOrderId: text("provider_order_id"),
  paymentId: text("payment_id"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_test_order_request").on(t.customerId, t.idempotencyKey),
  uniqueIndex("pat_test_order_provider").on(t.providerOrderId),
  uniqueIndex("pat_test_order_payment").on(t.paymentId),
  check("pat_test_order_state", sql`${t.state} IN ('reserved','creating-payment','payment-pending','active','expired','payment-review')`),
  check("pat_test_order_amount", sql`${t.totalPaise} > 0 AND ${t.totalPaise} = ${t.feePaise} + ${t.taxPaise} + ${t.deliveryFeePaise}`),
]);
export const insertRazorpayTestOrderSchema = createInsertSchema(razorpayTestOrders).omit({ id: true, createdAt: true, updatedAt: true });
export type RazorpayTestOrder = typeof razorpayTestOrders.$inferSelect;
