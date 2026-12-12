import { and, eq, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { auditEvents, db, observationEvidence } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const CLEANUP_BATCH_SIZE = 100;
export const EXPIRED_OBSERVATION_UPLOAD_REASON = "Upload expired before it could be checked. Choose the photo again.";

async function deleteObject(path: string, evidenceId: string): Promise<boolean> {
  if (!path) return true;
  try {
    await (await storage.getObjectEntityFile(path)).delete({ ignoreNotFound: true });
    return true;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return true;
    logger.warn({ evidenceId }, "Temporary field-photo cleanup failed; it will be retried.");
    return false;
  }
}

export async function clearTemporaryObservationEvidenceSource(evidenceId: string, sourcePath: string): Promise<boolean> {
  if (!sourcePath) return true;
  if (!await deleteObject(sourcePath, evidenceId)) return false;
  await db.update(observationEvidence).set({ sourcePath: "" })
    .where(and(eq(observationEvidence.id, evidenceId), eq(observationEvidence.sourcePath, sourcePath)));
  return true;
}

export async function expirePendingObservationEvidenceUpload(row: {
  id: string; observationId: string; sourcePath: string; objectPath: string | null;
}): Promise<boolean> {
  const expired = await db.transaction(async tx => {
    const [updated] = await tx.update(observationEvidence).set({
      status: "rejected", reviewReason: EXPIRED_OBSERVATION_UPLOAD_REASON,
    }).where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.status, "pending"))).returning();
    if (updated) await tx.insert(auditEvents).values({
      actorId: null, module: "updates", recordId: row.observationId,
      action: "observation-evidence-upload-expired", reason: EXPIRED_OBSERVATION_UPLOAD_REASON,
      before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
    });
    return updated;
  });
  if (!expired) return false;
  const sourceDeleted = await clearTemporaryObservationEvidenceSource(row.id, row.sourcePath);
  if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(observationEvidence).set({ objectPath: null })
      .where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.objectPath, row.objectPath)));
  }
  return sourceDeleted;
}

export async function cleanupExpiredObservationEvidenceUploads(): Promise<{ expired: number; cleaned: number }> {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const pending = await db.select({
    id: observationEvidence.id, observationId: observationEvidence.observationId,
    sourcePath: observationEvidence.sourcePath, objectPath: observationEvidence.objectPath,
  }).from(observationEvidence).where(and(
    eq(observationEvidence.status, "pending"), lt(observationEvidence.createdAt, cutoff),
  )).orderBy(observationEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let expired = 0;
  for (const row of pending) if (await expirePendingObservationEvidenceUpload(row)) expired += 1;

  const abandonedSources = await db.select({
    id: observationEvidence.id, sourcePath: observationEvidence.sourcePath,
  }).from(observationEvidence).where(and(
    inArray(observationEvidence.status, ["ready", "approved", "rejected"]),
    ne(observationEvidence.sourcePath, ""),
    lt(observationEvidence.createdAt, cutoff),
  )).orderBy(observationEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let cleaned = 0;
  for (const row of abandonedSources) if (await clearTemporaryObservationEvidenceSource(row.id, row.sourcePath)) cleaned += 1;

  const abandonedDestinations = await db.select({
    id: observationEvidence.id, objectPath: observationEvidence.objectPath,
  }).from(observationEvidence).where(and(
    eq(observationEvidence.status, "rejected"),
    eq(observationEvidence.reviewReason, EXPIRED_OBSERVATION_UPLOAD_REASON),
    isNotNull(observationEvidence.objectPath),
    lt(observationEvidence.createdAt, cutoff),
  )).orderBy(observationEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  for (const row of abandonedDestinations) if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(observationEvidence).set({ objectPath: null })
      .where(and(eq(observationEvidence.id, row.id), eq(observationEvidence.objectPath, row.objectPath)));
  }
  return { expired, cleaned };
}
