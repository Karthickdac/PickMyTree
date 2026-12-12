import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { platformUsers } from "./identity";
import { inventoryBatches } from "./inventory-ledger";

export const inventoryBatchEvidence = pgTable("pat_inventory_batch_evidence", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id").notNull().references(() => inventoryBatches.id),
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
  index("pat_inventory_batch_evidence_batch_idx").on(t.batchId, t.createdAt),
  index("pat_inventory_batch_evidence_status_idx").on(t.batchId, t.status),
  check("pat_inventory_batch_evidence_status", sql`${t.status} IN ('pending','ready','released','rejected')`),
  check("pat_inventory_batch_evidence_size", sql`${t.originalByteSize} > 0 AND ${t.originalByteSize} <= 10485760`),
  check("pat_inventory_batch_evidence_hash", sql`${t.sha256} IS NULL OR ${t.sha256} ~ '^[a-f0-9]{64}$'`),
]);
