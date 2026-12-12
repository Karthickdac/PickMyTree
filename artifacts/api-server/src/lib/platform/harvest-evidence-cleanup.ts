import { and, eq, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { auditEvents, db, harvestLotEvidence } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const CLEANUP_BATCH_SIZE = 100;
export const EXPIRED_HARVEST_UPLOAD_REASON = "Upload expired before it could be checked. Choose the photo again.";

async function deleteObject(path: string, evidenceId: string): Promise<boolean> {
  if (!path) return true;
  try {
    const file = await storage.getObjectEntityFile(path);
    await file.delete({ ignoreNotFound: true });
    return true;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return true;
    logger.warn({ evidenceId }, "Temporary harvest-photo cleanup failed; it will be retried.");
    return false;
  }
}

export async function clearTemporaryHarvestEvidenceSource(evidenceId: string, sourcePath: string): Promise<boolean> {
  if (!sourcePath) return true;
  if (!await deleteObject(sourcePath, evidenceId)) return false;
  await db.update(harvestLotEvidence).set({ sourcePath: "" })
    .where(and(eq(harvestLotEvidence.id, evidenceId), eq(harvestLotEvidence.sourcePath, sourcePath)));
  return true;
}

export async function expirePendingHarvestEvidenceUpload(row: {
  id: string; lotId: string; sourcePath: string; objectPath: string | null;
}): Promise<boolean> {
  const expired = await db.transaction(async tx => {
    const [updated] = await tx.update(harvestLotEvidence).set({
      status: "rejected", reviewReason: EXPIRED_HARVEST_UPLOAD_REASON,
    }).where(and(eq(harvestLotEvidence.id, row.id), eq(harvestLotEvidence.status, "pending"))).returning();
    if (updated) {
      await tx.insert(auditEvents).values({
        actorId: null, module: "harvest-lots", recordId: row.lotId,
        action: "harvest-evidence-upload-expired", reason: EXPIRED_HARVEST_UPLOAD_REASON,
        before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
      });
    }
    return updated;
  });
  if (!expired) return false;
  const sourceDeleted = await clearTemporaryHarvestEvidenceSource(row.id, row.sourcePath);
  if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(harvestLotEvidence).set({ objectPath: null })
      .where(and(eq(harvestLotEvidence.id, row.id), eq(harvestLotEvidence.objectPath, row.objectPath)));
  }
  return sourceDeleted;
}

export async function cleanupExpiredHarvestEvidenceUploads(): Promise<{ expired: number; cleaned: number }> {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const pending = await db.select({
    id: harvestLotEvidence.id,
    lotId: harvestLotEvidence.lotId,
    sourcePath: harvestLotEvidence.sourcePath,
    objectPath: harvestLotEvidence.objectPath,
  }).from(harvestLotEvidence).where(and(
    eq(harvestLotEvidence.status, "pending"),
    lt(harvestLotEvidence.createdAt, cutoff),
  )).orderBy(harvestLotEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let expired = 0;
  for (const row of pending) {
    if (await expirePendingHarvestEvidenceUpload(row)) expired += 1;
  }

  const abandonedSources = await db.select({
    id: harvestLotEvidence.id,
    sourcePath: harvestLotEvidence.sourcePath,
  }).from(harvestLotEvidence).where(and(
    inArray(harvestLotEvidence.status, ["ready", "submitted", "verified", "rejected"]),
    ne(harvestLotEvidence.sourcePath, ""),
    lt(harvestLotEvidence.createdAt, cutoff),
  )).orderBy(harvestLotEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let cleaned = 0;
  for (const row of abandonedSources) {
    if (await clearTemporaryHarvestEvidenceSource(row.id, row.sourcePath)) cleaned += 1;
  }
  const abandonedDestinations = await db.select({
    id: harvestLotEvidence.id,
    objectPath: harvestLotEvidence.objectPath,
  }).from(harvestLotEvidence).where(and(
    eq(harvestLotEvidence.status, "rejected"),
    eq(harvestLotEvidence.reviewReason, EXPIRED_HARVEST_UPLOAD_REASON),
    isNotNull(harvestLotEvidence.objectPath),
    lt(harvestLotEvidence.createdAt, cutoff),
  )).orderBy(harvestLotEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  for (const row of abandonedDestinations) {
    if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
      await db.update(harvestLotEvidence).set({ objectPath: null })
        .where(and(eq(harvestLotEvidence.id, row.id), eq(harvestLotEvidence.objectPath, row.objectPath)));
      cleaned += 1;
    }
  }
  return { expired, cleaned };
}
