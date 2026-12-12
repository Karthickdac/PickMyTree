import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";

export const observationEvidence = pgTable("pat_observation_evidence", {
  id: uuid("id").defaultRandom().primaryKey(),
  observationId: uuid("observation_id").notNull().references(() => workflowRecords.id),
  sourceVersion: integer("source_version").notNull(),
  approvedVersion: integer("approved_version"),
  uploaderId: uuid("uploader_id").notNull().references(() => platformUsers.id),
  reviewerId: uuid("reviewer_id").references(() => platformUsers.id),
  name: text("name").notNull(),
  status: text("status").notNull().default("pending"),
  sourcePath: text("source_path").notNull(),
  objectPath: text("object_path"),
  originalContentType: text("original_content_type").notNull(),
  originalByteSize: integer("original_byte_size").notNull(),
  byteSize: integer("byte_size"),
  sha256: text("sha256"),
  reviewReason: text("review_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
}, t => [
  index("pat_observation_evidence_record_version_idx").on(t.observationId, t.sourceVersion, t.createdAt),
  index("pat_observation_evidence_status_idx").on(t.observationId, t.status),
  check("pat_observation_evidence_status", sql`${t.status} IN ('pending','ready','approved','rejected')`),
  check("pat_observation_evidence_version", sql`${t.sourceVersion} > 0 AND (${t.approvedVersion} IS NULL OR ${t.approvedVersion} > ${t.sourceVersion})`),
  check("pat_observation_evidence_size", sql`${t.originalByteSize} > 0 AND ${t.originalByteSize} <= 10485760`),
  check("pat_observation_evidence_hash", sql`${t.sha256} IS NULL OR ${t.sha256} ~ '^[a-f0-9]{64}$'`),
  check("pat_observation_evidence_ready_file", sql`${t.status} NOT IN ('ready','approved') OR (${t.objectPath} IS NOT NULL AND ${t.byteSize} IS NOT NULL AND ${t.sha256} IS NOT NULL)`),
  check("pat_observation_evidence_type", sql`${t.originalContentType} IN ('image/jpeg','image/png','image/webp')`),
]);
