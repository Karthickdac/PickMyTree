import { and, eq, inArray, isNotNull, isNull, lt, ne, or } from "drizzle-orm";
import { db, supportAttachments } from "@workspace/db";
import { ObjectNotFoundError, ObjectStorageService } from "../objectStorage";
import { logger } from "../logger";

const storage = new ObjectStorageService();
const UPLOAD_TTL_MS = 30 * 60_000;
const BATCH_SIZE = 100;

async function removeObject(path: string, attachmentId: string) {
  if (!path) return true;
  try {
    const file = await storage.getObjectEntityFile(path);
    await file.delete({ ignoreNotFound: true });
  } catch (error) {
    if (!(error instanceof ObjectNotFoundError)) {
      logger.warn({ attachmentId }, "Private support attachment cleanup failed; it will be retried.");
      return false;
    }
  }
  return true;
}

export async function cleanupExpiredSupportAttachmentUploads(): Promise<{ expired: number; cleaned: number }> {
  const cutoff = new Date(Date.now() - UPLOAD_TTL_MS);
  const expiredRows = await db.select({
    id: supportAttachments.id, sourcePath: supportAttachments.sourcePath, objectPath: supportAttachments.objectPath,
  }).from(supportAttachments).where(and(
    lt(supportAttachments.createdAt, cutoff), isNull(supportAttachments.messageId),
    eq(supportAttachments.status, "pending"),
  )).orderBy(supportAttachments.createdAt).limit(BATCH_SIZE);

  let expired = 0, cleaned = 0;
  for (const row of expiredRows) {
    const [updated] = await db.update(supportAttachments).set({
      status: "expired",
    }).where(and(eq(supportAttachments.id, row.id), eq(supportAttachments.status, "pending"), isNull(supportAttachments.messageId))).returning();
    if (!updated) continue;
    expired += 1;
    const sourceCleaned = await removeObject(row.sourcePath, row.id);
    const objectCleaned = await removeObject(row.objectPath ?? "", row.id);
    if (sourceCleaned && objectCleaned) {
      await db.update(supportAttachments).set({ sourcePath: "", objectPath: null }).where(eq(supportAttachments.id, row.id));
      cleaned += 1;
    }
  }

  const abandoned = await db.select({
    id: supportAttachments.id, sourcePath: supportAttachments.sourcePath, objectPath: supportAttachments.objectPath,
  }).from(supportAttachments).where(and(
    lt(supportAttachments.createdAt, cutoff), isNull(supportAttachments.messageId),
    eq(supportAttachments.status, "ready"),
  )).orderBy(supportAttachments.createdAt).limit(BATCH_SIZE);
  for (const row of abandoned) {
    const [updated] = await db.update(supportAttachments).set({
      status: "expired",
    }).where(and(eq(supportAttachments.id, row.id), eq(supportAttachments.status, "ready"), isNull(supportAttachments.messageId))).returning();
    if (!updated) continue;
    expired += 1;
    const sourceCleaned = await removeObject(row.sourcePath, row.id);
    const objectCleaned = await removeObject(row.objectPath ?? "", row.id);
    if (sourceCleaned && objectCleaned) {
      await db.update(supportAttachments).set({ sourcePath: "", objectPath: null }).where(eq(supportAttachments.id, row.id));
      cleaned += 1;
    }
  }
  const retry = await db.select({
    id: supportAttachments.id, sourcePath: supportAttachments.sourcePath, objectPath: supportAttachments.objectPath,
  }).from(supportAttachments).where(and(
    inArray(supportAttachments.status, ["expired", "rejected"]),
    or(ne(supportAttachments.sourcePath, ""), isNotNull(supportAttachments.objectPath)),
  )).orderBy(supportAttachments.createdAt).limit(BATCH_SIZE);
  for (const row of retry) {
    const sourceCleaned = await removeObject(row.sourcePath, row.id);
    const objectCleaned = await removeObject(row.objectPath ?? "", row.id);
    if (sourceCleaned && objectCleaned) {
      await db.update(supportAttachments).set({ sourcePath: "", objectPath: null }).where(eq(supportAttachments.id, row.id));
      cleaned += 1;
    }
  }
  const attachedSources = await db.select({
    id: supportAttachments.id, sourcePath: supportAttachments.sourcePath,
  }).from(supportAttachments).where(and(
    eq(supportAttachments.status, "attached"), ne(supportAttachments.sourcePath, ""),
  )).orderBy(supportAttachments.createdAt).limit(BATCH_SIZE);
  for (const row of attachedSources) {
    if (await removeObject(row.sourcePath, row.id)) {
      await db.update(supportAttachments).set({ sourcePath: "" }).where(and(
        eq(supportAttachments.id, row.id), eq(supportAttachments.status, "attached"),
      ));
      cleaned += 1;
    }
  }
  return { expired, cleaned };
}
