import { sql } from "drizzle-orm";
import { pgTable, uuid, text, timestamp, integer, uniqueIndex, index, check } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";

export const supportCases = pgTable("pat_support_cases", {
  ticketId: uuid("ticket_id").primaryKey().references(() => workflowRecords.id),
  responseDueAt: timestamp("response_due_at", { withTimezone: true }).notNull(),
  resolutionDueAt: timestamp("resolution_due_at", { withTimezone: true }).notNull(),
  firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  rating: integer("rating"),
  feedback: text("feedback"),
}, t => [check("pat_support_rating", sql`${t.rating} BETWEEN 1 AND 5`)]);

export const supportMessages = pgTable("pat_support_messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  ticketId: uuid("ticket_id").notNull().references(() => workflowRecords.id),
  authorId: uuid("author_id").notNull().references(() => platformUsers.id),
  authorName: text("author_name").notNull(),
  audience: text("audience").notNull(),
  body: text("body").notNull(),
  requestId: uuid("request_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_support_message_idempotency").on(t.ticketId, t.authorId, t.requestId),
  index("pat_support_thread").on(t.ticketId, t.createdAt),
  check("pat_support_message_audience", sql`${t.audience} IN ('customer', 'internal')`),
]);

export const supportAttachments = pgTable("pat_support_attachments", {
  id: uuid("id").defaultRandom().primaryKey(),
  ticketId: uuid("ticket_id").notNull().references(() => workflowRecords.id),
  messageId: uuid("message_id").references(() => supportMessages.id),
  authorId: uuid("author_id").notNull().references(() => platformUsers.id),
  audience: text("audience").notNull(),
  name: text("name").notNull(),
  status: text("status").notNull().default("pending"),
  sourcePath: text("source_path").notNull(),
  objectPath: text("object_path"),
  originalContentType: text("original_content_type").notNull(),
  originalByteSize: integer("original_byte_size").notNull(),
  byteSize: integer("byte_size"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  attachedAt: timestamp("attached_at", { withTimezone: true }),
}, t => [
  index("pat_support_attachment_case_idx").on(t.ticketId, t.messageId, t.createdAt),
  index("pat_support_attachment_author_idx").on(t.authorId, t.status, t.createdAt),
  check("pat_support_attachment_audience", sql`${t.audience} IN ('customer', 'internal')`),
  check("pat_support_attachment_status", sql`${t.status} IN ('pending', 'ready', 'attached', 'expired', 'rejected')`),
  check("pat_support_attachment_size", sql`${t.originalByteSize} > 0 AND ${t.originalByteSize} <= 8388608`),
]);

export const customerNotifications = pgTable("pat_customer_notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: uuid("user_id").notNull().references(() => platformUsers.id),
  eventKey: text("event_key").notNull(),
  templateVersion: text("template_version").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  titleTa: text("title_ta").notNull(),
  bodyTa: text("body_ta").notNull(),
  href: text("href").notNull(),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_notification_event").on(t.userId, t.eventKey),
  index("pat_notification_inbox").on(t.userId, t.createdAt),
]);
export const insertSupportCaseSchema = createInsertSchema(supportCases);
export const insertSupportMessageSchema = createInsertSchema(supportMessages).omit({ id: true, createdAt: true });
export const insertCustomerNotificationSchema = createInsertSchema(customerNotifications).omit({ id: true, createdAt: true });
export type SupportCase = typeof supportCases.$inferSelect;
export type SupportMessage = typeof supportMessages.$inferSelect;
export type CustomerNotification = typeof customerNotifications.$inferSelect;
