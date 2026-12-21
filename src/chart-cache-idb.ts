const CACHE_DB_NAME = 'PropJournalChartCache';
const CACHE_DB_VERSION = 2;
const CACHE_STORE_NAME = 'chartFiles';
const SNAPSHOT_STORE_NAME = 'appStateSnapshots';
const LAST_CHART_KEY = 'last_uploaded_csv';

export interface CachedChartCsvRecord {
  id: string;
  fileName: string;
  csvText: string;
  pair?: string;
  activeTf?: string;
  candleCount?: number;
  updatedAt: number;
}

export interface AppStateSnapshotRecord<T = unknown> {
  id: string;
  items: T[];
  updatedAt: number;
}

function openChartCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not available'));
      return;
    }
    const req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
        db.createObjectStore(CACHE_STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
        db.createObjectStore(SNAPSHOT_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function isDemoReadOnly(): boolean {
  return typeof window !== 'undefined' && Boolean((window as unknown as { __PJ_DEMO__?: boolean }).__PJ_DEMO__);
}

export async function saveStateSnapshotIdb<T = unknown>(key: string, items: T[]): Promise<boolean> {
  if (isDemoReadOnly()) return false;
  try {
    if (!key || !Array.isArray(items)) return false;
    const db = await openChartCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(SNAPSHOT_STORE_NAME, 'readwrite');
      const record: AppStateSnapshotRecord<T> = {
        id: String(key),
        items,
        updatedAt: Date.now(),
      };
      tx.objectStore(SNAPSHOT_STORE_NAME).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function loadStateSnapshotIdb<T = unknown>(key: string): Promise<T[] | null> {
  try {
    if (!key) return null;
    const db = await openChartCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(SNAPSHOT_STORE_NAME, 'readonly');
      const req = tx.objectStore(SNAPSHOT_STORE_NAME).get(String(key));
      req.onsuccess = () => {
        const res = req.result as AppStateSnapshotRecord<T> | undefined;
        resolve(res && Array.isArray(res.items) ? res.items : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveCachedChartCsv(payload: {
  fileName: string;
  csvText: string;
  pair?: string;
  activeTf?: string;
  candleCount?: number;
}): Promise<boolean> {
  if (isDemoReadOnly()) return false;
  try {
    if (!payload?.csvText || payload.csvText.length < 16) return false;
    const db = await openChartCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
      const record: CachedChartCsvRecord = {
        id: LAST_CHART_KEY,
        fileName: payload.fileName || 'chart.csv',
        csvText: payload.csvText,
        pair: payload.pair || '',
        activeTf: payload.activeTf || '',
        candleCount: Number(payload.candleCount) || 0,
        updatedAt: Date.now(),
      };
      tx.objectStore(CACHE_STORE_NAME).put(record);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function loadCachedChartCsv(): Promise<CachedChartCsvRecord | null> {
  try {
    const db = await openChartCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE_NAME, 'readonly');
      const req = tx.objectStore(CACHE_STORE_NAME).get(LAST_CHART_KEY);
      req.onsuccess = () => {
        const res = req.result as CachedChartCsvRecord | undefined;
        resolve(res && res.csvText ? res : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearCachedChartCsv(): Promise<boolean> {
  if (isDemoReadOnly()) return false;
  try {
    const db = await openChartCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(CACHE_STORE_NAME, 'readwrite');
      tx.objectStore(CACHE_STORE_NAME).delete(LAST_CHART_KEY);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}
