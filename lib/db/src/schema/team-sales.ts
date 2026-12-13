import { createInsertSchema } from "drizzle-zod";
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { platformUsers } from "./identity";
import { adoptionApprovals, adoptionOrders } from "./adoption-commerce";
import { workflowRecords } from "./records";

export const salesTeams = pgTable("pat_sales_teams", {
  id: uuid("id").defaultRandom().primaryKey(),
  teamHeadId: uuid("team_head_id").notNull().references(() => platformUsers.id),
  name: text("name").notNull(),
  commissionRateBps: integer("commission_rate_bps").notNull(),
  status: text("status").notNull().default("active"),
  createdBy: uuid("created_by").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_sales_team_head_unique").on(t.teamHeadId),
  check("pat_sales_team_rate_range", sql`${t.commissionRateBps} >= 0 AND ${t.commissionRateBps} <= 10000`),
  check("pat_sales_team_status", sql`${t.status} IN ('active','suspended')`),
]);

export const salesAgents = pgTable("pat_sales_agents", {
  id: uuid("id").defaultRandom().primaryKey(),
  teamId: uuid("team_id").notNull().references(() => salesTeams.id),
  userId: uuid("user_id").notNull().references(() => platformUsers.id),
  shareBps: integer("share_bps").notNull().default(0),
  status: text("status").notNull().default("active"),
  createdBy: uuid("created_by").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_sales_agent_user_unique").on(t.userId),
  index("pat_sales_agents_team_idx").on(t.teamId, t.status, t.createdAt),
  check("pat_sales_agent_share_range", sql`${t.shareBps} >= 0 AND ${t.shareBps} <= 10000`),
  check("pat_sales_agent_status", sql`${t.status} IN ('active','suspended')`),
]);

export const salesAgentInvites = pgTable("pat_sales_agent_invites", {
  id: uuid("id").defaultRandom().primaryKey(),
  tokenHash: text("token_hash").notNull(),
  teamId: uuid("team_id").notNull().references(() => salesTeams.id),
  inviterId: uuid("inviter_id").notNull().references(() => platformUsers.id),
  shareBps: integer("share_bps").notNull(),
  status: text("status").notNull().default("open"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  claimedBy: uuid("claimed_by").references(() => platformUsers.id),
  agentId: uuid("agent_id").references(() => salesAgents.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_sales_agent_invite_token_unique").on(t.tokenHash),
  index("pat_sales_agent_invite_team_idx").on(t.teamId, t.createdAt),
  check("pat_sales_agent_invite_share_range", sql`${t.shareBps} >= 0 AND ${t.shareBps} <= 10000`),
  check("pat_sales_agent_invite_status", sql`${t.status} IN ('open','claimed','expired','cancelled')`),
]);

export const salesCommissionSettings = pgTable("pat_sales_commission_settings", {
  id: text("id").primaryKey().default("default"),
  minimumWithdrawalPaise: integer("minimum_withdrawal_paise").notNull(),
  availabilityDays: integer("availability_days").notNull(),
  updatedBy: uuid("updated_by").notNull().references(() => platformUsers.id),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  check("pat_sales_withdrawal_minimum", sql`${t.minimumWithdrawalPaise} >= 1`),
  check("pat_sales_withdrawal_days", sql`${t.availabilityDays} >= 0 AND ${t.availabilityDays} <= 365`),
]);

export const salesBookingIntents = pgTable("pat_sales_booking_intents", {
  id: uuid("id").defaultRandom().primaryKey(),
  tokenHash: text("token_hash").notNull(),
  teamId: uuid("team_id").notNull().references(() => salesTeams.id),
  agentId: uuid("agent_id").notNull().references(() => salesAgents.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  approvalId: uuid("approval_id").notNull().references(() => adoptionApprovals.id),
  commissionRateBps: integer("commission_rate_bps").notNull(),
  agentShareBps: integer("agent_share_bps").notNull(),
  status: text("status").notNull().default("open"),
  customerId: uuid("customer_id").references(() => platformUsers.id),
  orderId: uuid("order_id").references(() => adoptionOrders.id),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdBy: uuid("created_by").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_sales_booking_token_unique").on(t.tokenHash),
  index("pat_sales_intent_agent_idx").on(t.agentId, t.createdAt),
  check("pat_sales_intent_rate_range", sql`${t.commissionRateBps} >= 0 AND ${t.commissionRateBps} <= 10000`),
  check("pat_sales_intent_share_range", sql`${t.agentShareBps} >= 0 AND ${t.agentShareBps} <= 10000`),
  check("pat_sales_intent_status", sql`${t.status} IN ('open','claimed','expired','cancelled')`),
]);

export const salesOrderAttributions = pgTable("pat_sales_order_attributions", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull().references(() => adoptionOrders.id),
  teamId: uuid("team_id").notNull().references(() => salesTeams.id),
  agentId: uuid("agent_id").notNull().references(() => salesAgents.id),
  commissionRateBps: integer("commission_rate_bps").notNull(),
  agentShareBps: integer("agent_share_bps").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_sales_order_attribution_order_unique").on(t.orderId),
  index("pat_sales_order_attribution_team_idx").on(t.teamId, t.createdAt),
  check("pat_sales_order_rate_range", sql`${t.commissionRateBps} >= 0 AND ${t.commissionRateBps} <= 10000`),
  check("pat_sales_order_share_range", sql`${t.agentShareBps} >= 0 AND ${t.agentShareBps} <= 10000`),
]);

export const salesCommissionLedger = pgTable("pat_sales_commission_ledger", {
  id: uuid("id").defaultRandom().primaryKey(),
  teamId: uuid("team_id").notNull().references(() => salesTeams.id),
  userId: uuid("user_id").notNull().references(() => platformUsers.id),
  orderId: uuid("order_id").references(() => adoptionOrders.id),
  kind: text("kind").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
  sourceKey: text("source_key").notNull(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_sales_commission_source_unique").on(t.sourceKey, t.userId),
  index("pat_sales_commission_user_idx").on(t.userId, t.availableAt, t.createdAt),
  index("pat_sales_commission_team_idx").on(t.teamId, t.createdAt),
  check("pat_sales_commission_kind", sql`${t.kind} IN ('earned','reversal','withdrawn')`),
  check("pat_sales_commission_amount_nonzero", sql`${t.amountPaise} <> 0`),
]);

export const salesCommissionRefunds = pgTable("pat_sales_commission_refunds", {
  id: uuid("id").defaultRandom().primaryKey(),
  orderId: uuid("order_id").notNull().references(() => adoptionOrders.id),
  providerRefundId: text("provider_refund_id").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex("pat_sales_refund_provider_unique").on(t.providerRefundId),
  index("pat_sales_refund_order_idx").on(t.orderId, t.createdAt),
  check("pat_sales_refund_amount_positive", sql`${t.amountPaise} > 0`),
]);

export const salesCommissionWithdrawals = pgTable("pat_sales_commission_withdrawals", {
  id: uuid("id").defaultRandom().primaryKey(),
  teamId: uuid("team_id").notNull().references(() => salesTeams.id),
  userId: uuid("user_id").notNull().references(() => platformUsers.id),
  amountPaise: integer("amount_paise").notNull(),
  status: text("status").notNull().default("requested"),
  idempotencyKey: uuid("idempotency_key").notNull(),
  requestReason: text("request_reason").notNull().default(""),
  decisionReason: text("decision_reason"),
  payoutReference: text("payout_reference"),
  reviewedBy: uuid("reviewed_by").references(() => platformUsers.id),
  requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  paidAt: timestamp("paid_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("pat_sales_withdrawal_idempotency").on(t.userId, t.idempotencyKey),
  uniqueIndex("pat_sales_payout_reference_unique").on(t.payoutReference),
  index("pat_sales_withdrawal_review_idx").on(t.status, t.requestedAt),
  index("pat_sales_withdrawal_owner_idx").on(t.userId, t.requestedAt),
  check("pat_sales_withdrawal_amount_positive", sql`${t.amountPaise} > 0`),
  check("pat_sales_withdrawal_status", sql`${t.status} IN ('requested','approved','rejected','paid')`),
]);

export const insertSalesTeamSchema = createInsertSchema(salesTeams).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSalesAgentSchema = createInsertSchema(salesAgents).omit({ id: true, createdAt: true, updatedAt: true });
export const insertSalesAgentInviteSchema = createInsertSchema(salesAgentInvites).omit({ id: true, createdAt: true });
export const insertSalesCommissionSettingsSchema = createInsertSchema(salesCommissionSettings).omit({ updatedAt: true });
export const insertSalesBookingIntentSchema = createInsertSchema(salesBookingIntents).omit({ id: true, createdAt: true });
export const insertSalesOrderAttributionSchema = createInsertSchema(salesOrderAttributions).omit({ id: true, createdAt: true });
export const insertSalesCommissionLedgerSchema = createInsertSchema(salesCommissionLedger).omit({ id: true, createdAt: true });
export const insertSalesCommissionWithdrawalSchema = createInsertSchema(salesCommissionWithdrawals).omit({ id: true, requestedAt: true, reviewedAt: true, paidAt: true });

export type SalesTeam = typeof salesTeams.$inferSelect;
export type SalesAgent = typeof salesAgents.$inferSelect;
export type SalesCommissionSetting = typeof salesCommissionSettings.$inferSelect;
export type SalesBookingIntent = typeof salesBookingIntents.$inferSelect;
export type SalesOrderAttribution = typeof salesOrderAttributions.$inferSelect;
export type SalesCommissionLedgerEntry = typeof salesCommissionLedger.$inferSelect;
export type SalesCommissionWithdrawal = typeof salesCommissionWithdrawals.$inferSelect;
