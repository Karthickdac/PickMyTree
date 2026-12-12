import { and, eq, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { auditEvents, db, productSafetyEvidence } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const CLEANUP_BATCH_SIZE = 100;
export const EXPIRED_PRODUCT_SAFETY_UPLOAD_REASON = "Upload expired before it could be checked. Choose the PDF again.";

async function deleteObject(path: string, evidenceId: string): Promise<boolean> {
  if (!path) return true;
  try {
    await (await storage.getObjectEntityFile(path)).delete({ ignoreNotFound: true });
    return true;
  } catch (error) {
    if (error instanceof ObjectNotFoundError) return true;
    logger.warn({ evidenceId }, "Temporary product-document cleanup failed; it will be retried.");
    return false;
  }
}

export async function clearTemporaryProductSafetySource(evidenceId: string, sourcePath: string): Promise<boolean> {
  if (!sourcePath) return true;
  if (!await deleteObject(sourcePath, evidenceId)) return false;
  await db.update(productSafetyEvidence).set({ sourcePath: "" })
    .where(and(eq(productSafetyEvidence.id, evidenceId), eq(productSafetyEvidence.sourcePath, sourcePath)));
  return true;
}

export async function expirePendingProductSafetyUpload(row: {
  id: string; productId: string; sourcePath: string; objectPath: string | null;
}): Promise<boolean> {
  const expired = await db.transaction(async tx => {
    const [updated] = await tx.update(productSafetyEvidence).set({
      status: "rejected", reviewReason: EXPIRED_PRODUCT_SAFETY_UPLOAD_REASON,
    }).where(and(eq(productSafetyEvidence.id, row.id), eq(productSafetyEvidence.status, "pending"))).returning();
    if (updated) await tx.insert(auditEvents).values({
      actorId: null, module: "products", recordId: row.productId,
      action: "product-safety-upload-expired", reason: EXPIRED_PRODUCT_SAFETY_UPLOAD_REASON,
      before: { status: "pending" }, after: { evidenceId: row.id, status: "rejected" },
    });
    return updated;
  });
  if (!expired) return false;
  const sourceDeleted = await clearTemporaryProductSafetySource(row.id, row.sourcePath);
  if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(productSafetyEvidence).set({ objectPath: null })
      .where(and(eq(productSafetyEvidence.id, row.id), eq(productSafetyEvidence.objectPath, row.objectPath)));
  }
  return sourceDeleted;
}

export async function cleanupExpiredProductSafetyUploads(): Promise<{ expired: number; cleaned: number }> {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const pending = await db.select({
    id: productSafetyEvidence.id, productId: productSafetyEvidence.productId,
    sourcePath: productSafetyEvidence.sourcePath, objectPath: productSafetyEvidence.objectPath,
  }).from(productSafetyEvidence).where(and(
    eq(productSafetyEvidence.status, "pending"), lt(productSafetyEvidence.createdAt, cutoff),
  )).orderBy(productSafetyEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let expired = 0;
  for (const row of pending) if (await expirePendingProductSafetyUpload(row)) expired += 1;

  const abandonedSources = await db.select({
    id: productSafetyEvidence.id, sourcePath: productSafetyEvidence.sourcePath,
  }).from(productSafetyEvidence).where(and(
    inArray(productSafetyEvidence.status, ["ready", "approved", "rejected"]),
    ne(productSafetyEvidence.sourcePath, ""),
    lt(productSafetyEvidence.createdAt, cutoff),
  )).orderBy(productSafetyEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  let cleaned = 0;
  for (const row of abandonedSources) if (await clearTemporaryProductSafetySource(row.id, row.sourcePath)) cleaned += 1;

  const abandonedDestinations = await db.select({
    id: productSafetyEvidence.id, objectPath: productSafetyEvidence.objectPath,
  }).from(productSafetyEvidence).where(and(
    eq(productSafetyEvidence.status, "rejected"),
    eq(productSafetyEvidence.reviewReason, EXPIRED_PRODUCT_SAFETY_UPLOAD_REASON),
    isNotNull(productSafetyEvidence.objectPath),
    lt(productSafetyEvidence.createdAt, cutoff),
  )).orderBy(productSafetyEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);
  for (const row of abandonedDestinations) if (row.objectPath && await deleteObject(row.objectPath, row.id)) {
    await db.update(productSafetyEvidence).set({ objectPath: null })
      .where(and(eq(productSafetyEvidence.id, row.id), eq(productSafetyEvidence.objectPath, row.objectPath)));
  }
  return { expired, cleaned };
}
