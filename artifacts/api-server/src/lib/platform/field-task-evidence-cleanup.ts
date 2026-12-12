import { and, eq, inArray, lt, ne } from "drizzle-orm";
import { auditEvents, db, fieldTaskEvidence } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const CLEANUP_BATCH_SIZE = 100;
export const EXPIRED_TASK_UPLOAD_REASON = "Upload expired before it could be checked. Choose the photo again.";

type PendingUpload = { id: string; taskId: string; sourcePath: string };

export async function clearTemporaryTaskEvidenceSource(evidenceId: string, sourcePath: string): Promise<boolean> {
  if (!sourcePath) return true;
  try {
    const file = await storage.getObjectEntityFile(sourcePath);
    await file.delete({ ignoreNotFound: true });
  } catch (error) {
    if (!(error instanceof ObjectNotFoundError)) {
      logger.warn({ evidenceId }, "Temporary task-photo cleanup failed; it will be retried.");
      return false;
    }
  }
  await db.update(fieldTaskEvidence).set({ sourcePath: "" })
    .where(and(eq(fieldTaskEvidence.id, evidenceId), eq(fieldTaskEvidence.sourcePath, sourcePath)));
  return true;
}

export async function expirePendingTaskEvidenceUpload(row: PendingUpload): Promise<boolean> {
  const expired = await db.transaction(async tx => {
    const [updated] = await tx.update(fieldTaskEvidence).set({
      status: "rejected",
      reviewReason: EXPIRED_TASK_UPLOAD_REASON,
    }).where(and(
      eq(fieldTaskEvidence.id, row.id),
      eq(fieldTaskEvidence.status, "pending"),
    )).returning();
    if (updated) {
      await tx.insert(auditEvents).values({
        actorId: null, module: "tasks", recordId: row.taskId,
        action: "field-evidence-upload-expired",
        reason: EXPIRED_TASK_UPLOAD_REASON,
        before: { status: "pending" },
        after: { evidenceId: row.id, status: "rejected" },
      });
    }
    return updated;
  });
  if (!expired) return false;
  await clearTemporaryTaskEvidenceSource(row.id, row.sourcePath);
  return true;
}

export async function cleanupExpiredTaskEvidenceUploads(): Promise<{ expired: number; cleaned: number }> {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const pending = await db.select({
    id: fieldTaskEvidence.id,
    taskId: fieldTaskEvidence.taskId,
    sourcePath: fieldTaskEvidence.sourcePath,
  }).from(fieldTaskEvidence).where(and(
    eq(fieldTaskEvidence.status, "pending"),
    lt(fieldTaskEvidence.createdAt, cutoff),
  )).orderBy(fieldTaskEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);

  let expired = 0;
  for (const row of pending) {
    if (await expirePendingTaskEvidenceUpload(row)) expired += 1;
  }

  const abandonedSources = await db.select({
    id: fieldTaskEvidence.id,
    sourcePath: fieldTaskEvidence.sourcePath,
  }).from(fieldTaskEvidence).where(and(
    inArray(fieldTaskEvidence.status, ["ready", "submitted", "approved", "rejected"]),
    ne(fieldTaskEvidence.sourcePath, ""),
    lt(fieldTaskEvidence.createdAt, cutoff),
  )).orderBy(fieldTaskEvidence.createdAt).limit(CLEANUP_BATCH_SIZE);

  let cleaned = 0;
  for (const row of abandonedSources) {
    if (await clearTemporaryTaskEvidenceSource(row.id, row.sourcePath)) cleaned += 1;
  }
  return { expired, cleaned };
}
