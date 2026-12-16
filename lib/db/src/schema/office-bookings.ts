import { pgTable, uuid, text, timestamp, index, uniqueIndex, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";
import { adoptionApprovals, adoptionOrders } from "./adoption-commerce";

export const officeBookingIntents = pgTable("pat_office_bookings", {
  id: uuid("id").defaultRandom().primaryKey(),
  tokenHash: text("token_hash").notNull(),
  createdBy: uuid("created_by").notNull().references(() => platformUsers.id),
  claimedBy: uuid("claimed_by").references(() => platformUsers.id),
  orderId: uuid("order_id").references(() => adoptionOrders.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  approvalId: uuid("approval_id").notNull().references(() => adoptionApprovals.id),
  customerName: text("customer_name").notNull(),
  customerPhone: text("customer_phone"),
  fulfilment: text("fulfilment").notNull(),
  deliveryAddress: text("delivery_address").notNull().default(""),
  paymentMethod: text("payment_method").notNull(),
  consentMethod: text("consent_method").notNull(),
  consentReference: text("consent_reference"),
  cashReceiptReference: text("cash_receipt_reference"),
  status: text("status").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_office_booking_token_hash").on(t.tokenHash),
  uniqueIndex("pat_office_booking_order_id").on(t.orderId),
  index("pat_office_booking_creator_created").on(t.createdBy, t.createdAt),
  index("pat_office_booking_tree_status").on(t.treeId, t.status, t.expiresAt),
  check("pat_office_booking_payment_method", sql`${t.paymentMethod} IN ('cash','online')`),
  check("pat_office_booking_consent_method", sql`${t.consentMethod} IN ('signed-paper','customer-otp')`),
  check("pat_office_booking_status", sql`${t.status} IN ('open','claimed','cash-received','expired')`),
  check("pat_office_booking_phone", sql`${t.customerPhone} IS NULL OR ${t.customerPhone} ~ '^\\+[1-9][0-9]{7,14}$'`),
]);

export type OfficeBookingIntent = typeof officeBookingIntents.$inferSelect;
