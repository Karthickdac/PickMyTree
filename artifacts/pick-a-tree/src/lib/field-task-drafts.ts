const KEY_PREFIX = 'pick-my-tree:field-task-note:v1';
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_NOTE_LENGTH = 2000;

export type FieldTaskNoteDraft = {
  userId: string;
  taskId: string;
  baseVersion: number;
  reason: string;
  savedAt: number;
};

function storageKey(userId: string, taskId: string) {
  return `${KEY_PREFIX}:${userId}:${taskId}`;
}

export function loadFieldTaskNoteDraft(userId: string, taskId: string): FieldTaskNoteDraft | null {
  const key = storageKey(userId, taskId);
  const raw = window.localStorage.getItem(key);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') throw new Error('Invalid saved task note.');
    const draft = value as Partial<FieldTaskNoteDraft>;
    const valid = draft.userId === userId && draft.taskId === taskId
      && Number.isInteger(draft.baseVersion) && Number(draft.baseVersion) > 0
      && typeof draft.reason === 'string' && draft.reason.length <= MAX_NOTE_LENGTH
      && typeof draft.savedAt === 'number' && Number.isFinite(draft.savedAt)
      && Date.now() - draft.savedAt <= DRAFT_TTL_MS;
    if (!valid) {
      window.localStorage.removeItem(key);
      return null;
    }
    return draft as FieldTaskNoteDraft;
  } catch (error) {
    window.localStorage.removeItem(key);
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function saveFieldTaskNoteDraft(
  userId: string,
  taskId: string,
  baseVersion: number,
  reason: string,
): FieldTaskNoteDraft | null {
  const key = storageKey(userId, taskId);
  if (!reason.trim()) {
    window.localStorage.removeItem(key);
    return null;
  }
  if (reason.length > MAX_NOTE_LENGTH || !Number.isInteger(baseVersion) || baseVersion < 1) {
    throw new Error('This task note cannot be saved on this device.');
  }
  const draft: FieldTaskNoteDraft = { userId, taskId, baseVersion, reason, savedAt: Date.now() };
  window.localStorage.setItem(key, JSON.stringify(draft));
  return draft;
}

export function removeFieldTaskNoteDraft(userId: string, taskId: string) {
  window.localStorage.removeItem(storageKey(userId, taskId));
}
