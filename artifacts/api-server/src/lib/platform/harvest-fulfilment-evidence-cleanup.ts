import { and, eq, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { auditEvents, db, harvestFulfilmentEvidence } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const CLEANUP_BATCH_SIZE = 100;
const EXPIRED_REASON = "Upload expired before it could be checked. Choose the photo again.";

async function deleteObject(path: string, evidenceId: string): Promise<boolean> {
  if (!path) return true;
  try {
    const file = await storage.getObjectEntityFile(path);
    await file.delete({ ignoreNotFound: true });
    return true;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return true;
    logger.warn({ evidenceId }, "Temporary fulfilment-photo cleanup failed; it will be retried.");
    return false;
  }
}

export async function clearTemporaryFulfilmentEvidenceSource(evidenceId: string, sourcePath: string): Promise<boolean> {
  if (!sourcePath) return true;
  if (!await deleteObject(sourcePath, evidenceId)) return false;
  await db.update(harvestFulfilmentEvidence).set({ sourcePath: "" })
    .where(and(eq(harvestFulfilmentEvidence.id, evidenceId), eq(harvestFulfilmentEvidence.sourcePath, sourcePath)));
  return true;
}

export async function expirePendingFulfilmentEvidenceUpload(row: {
  id: string; fulfilmentId: string; sourcePath: string; objectPath: string | null;
}): Promise<boolean> {
  const [expired] = await db.transaction(async tx => {
    const [updated] = await tx.update(harvestFulfilmentEvidence).set({
      status: "rejected", reviewReason: EXPIRED_REASON,
    }).where(and(eq(harvestFulfilmentEvidence.id, row.id), eq(harvestFulfilmentEvidence.status, "pending"))).returning();
    if (updated) await tx.insert(auditEvents).values({
      actorId: updated.uploaderId, action: "harvest-fulfilment-evidence-upload-expired",
      module: "harvest-fulfilments", recordId: row.fulfilmentId, reason: EXPIRED_REASON,
      after: { evidenceId: row.id, status: "rejected" },
    });
    return [updated];
  });
  if (!expired) return false;
  const sourceDeleted = await clearTemporaryFulfilmentEvidenceSource(row.id, row.sourcePath);
  if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(harvestFulfilmentEvidence).set({ objectPath: null })
      .where(and(eq(harvestFulfilmentEvidence.id, row.id), eq(harvestFulfilmentEvidence.objectPath, row.objectPath)));
  }
  return sourceDeleted;
}

export async function cleanupExpiredFulfilmentEvidenceUploads(): Promise<{ expired: number; cleaned: number }> {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const pending = await db.select({
    id: harvestFulfilmentEvidence.id,
    fulfilmentId: harvestFulfilmentEvidence.fulfilmentId,
    sourcePath: harvestFulfilmentEvidence.sourcePath,
    objectPath: harvestFulfilmentEvidence.objectPath,
  }).from(harvestFulfilmentEvidence).where(and(
    eq(harvestFulfilmentEvidence.status, "pending"),
    lt(harvestFulfilmentEvidence.createdAt, cutoff),
  )).orderBy(harvestFulfilmentEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let expired = 0;
  for (const row of pending) if (await expirePendingFulfilmentEvidenceUpload(row)) expired += 1;

  const abandonedSources = await db.select({
    id: harvestFulfilmentEvidence.id,
    sourcePath: harvestFulfilmentEvidence.sourcePath,
  }).from(harvestFulfilmentEvidence).where(and(
    inArray(harvestFulfilmentEvidence.status, ["ready", "rejected"]),
    ne(harvestFulfilmentEvidence.sourcePath, ""),
    lt(harvestFulfilmentEvidence.createdAt, cutoff),
  )).orderBy(harvestFulfilmentEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let cleaned = 0;
  for (const row of abandonedSources) {
    if (await clearTemporaryFulfilmentEvidenceSource(row.id, row.sourcePath)) cleaned += 1;
  }

  const expiredDestinations = await db.select({
    id: harvestFulfilmentEvidence.id,
    objectPath: harvestFulfilmentEvidence.objectPath,
  }).from(harvestFulfilmentEvidence).where(and(
    eq(harvestFulfilmentEvidence.status, "rejected"),
    eq(harvestFulfilmentEvidence.reviewReason, EXPIRED_REASON),
    isNotNull(harvestFulfilmentEvidence.objectPath),
    lt(harvestFulfilmentEvidence.createdAt, cutoff),
  )).orderBy(harvestFulfilmentEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  for (const row of expiredDestinations) {
    if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
      await db.update(harvestFulfilmentEvidence).set({ objectPath: null })
        .where(and(eq(harvestFulfilmentEvidence.id, row.id), eq(harvestFulfilmentEvidence.objectPath, row.objectPath)));
      cleaned += 1;
    }
  }
  return { expired, cleaned };
}
