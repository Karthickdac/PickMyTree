import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";

export const farmAuthorityEvidence = pgTable("pat_farm_authority_evidence", {
  id: uuid("id").defaultRandom().primaryKey(),
  farmId: uuid("farm_id").notNull().references(() => workflowRecords.id),
  sourceVersion: integer("source_version").notNull(),
  approvedVersion: integer("approved_version"),
  uploaderId: uuid("uploader_id").notNull().references(() => platformUsers.id),
  reviewerId: uuid("reviewer_id").references(() => platformUsers.id),
  name: text("name").notNull(),
  status: text("status").notNull().default("pending"),
  sourcePath: text("source_path").notNull(),
  objectPath: text("object_path"),
  originalByteSize: integer("original_byte_size").notNull(),
  byteSize: integer("byte_size"),
  sha256: text("sha256"),
  reviewReason: text("review_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
}, t => [
  index("pat_farm_authority_evidence_version_idx").on(t.farmId, t.sourceVersion, t.createdAt),
  index("pat_farm_authority_evidence_status_idx").on(t.farmId, t.status),
  check("pat_farm_authority_evidence_status", sql`${t.status} IN ('pending','ready','approved','rejected','expired')`),
  check("pat_farm_authority_evidence_version", sql`${t.sourceVersion} > 0 AND (${t.approvedVersion} IS NULL OR ${t.approvedVersion} >= ${t.sourceVersion})`),
  check("pat_farm_authority_evidence_size", sql`${t.originalByteSize} > 0 AND ${t.originalByteSize} <= 20971520 AND (${t.byteSize} IS NULL OR ${t.byteSize} <= 20971520)`),
  check("pat_farm_authority_evidence_hash", sql`${t.sha256} IS NULL OR ${t.sha256} ~ '^[a-f0-9]{64}$'`),
  check("pat_farm_authority_evidence_ready_file", sql`${t.status} NOT IN ('ready','approved') OR (${t.objectPath} IS NOT NULL AND ${t.byteSize} IS NOT NULL AND ${t.sha256} IS NOT NULL)`),
  check("pat_farm_authority_evidence_independent_review", sql`${t.status} NOT IN ('approved','rejected') OR (${t.reviewerId} IS NOT NULL AND ${t.reviewerId} <> ${t.uploaderId} AND ${t.reviewedAt} IS NOT NULL AND ${t.reviewReason} IS NOT NULL)`),
  check("pat_farm_authority_evidence_approval_version", sql`(${t.status} = 'approved' AND ${t.approvedVersion} = ${t.sourceVersion}) OR (${t.status} <> 'approved' AND ${t.approvedVersion} IS NULL)`),
]);

export const insertFarmAuthorityEvidenceSchema = createInsertSchema(farmAuthorityEvidence).omit({ id: true, createdAt: true });
export type InsertFarmAuthorityEvidence = z.infer<typeof insertFarmAuthorityEvidenceSchema>;
export type FarmAuthorityEvidence = typeof farmAuthorityEvidence.$inferSelect;
