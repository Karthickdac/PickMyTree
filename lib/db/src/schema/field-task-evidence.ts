import { pgTable, uuid, text, integer, timestamp, index, check } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";

// Private, sanitized field photos. The original presigned object is temporary;
// only the re-encoded objectPath is served after task/farm authorization.
export const fieldTaskEvidence = pgTable("pat_field_task_evidence", {
  id: uuid("id").defaultRandom().primaryKey(),
  taskId: uuid("task_id").references(() => workflowRecords.id).notNull(),
  farmId: uuid("farm_id").notNull(),
  uploaderId: uuid("uploader_id").references(() => platformUsers.id).notNull(),
  submissionId: uuid("submission_id"),
  name: text("name").notNull(),
  status: text("status").notNull().default("pending"),
  sourcePath: text("source_path").notNull(),
  objectPath: text("object_path"),
  originalContentType: text("original_content_type").notNull(),
  originalByteSize: integer("original_byte_size").notNull(),
  byteSize: integer("byte_size"),
  reviewedBy: uuid("reviewed_by").references(() => platformUsers.id),
  reviewReason: text("review_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
}, t => [
  index("pat_task_evidence_task_idx").on(t.taskId, t.createdAt),
  index("pat_task_evidence_submission_idx").on(t.submissionId, t.status),
  index("pat_task_evidence_uploader_idx").on(t.uploaderId, t.createdAt),
  check("pat_task_evidence_size", sql`${t.originalByteSize} > 0 AND ${t.originalByteSize} <= 10485760`),
  check("pat_task_evidence_status", sql`${t.status} IN ('pending', 'ready', 'submitted', 'approved', 'rejected')`),
]);
