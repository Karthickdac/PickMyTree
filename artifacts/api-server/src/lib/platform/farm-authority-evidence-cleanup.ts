import { and, eq, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { auditEvents, db, farmAuthorityEvidence } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const CLEANUP_BATCH_SIZE = 100;
export const EXPIRED_FARM_AUTHORITY_UPLOAD_REASON = "Upload expired before it could be checked. Choose the PDF again.";

async function deleteObject(path: string, evidenceId: string) {
  if (!path) return true;
  try { await (await storage.getObjectEntityFile(path)).delete({ ignoreNotFound: true }); return true; }
  catch (error) {
    if (error instanceof ObjectNotFoundError) return true;
    logger.warn({ evidenceId }, "Temporary farm-document cleanup failed; it will be retried.");
    return false;
  }
}

export async function clearTemporaryFarmAuthoritySource(evidenceId: string, sourcePath: string) {
  if (!sourcePath) return true;
  if (!await deleteObject(sourcePath, evidenceId)) return false;
  await db.update(farmAuthorityEvidence).set({ sourcePath: "" })
    .where(and(eq(farmAuthorityEvidence.id, evidenceId), eq(farmAuthorityEvidence.sourcePath, sourcePath)));
  return true;
}

export async function expirePendingFarmAuthorityUpload(row: {
  id: string; farmId: string; sourcePath: string; objectPath: string | null;
}) {
  const [expired] = await db.transaction(async tx => {
    const updated = await tx.update(farmAuthorityEvidence).set({
      status: "expired", reviewReason: EXPIRED_FARM_AUTHORITY_UPLOAD_REASON,
    }).where(and(eq(farmAuthorityEvidence.id, row.id), eq(farmAuthorityEvidence.status, "pending"))).returning();
    if (updated.length) await tx.insert(auditEvents).values({
      actorId: null, module: "farms", recordId: row.farmId, action: "farm-authority-upload-expired",
      reason: EXPIRED_FARM_AUTHORITY_UPLOAD_REASON, before: { status: "pending" }, after: { evidenceId: row.id, status: "expired" },
    });
    return updated;
  });
  if (!expired) return false;
  const sourceDeleted = await clearTemporaryFarmAuthoritySource(row.id, row.sourcePath);
  if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(farmAuthorityEvidence).set({ objectPath: null })
      .where(and(eq(farmAuthorityEvidence.id, row.id), eq(farmAuthorityEvidence.objectPath, row.objectPath)));
  }
  return sourceDeleted;
}

export async function cleanupExpiredFarmAuthorityUploads() {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const pending = await db.select({
    id: farmAuthorityEvidence.id, farmId: farmAuthorityEvidence.farmId,
    sourcePath: farmAuthorityEvidence.sourcePath, objectPath: farmAuthorityEvidence.objectPath,
  }).from(farmAuthorityEvidence).where(and(eq(farmAuthorityEvidence.status, "pending"), lt(farmAuthorityEvidence.createdAt, cutoff)))
    .orderBy(farmAuthorityEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let expired = 0;
  for (const row of pending) if (await expirePendingFarmAuthorityUpload(row)) expired += 1;
  const abandonedSources = await db.select({ id: farmAuthorityEvidence.id, sourcePath: farmAuthorityEvidence.sourcePath })
    .from(farmAuthorityEvidence).where(and(inArray(farmAuthorityEvidence.status, ["ready", "approved", "rejected", "expired"]),
      ne(farmAuthorityEvidence.sourcePath, ""), lt(farmAuthorityEvidence.createdAt, cutoff)))
    .orderBy(farmAuthorityEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let cleaned = 0;
  for (const row of abandonedSources) if (await clearTemporaryFarmAuthoritySource(row.id, row.sourcePath)) cleaned += 1;
  const abandoned = await db.select({ id: farmAuthorityEvidence.id, objectPath: farmAuthorityEvidence.objectPath })
    .from(farmAuthorityEvidence).where(and(eq(farmAuthorityEvidence.status, "expired"),
      eq(farmAuthorityEvidence.reviewReason, EXPIRED_FARM_AUTHORITY_UPLOAD_REASON),
      isNotNull(farmAuthorityEvidence.objectPath), lt(farmAuthorityEvidence.createdAt, cutoff)))
    .orderBy(farmAuthorityEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  for (const row of abandoned) if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(farmAuthorityEvidence).set({ objectPath: null })
      .where(and(eq(farmAuthorityEvidence.id, row.id), eq(farmAuthorityEvidence.objectPath, row.objectPath)));
  }
  return { expired, cleaned: cleaned + abandoned.length };
}
