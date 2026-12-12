const DATABASE = 'pick-my-tree-field-evidence';
const STORE = 'photos';
const TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PHOTOS_PER_TASK = 8;
const MAX_BYTES_PER_TASK = 24 * 1024 * 1024;
const MAX_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 36_000_000;
const MAX_EDGE = 2560;

export type FieldTaskOfflinePhoto = {
  id: string;
  userId: string;
  taskId: string;
  baseVersion: number;
  file: File;
  savedAt: number;
};

function validPhotoRecord(value: unknown, userId: string, taskId: string): value is FieldTaskOfflinePhoto {
  if (!value || typeof value !== 'object') return false;
  const photo = value as Partial<FieldTaskOfflinePhoto>;
  return photo.userId === userId && photo.taskId === taskId
    && typeof photo.id === 'string' && photo.id.length > 0
    && Number.isInteger(photo.baseVersion) && Number(photo.baseVersion) > 0
    && typeof photo.savedAt === 'number' && Number.isFinite(photo.savedAt)
    && photo.savedAt <= Date.now() + 5 * 60 * 1000
    && typeof Blob !== 'undefined' && photo.file instanceof Blob
    && photo.file.type === 'image/webp' && photo.file.size > 0 && photo.file.size <= MAX_INPUT_BYTES;
}

function isFresh(photo: FieldTaskOfflinePhoto) {
  return Date.now() - photo.savedAt <= TTL_MS;
}

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('Offline photo storage is unavailable in this browser.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('userTask', ['userId', 'taskId'], { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Offline photo storage could not be opened.'));
  });
}

function sanitizeImage(file: File): Promise<File> {
  return new Promise((resolve, reject) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > MAX_INPUT_BYTES) {
      reject(new Error('Choose a JPEG, PNG or WebP photo up to 10 MB.'));
      return;
    }
    if (typeof createImageBitmap !== 'function') {
      reject(new Error('This browser cannot safely prepare offline photos. Reconnect before uploading.'));
      return;
    }
    void createImageBitmap(file).then(bitmap => {
      if (bitmap.width < 1 || bitmap.height < 1 || bitmap.width * bitmap.height > MAX_PIXELS) {
        bitmap.close();
        throw new Error('This photo is too large to prepare safely on this device.');
      }
      const ratio = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
      canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
      const context = canvas.getContext('2d');
      if (!context) {
        bitmap.close();
        throw new Error('This browser could not prepare the offline photo.');
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      canvas.toBlob(blob => {
        if (!blob || blob.type !== 'image/webp' || blob.size < 1 || blob.size > MAX_INPUT_BYTES) {
          reject(new Error('The offline photo could not be converted to a safe WebP image.'));
          return;
        }
        resolve(new File([blob], `field-photo-${Date.now()}.webp`, { type: 'image/webp', lastModified: Date.now() }));
      }, 'image/webp', 0.84);
    }).catch(error => reject(error instanceof Error ? error : new Error('The offline photo could not be decoded.')));
  });
}

export async function saveFieldTaskOfflinePhoto(
  userId: string,
  taskId: string,
  baseVersion: number,
  source: File,
): Promise<FieldTaskOfflinePhoto> {
  if (!userId || !taskId || !Number.isInteger(baseVersion) || baseVersion < 1) throw new Error('The offline photo is missing its task version.');
  const file = await sanitizeImage(source);
  const record: FieldTaskOfflinePhoto = {
    id: crypto.randomUUID(), userId, taskId, baseVersion, file, savedAt: Date.now(),
  };
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const get = store.index('userTask').getAll(IDBKeyRange.only([userId, taskId]));
      get.onsuccess = () => {
        const rows = get.result as FieldTaskOfflinePhoto[];
        const active = rows.filter(item => validPhotoRecord(item, userId, taskId) && isFresh(item));
        for (const stale of rows) if (!active.includes(stale)) store.delete(stale.id);
        const totalBytes = active.reduce((sum, item) => sum + item.file.size, 0);
        if (active.length >= MAX_PHOTOS_PER_TASK) {
          reject(new Error(`A task can keep up to ${MAX_PHOTOS_PER_TASK} offline photos.`));
          tx.abort();
          return;
        }
        if (totalBytes + file.size > MAX_BYTES_PER_TASK) {
          reject(new Error('Offline photos for this task exceed the 24 MB device-storage limit.'));
          tx.abort();
          return;
        }
        store.add(record);
      };
      get.onerror = () => reject(get.error ?? new Error('Saved offline photos could not be read.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('The offline photo could not be saved.'));
      tx.onabort = () => reject(tx.error ?? new Error('The offline photo could not be saved.'));
    });
    return record;
  } finally {
    db.close();
  }
}

export async function listFieldTaskOfflinePhotos(userId: string, taskId: string): Promise<FieldTaskOfflinePhoto[]> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const index = store.index('userTask');
      const get = index.getAll(IDBKeyRange.only([userId, taskId]));
      get.onsuccess = () => {
        const all = get.result as FieldTaskOfflinePhoto[];
        const active = all.filter(item => validPhotoRecord(item, userId, taskId) && isFresh(item));
        for (const stale of all) if (!active.includes(stale)) store.delete(stale.id);
        resolve(active.sort((a, b) => a.savedAt - b.savedAt));
      };
      get.onerror = () => reject(get.error ?? new Error('Saved offline photos could not be read.'));
    });
  } finally {
    db.close();
  }
}

export async function removeFieldTaskOfflinePhoto(id: string, userId: string, taskId: string): Promise<void> {
  const db = await openDatabase();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE), get = store.get(id);
      get.onsuccess = () => {
        const item = get.result as FieldTaskOfflinePhoto | undefined;
        if (item?.userId === userId && item.taskId === taskId) store.delete(id);
      };
      get.onerror = () => reject(get.error ?? new Error('Saved offline photo could not be removed.'));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Saved offline photo could not be removed.'));
      tx.onabort = () => reject(tx.error ?? new Error('Saved offline photo could not be removed.'));
    });
  } finally {
    db.close();
  }
}

export async function rebaseFieldTaskOfflinePhotos(
  userId: string,
  taskId: string,
  baseVersion: number,
): Promise<FieldTaskOfflinePhoto[]> {
  if (!Number.isInteger(baseVersion) || baseVersion < 1) throw new Error('Select a valid task version before rebasing photos.');
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE), get = store.index('userTask').getAll(IDBKeyRange.only([userId, taskId]));
      let active: FieldTaskOfflinePhoto[] = [];
      get.onsuccess = () => {
        const rows = get.result as FieldTaskOfflinePhoto[];
        active = rows.filter(item => validPhotoRecord(item, userId, taskId) && isFresh(item));
        for (const item of rows) {
          if (!active.includes(item)) store.delete(item.id);
          else store.put({ ...item, baseVersion });
        }
      };
      get.onerror = () => reject(get.error ?? new Error('Saved offline photos could not be read.'));
      tx.oncomplete = () => resolve(active.map(item => ({ ...item, baseVersion })));
      tx.onerror = () => reject(tx.error ?? new Error('Offline photos could not be rebased.'));
      tx.onabort = () => reject(tx.error ?? new Error('Offline photos could not be rebased.'));
    });
  } finally {
    db.close();
  }
}
