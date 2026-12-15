// IndexedDB binary cache for libretro WASM cores & played ROMs on mobile PWA
import { fetchAuthorizedBlob } from './api';

const DB_NAME = 'nas_retro_arcade_blobs';
const DB_VERSION = 1;
const STORE_BLOBS = 'blobs';

export interface CachedBlobMeta {
  key: string;
  kind: 'core' | 'rom';
  label: string;
  bytes: number;
  updatedAt: number;
}

interface StoredBlob extends CachedBlobMeta {
  blob: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_BLOBS)) {
        req.result.createObjectStore(STORE_BLOBS, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedBlob(key: string): Promise<Blob | null> {
  try {
    const db = await openDb();
    const row = await new Promise<StoredBlob | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(key);
      req.onsuccess = () => resolve(req.result as StoredBlob | undefined);
      req.onerror = () => reject(req.error);
    });
    return row?.blob ?? null;
  } catch {
    return null;
  }
}

export async function putCachedBlob(meta: Omit<CachedBlobMeta, 'bytes' | 'updatedAt'>, blob: Blob): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      const record: StoredBlob = {
        ...meta,
        blob,
        bytes: blob.size,
        updatedAt: Date.now(),
      };
      tx.objectStore(STORE_BLOBS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore storage quota failure
  }
}

export async function fetchWithBlobCache(
  key: string,
  url: string,
  kind: 'core' | 'rom',
  label: string
): Promise<Blob> {
  const cached = await getCachedBlob(key);
  if (cached) return cached;
  const fresh = await fetchAuthorizedBlob(url);
  await putCachedBlob({ key, kind, label }, fresh);
  return fresh;
}

export async function listCachedBlobs(): Promise<CachedBlobMeta[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<StoredBlob[]>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).getAll();
      req.onsuccess = () => resolve((req.result as StoredBlob[]) || []);
      req.onerror = () => reject(req.error);
    });
    return rows
      .map(({ key, kind, label, bytes, updatedAt }) => ({ key, kind, label, bytes, updatedAt }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function deleteCachedBlob(key: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function clearAllCachedBlobs(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
