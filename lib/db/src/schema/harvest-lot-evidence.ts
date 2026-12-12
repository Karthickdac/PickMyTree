import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { platformUsers } from "./identity";
import { harvestLotRevisions, harvestLots } from "./harvest-ledger";

export const harvestLotEvidence = pgTable("pat_harvest_lot_evidence", {
  id: uuid("id").defaultRandom().primaryKey(),
  lotId: uuid("lot_id").notNull().references(() => harvestLots.id),
  revisionId: uuid("revision_id").notNull().references(() => harvestLotRevisions.id),
  uploaderId: uuid("uploader_id").notNull().references(() => platformUsers.id),
  reviewedBy: uuid("reviewed_by").references(() => platformUsers.id),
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
  submittedAt: timestamp("submitted_at", { withTimezone: true }),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
}, t => [
  index("pat_harvest_evidence_lot_revision_idx").on(t.lotId, t.revisionId, t.createdAt),
  index("pat_harvest_evidence_revision_status_idx").on(t.revisionId, t.status),
  check("pat_harvest_evidence_status", sql`${t.status} IN ('pending','ready','submitted','verified','rejected')`),
  check("pat_harvest_evidence_size", sql`${t.originalByteSize} > 0 AND ${t.originalByteSize} <= 10485760`),
  check("pat_harvest_evidence_hash", sql`${t.sha256} IS NULL OR ${t.sha256} ~ '^[a-f0-9]{64}$'`),
]);
