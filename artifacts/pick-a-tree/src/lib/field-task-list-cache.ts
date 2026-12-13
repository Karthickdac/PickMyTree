import type { PlatformRecord, RecordPage } from '@workspace/api-client-react';

const CACHE_PREFIX = 'pick-my-tree:field-task-list:v1';
const USER_KEY = 'pick-my-tree:last-field-task-user:v1';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CACHE_BYTES = 256 * 1024;
const TASK_FIELDS = ['category', 'dueDate', 'instructions'] as const;

export type TaskListQuery = { page: number; search?: string; status?: string };
type StoredTaskList = { userId: string; queryKey: string; cachedAt: number; data: RecordPage };

function storage() {
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}
function session() {
  if (typeof window === 'undefined') return null;
  return window.sessionStorage;
}
function validUserId(value: string) {
  return typeof value === 'string' && value.length > 0 && value.length <= 100 && !/[\s:]/.test(value);
}
function cacheKey(query: TaskListQuery) {
  return JSON.stringify({ page: query.page, search: query.search ?? '', status: query.status ?? 'all' });
}
function isDefaultList(query: TaskListQuery) {
  return query.page === 1 && !query.search?.trim() && (!query.status || query.status === 'all');
}
function localKey(userId: string) { return `${CACHE_PREFIX}:${userId}`; }
function safeText(value: unknown, max = 500) {
  return typeof value === 'string' ? value.slice(0, max) : undefined;
}
function validPage(value: unknown): value is RecordPage {
  if (!value || typeof value !== 'object') return false;
  const page = value as Partial<RecordPage>;
  return Array.isArray(page.items) && page.items.length <= 25
    && Number.isInteger(page.total) && Number(page.total) >= 0
    && Number.isInteger(page.page) && Number(page.page) >= 1
    && Number.isInteger(page.pageSize) && Number(page.pageSize) >= 1
    && page.items.every(record => !!record && typeof record.id === 'string' && typeof record.title === 'string'
      && typeof record.status === 'string' && Number.isInteger(record.version) && typeof record.createdAt === 'string'
      && !!record.data && typeof record.data === 'object');
}
function sanitizePage(input: RecordPage): RecordPage {
  return {
    total: Math.max(0, Math.trunc(input.total)),
    page: Math.max(1, Math.trunc(input.page)),
    pageSize: Math.min(25, Math.max(1, Math.trunc(input.pageSize))),
    items: input.items.slice(0, 25).map(record => {
      const data: Record<string, unknown> = {};
      for (const field of TASK_FIELDS) {
        const value = record.data?.[field];
        const text = safeText(value, field === 'instructions' ? 1500 : 120);
        if (text !== undefined) data[field] = text;
      }
      return {
        id: record.id, title: record.title.slice(0, 180), status: record.status.slice(0, 80),
        version: record.version, createdAt: record.createdAt,
        ...(record.farmId ? { farmId: record.farmId } : {}),
        ...(record.treeId ? { treeId: record.treeId } : {}),
        data,
        ...(record.allowedTransitions ? { allowedTransitions: record.allowedTransitions.slice(0, 20).filter(value => typeof value === 'string') } : {}),
      } as PlatformRecord;
    }),
  };
}
function validStored(value: unknown, userId: string, key: string): value is StoredTaskList {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<StoredTaskList>;
  if (item.userId !== userId || item.queryKey !== key || typeof item.cachedAt !== 'number' || !Number.isFinite(item.cachedAt)
    || item.cachedAt > Date.now() + 5 * 60_000 || Date.now() - item.cachedAt > TTL_MS
    || !item.data || !Array.isArray(item.data.items) || item.data.items.length > 25
    || !Number.isInteger(item.data.page) || !Number.isInteger(item.data.pageSize)
    || !Number.isInteger(item.data.total)) return false;
  return item.data.items.every(record => typeof record?.id === 'string' && typeof record.title === 'string'
    && typeof record.status === 'string' && Number.isInteger(record.version) && typeof record.createdAt === 'string'
    && !!record.data && typeof record.data === 'object');
}

export function rememberFieldTaskUser(userId: string) {
  if (!validUserId(userId)) return;
  try { session()?.setItem(USER_KEY, userId); } catch { /* Offline cache remains scoped by its explicit user id. */ }
}
export function rememberedFieldTaskUser() {
  try {
    const value = session()?.getItem(USER_KEY) ?? '';
    return validUserId(value) ? value : undefined;
  } catch { return undefined; }
}

export function saveFieldTaskList(userId: string, query: TaskListQuery, data: RecordPage) {
  if (!validUserId(userId) || !isDefaultList(query) || !validPage(data)) return false;
  const safeData = sanitizePage(data);
  const entry: StoredTaskList = { userId, queryKey: cacheKey(query), cachedAt: Date.now(), data: safeData };
  const serialized = JSON.stringify(entry);
  if (serialized.length > MAX_CACHE_BYTES) return false;
  try {
    storage()?.setItem(localKey(userId), serialized);
    rememberFieldTaskUser(userId);
    return true;
  } catch { return false; }
}

export function loadFieldTaskList(userId: string, query: TaskListQuery): RecordPage | null {
  if (!validUserId(userId) || !isDefaultList(query)) return null;
  const store = storage();
  if (!store) return null;
  const key = localKey(userId), queryId = cacheKey(query);
  const raw = store.getItem(key);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!validStored(parsed, userId, queryId)) {
      store.removeItem(key);
      return null;
    }
    const data = sanitizePage(parsed.data);
    return { ...data, total: data.items.length, page: 1, pageSize: Math.max(data.items.length, 1) };
  } catch {
    store.removeItem(key);
    return null;
  }
}

export function hasFieldTaskListCache(userId: string, query: TaskListQuery = { page: 1 }) {
  if (!validUserId(userId) || !isDefaultList(query)) return false;
  let raw: string | null | undefined;
  try { raw = storage()?.getItem(localKey(userId)); } catch { return false; }
  if (!raw) return false;
  try {
    const item: unknown = JSON.parse(raw);
    if (!validStored(item, userId, cacheKey({ page: 1 }))) {
      storage()?.removeItem(localKey(userId));
      return false;
    }
    return true;
  } catch {
    storage()?.removeItem(localKey(userId));
    return false;
  }
}

export function clearFieldTaskListCache(userId = rememberedFieldTaskUser()) {
  const store = storage(), currentSession = session();
  if (userId && validUserId(userId)) {
    try { store?.removeItem(localKey(userId)); } catch { /* Best effort on sign-out. */ }
  }
  try { currentSession?.removeItem(USER_KEY); } catch { /* Best effort on sign-out. */ }
}
