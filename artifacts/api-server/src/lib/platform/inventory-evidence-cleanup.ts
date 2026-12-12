import { and, eq, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { auditEvents, db, inventoryBatchEvidence } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const CLEANUP_BATCH_SIZE = 100;
export const EXPIRED_INVENTORY_UPLOAD_REASON = "Upload expired before it could be checked. Choose the photo again.";

async function deleteObject(path: string, evidenceId: string): Promise<boolean> {
  if (!path) return true;
  try {
    const file = await storage.getObjectEntityFile(path);
    await file.delete({ ignoreNotFound: true });
    return true;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return true;
    logger.warn({ evidenceId }, "Temporary inventory-photo cleanup failed; it will be retried.");
    return false;
  }
}

export async function clearTemporaryInventoryEvidenceSource(evidenceId: string, sourcePath: string): Promise<boolean> {
  if (!sourcePath) return true;
  if (!await deleteObject(sourcePath, evidenceId)) return false;
  await db.update(inventoryBatchEvidence).set({ sourcePath: "" })
    .where(and(eq(inventoryBatchEvidence.id, evidenceId), eq(inventoryBatchEvidence.sourcePath, sourcePath)));
  return true;
}

export async function expirePendingInventoryEvidenceUpload(row: {
  id: string; batchId: string; sourcePath: string; objectPath: string | null;
}): Promise<boolean> {
  const expired = await db.transaction(async tx => {
    const [updated] = await tx.update(inventoryBatchEvidence).set({
      status: "rejected", reviewReason: EXPIRED_INVENTORY_UPLOAD_REASON,
    }).where(and(eq(inventoryBatchEvidence.id, row.id), eq(inventoryBatchEvidence.status, "pending"))).returning();
    if (updated) await tx.insert(auditEvents).values({
      actorId: null, module: "inventory-batches", recordId: row.batchId,
      action: "inventory-evidence-upload-expired", reason: EXPIRED_INVENTORY_UPLOAD_REASON,
      before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
    });
    return updated;
  });
  if (!expired) return false;
  const sourceDeleted = await clearTemporaryInventoryEvidenceSource(row.id, row.sourcePath);
  if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(inventoryBatchEvidence).set({ objectPath: null })
      .where(and(eq(inventoryBatchEvidence.id, row.id), eq(inventoryBatchEvidence.objectPath, row.objectPath)));
  }
  return sourceDeleted;
}

export async function cleanupExpiredInventoryEvidenceUploads(): Promise<{ expired: number; cleaned: number }> {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const pending = await db.select({
    id: inventoryBatchEvidence.id, batchId: inventoryBatchEvidence.batchId,
    sourcePath: inventoryBatchEvidence.sourcePath, objectPath: inventoryBatchEvidence.objectPath,
  }).from(inventoryBatchEvidence).where(and(
    eq(inventoryBatchEvidence.status, "pending"), lt(inventoryBatchEvidence.createdAt, cutoff),
  )).orderBy(inventoryBatchEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let expired = 0;
  for (const row of pending) if (await expirePendingInventoryEvidenceUpload(row)) expired += 1;

  const abandonedSources = await db.select({
    id: inventoryBatchEvidence.id, sourcePath: inventoryBatchEvidence.sourcePath,
  }).from(inventoryBatchEvidence).where(and(
    inArray(inventoryBatchEvidence.status, ["ready", "released", "rejected"]),
    ne(inventoryBatchEvidence.sourcePath, ""),
    lt(inventoryBatchEvidence.createdAt, cutoff),
  )).orderBy(inventoryBatchEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let cleaned = 0;
  for (const row of abandonedSources) if (await clearTemporaryInventoryEvidenceSource(row.id, row.sourcePath)) cleaned += 1;

  const abandonedDestinations = await db.select({
    id: inventoryBatchEvidence.id, objectPath: inventoryBatchEvidence.objectPath,
  }).from(inventoryBatchEvidence).where(and(
    eq(inventoryBatchEvidence.status, "rejected"),
    eq(inventoryBatchEvidence.reviewReason, EXPIRED_INVENTORY_UPLOAD_REASON),
    isNotNull(inventoryBatchEvidence.objectPath),
    lt(inventoryBatchEvidence.createdAt, cutoff),
  )).orderBy(inventoryBatchEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  for (const row of abandonedDestinations) if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(inventoryBatchEvidence).set({ objectPath: null })
      .where(and(eq(inventoryBatchEvidence.id, row.id), eq(inventoryBatchEvidence.objectPath, row.objectPath)));
    cleaned += 1;
  }
  return { expired, cleaned };
}
