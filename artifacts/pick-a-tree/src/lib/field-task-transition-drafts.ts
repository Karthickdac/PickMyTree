const PREFIX = 'pick-my-tree:field-task-transition:v1';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_REASON_LENGTH = 2000;

export type FieldTaskTransitionDraft = {
  userId: string;
  taskId: string;
  baseVersion: number;
  targetStatus: string;
  reason: string;
  savedAt: number;
};

function key(userId: string, taskId: string) {
  return `${PREFIX}:${userId}:${taskId}`;
}

export function loadFieldTaskTransitionDraft(userId: string, taskId: string): FieldTaskTransitionDraft | null {
  const storageKey = key(userId, taskId), raw = window.localStorage.getItem(storageKey);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<FieldTaskTransitionDraft>;
    const valid = value.userId === userId && value.taskId === taskId
      && Number.isInteger(value.baseVersion) && Number(value.baseVersion) > 0
      && typeof value.targetStatus === 'string' && /^[a-z-]{2,48}$/.test(value.targetStatus)
      && typeof value.reason === 'string' && value.reason.trim().length >= 5 && value.reason.length <= MAX_REASON_LENGTH
      && typeof value.savedAt === 'number' && Number.isFinite(value.savedAt)
      && value.savedAt <= Date.now() + 5 * 60 * 1000 && Date.now() - value.savedAt <= TTL_MS;
    if (!valid) {
      window.localStorage.removeItem(storageKey);
      return null;
    }
    return value as FieldTaskTransitionDraft;
  } catch {
    window.localStorage.removeItem(storageKey);
    return null;
  }
}

export function saveFieldTaskTransitionDraft(
  userId: string,
  taskId: string,
  baseVersion: number,
  targetStatus: string,
  reason: string,
) {
  if (!userId || !taskId || !Number.isInteger(baseVersion) || baseVersion < 1
    || !/^[a-z-]{2,48}$/.test(targetStatus) || reason.trim().length < 5 || reason.length > MAX_REASON_LENGTH) {
    throw new Error('This task status draft cannot be saved on this device.');
  }
  const draft: FieldTaskTransitionDraft = { userId, taskId, baseVersion, targetStatus, reason: reason.trim(), savedAt: Date.now() };
  window.localStorage.setItem(key(userId, taskId), JSON.stringify(draft));
  return draft;
}

export function removeFieldTaskTransitionDraft(userId: string, taskId: string) {
  window.localStorage.removeItem(key(userId, taskId));
}
