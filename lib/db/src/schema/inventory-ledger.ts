import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { platformUsers } from "./identity";
import { workflowRecords } from "./records";

export type InventoryUnit = "g" | "ml" | "item";
export type InventoryBatchState = "quarantined" | "available" | "recalled" | "depleted";
export type InventoryMovementType = "received" | "released" | "adjustment" | "application" | "recall";

export const inventoryBatches = pgTable("pat_inventory_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  farmId: uuid("farm_id").notNull().references(() => workflowRecords.id),
  productId: uuid("product_id").notNull().references(() => workflowRecords.id),
  batchNumber: text("batch_number").notNull(),
  supplier: text("supplier").notNull(),
  receivedDate: date("received_date", { mode: "string" }).notNull(),
  expiresDate: date("expires_date", { mode: "string" }).notNull(),
  unit: text("unit").notNull(),
  receivedUnits: integer("received_units").notNull(),
  remainingUnits: integer("remaining_units").notNull(),
  state: text("state").notNull().default("quarantined"),
  sourceReference: text("source_reference").notNull().default(""),
  receivedBy: uuid("received_by").notNull().references(() => platformUsers.id),
  releasedBy: uuid("released_by").references(() => platformUsers.id),
  movementSequence: integer("movement_sequence").notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_inventory_farm_batch_number").on(t.farmId, t.batchNumber),
  index("pat_inventory_farm_state_expiry").on(t.farmId, t.state, t.expiresDate),
  index("pat_inventory_product_batches").on(t.productId, t.state),
  check("pat_inventory_batch_unit", sql`${t.unit} IN ('g','ml','item')`),
  check("pat_inventory_batch_state", sql`${t.state} IN ('quarantined','available','recalled','depleted')`),
  check("pat_inventory_batch_quantities", sql`${t.receivedUnits} > 0 AND ${t.remainingUnits} >= 0 AND ${t.remainingUnits} <= ${t.receivedUnits}`),
  check("pat_inventory_batch_sequence", sql`${t.movementSequence} > 0`),
  check("pat_inventory_batch_date_order", sql`${t.expiresDate} >= ${t.receivedDate}`),
]);

export const inventoryMovements = pgTable("pat_inventory_movements", {
  id: uuid("id").defaultRandom().primaryKey(),
  batchId: uuid("batch_id").notNull().references(() => inventoryBatches.id),
  sequence: integer("sequence").notNull(),
  type: text("type").notNull(),
  deltaUnits: integer("delta_units").notNull(),
  taskId: uuid("task_id").references(() => workflowRecords.id),
  recommendationId: uuid("recommendation_id").references(() => workflowRecords.id),
  idempotencyKey: uuid("idempotency_key"),
  reason: text("reason").notNull(),
  evidenceReference: text("evidence_reference").notNull().default(""),
  actorId: uuid("actor_id").notNull().references(() => platformUsers.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [
  uniqueIndex("pat_inventory_batch_sequence").on(t.batchId, t.sequence),
  uniqueIndex("pat_inventory_movement_idempotency").on(t.idempotencyKey),
  index("pat_inventory_movement_task").on(t.taskId, t.createdAt),
  index("pat_inventory_movement_history").on(t.batchId, t.sequence),
  check("pat_inventory_movement_type", sql`${t.type} IN ('received','released','adjustment','application','recall')`),
  check("pat_inventory_movement_delta", sql`${t.type} IN ('released','recall') OR ${t.deltaUnits} <> 0`),
  check("pat_inventory_movement_application", sql`${t.type} <> 'application' OR (${t.deltaUnits} < 0 AND ${t.taskId} IS NOT NULL AND ${t.recommendationId} IS NOT NULL AND ${t.idempotencyKey} IS NOT NULL)`),
  check("pat_inventory_movement_received", sql`${t.type} <> 'received' OR ${t.deltaUnits} > 0`),
]);

export const insertInventoryBatchSchema = createInsertSchema(inventoryBatches).omit({ id: true, createdAt: true, updatedAt: true });
export const insertInventoryMovementSchema = createInsertSchema(inventoryMovements).omit({ id: true, createdAt: true });
export type InventoryBatch = typeof inventoryBatches.$inferSelect;
export type InventoryMovement = typeof inventoryMovements.$inferSelect;
