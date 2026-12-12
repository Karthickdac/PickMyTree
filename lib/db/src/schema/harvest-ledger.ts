import { sql } from "drizzle-orm";
import { check, date, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";

export type HarvestGrade = { grade: string; grams: number };
export type HarvestLoss = { category: string; grams: number; reason: string };
export type HarvestMeasurementData = {
  grossGrams: number;
  rejectedGrams: number;
  retainedGrams: number;
  measurementMethod: "calibrated-scale" | "standard-container";
  methodReference: string;
  calibrationReference: string | null;
  harvestTime?: string | null;
  evidenceReference: string;
  gradeBreakdown: HarvestGrade[];
  lossBreakdown: HarvestLoss[];
};

export const harvestLots = pgTable("pat_harvest_lots", {
  id: uuid("id").defaultRandom().primaryKey(),
  farmId: uuid("farm_id").notNull().references(() => workflowRecords.id),
  treeId: uuid("tree_id").notNull().references(() => workflowRecords.id),
  lotCode: text("lot_code").notNull(),
  season: text("season").notNull(),
  harvestDate: date("harvest_date", { mode: "string" }).notNull(),
  state: text("state").notNull().default("draft"),
  currentRevision: integer("current_revision").notNull().default(1),
  submittedRevision: integer("submitted_revision"),
  submittedBy: uuid("submitted_by").references(() => platformUsers.id),
  reviewSequence: integer("review_sequence").notNull().default(0),
  createdBy: uuid("created_by").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_harvest_lot_code").on(t.farmId, t.lotCode),
  index("pat_harvest_lot_tree_season").on(t.treeId, t.season, t.state),
  index("pat_harvest_lot_farm_date").on(t.farmId, t.harvestDate),
  check("pat_harvest_lot_state", sql`${t.state} IN ('draft','submitted','verified','rejected')`),
  check("pat_harvest_lot_revision_positive", sql`${t.currentRevision} > 0 AND ${t.reviewSequence} >= 0`),
  check("pat_harvest_lot_submitted_revision", sql`${t.submittedRevision} IS NULL OR ${t.submittedRevision} > 0`),
]);

export const harvestLotRevisions = pgTable("pat_harvest_lot_revisions", {
  id: uuid("id").defaultRandom().primaryKey(),
  lotId: uuid("lot_id").notNull().references(() => harvestLots.id),
  revision: integer("revision").notNull(),
  measurement: jsonb("measurement").$type<HarvestMeasurementData>().notNull(),
  reason: text("reason").notNull(),
  authorId: uuid("author_id").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_harvest_lot_revision").on(t.lotId, t.revision),
  index("pat_harvest_revision_history").on(t.lotId, t.createdAt),
  check("pat_harvest_revision_positive", sql`${t.revision} > 0`),
]);

export const harvestLotReviews = pgTable("pat_harvest_lot_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  lotId: uuid("lot_id").notNull().references(() => harvestLots.id),
  revision: integer("revision").notNull(),
  sequence: integer("sequence").notNull(),
  decision: text("decision").notNull(),
  reviewerId: uuid("reviewer_id").notNull().references(() => platformUsers.id),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_harvest_review_sequence").on(t.lotId, t.sequence),
  index("pat_harvest_review_history").on(t.lotId, t.sequence),
  check("pat_harvest_review_decision", sql`${t.decision} IN ('verified','rejected')`),
  check("pat_harvest_review_positive", sql`${t.revision} > 0 AND ${t.sequence} > 0`),
]);

export const insertHarvestLotSchema = createInsertSchema(harvestLots).omit({ id: true, createdAt: true, updatedAt: true });
export const insertHarvestLotRevisionSchema = createInsertSchema(harvestLotRevisions).omit({ id: true, createdAt: true });
export const insertHarvestLotReviewSchema = createInsertSchema(harvestLotReviews).omit({ id: true, createdAt: true });
export type HarvestLot = typeof harvestLots.$inferSelect;
export type HarvestLotRevision = typeof harvestLotRevisions.$inferSelect;
export type HarvestLotReview = typeof harvestLotReviews.$inferSelect;
