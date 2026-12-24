// ============================================================
// IndexedDB Offline-First Field Worker Operations Queue
// Caches loaded assigned jobs, queues permitted job mutations while offline,
// and replays through authoritative Express APIs with conflict visibility.
// ============================================================

import { api } from './api';

export interface OfflineQueuedMutation {
  id: string;
  jobId: string;
  endpoint: string;
  method: 'POST' | 'PATCH';
  payload: Record<string, unknown>;
  actionLabel: string;
  queuedAt: string;
  retries: number;
  lastError?: string;
}

const DB_NAME = 'civiora_field_offline_v1';
const DB_VERSION = 1;
const STORE_JOBS = 'cached_jobs';
const STORE_QUEUE = 'mutation_queue';

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        db.createObjectStore(STORE_JOBS, { keyPath: 'cacheKey' });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open error'));
  });
}

export async function cacheWorkerJobsOffline(workerId: string, jobs: any[]): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOBS, 'readwrite');
      tx.objectStore(STORE_JOBS).put({
        cacheKey: workerId,
        jobs,
        cachedAt: new Date().toISOString(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Non-blocking fallback
  }
}

export async function readCachedWorkerJobs(workerId: string): Promise<{ jobs: any[]; cachedAt?: string }> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_JOBS, 'readonly');
      const req = tx.objectStore(STORE_JOBS).get(workerId);
      req.onsuccess = () => {
        const res = req.result as { jobs?: any[]; cachedAt?: string } | undefined;
        resolve({ jobs: res?.jobs || [], cachedAt: res?.cachedAt });
      };
      req.onerror = () => resolve({ jobs: [] });
    });
  } catch {
    return { jobs: [] };
  }
}

export async function enqueueOfflineJobMutation(item: Omit<OfflineQueuedMutation, 'id' | 'queuedAt' | 'retries'>): Promise<OfflineQueuedMutation> {
  const entry: OfflineQueuedMutation = {
    ...item,
    id: `oq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    queuedAt: new Date().toISOString(),
    retries: 0,
  };
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return entry;
}

export async function listOfflineQueuedMutations(): Promise<OfflineQueuedMutation[]> {
  try {
    const db = await openOfflineDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_QUEUE, 'readonly');
      const req = tx.objectStore(STORE_QUEUE).getAll();
      req.onsuccess = () => resolve((req.result as OfflineQueuedMutation[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function removeOfflineMutation(id: string): Promise<void> {
  const db = await openOfflineDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_QUEUE, 'readwrite');
    tx.objectStore(STORE_QUEUE).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function flushOfflineJobQueue(): Promise<{
  syncedCount: number;
  failedCount: number;
  conflicts: Array<{ id: string; actionLabel: string; error: string }>;
}> {
  const items = await listOfflineQueuedMutations();
  let syncedCount = 0;
  let failedCount = 0;
  const conflicts: Array<{ id: string; actionLabel: string; error: string }> = [];

  for (const item of items.sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))) {
    try {
      if (item.method === 'PATCH') {
        await api.patch(item.endpoint, item.payload);
      } else {
        await api.post(item.endpoint, item.payload);
      }
      await removeOfflineMutation(item.id);
      syncedCount++;
    } catch (err: any) {
      failedCount++;
      const status = err?.response?.status;
      const msg = err?.response?.data?.error?.message || err?.message || 'Sync conflict';
      // Remove deterministic 403/409/422 authorization/state conflicts after recording so queue doesn't poison forever
      if (status === 403 || status === 409 || status === 422) {
        await removeOfflineMutation(item.id);
      }
      conflicts.push({ id: item.id, actionLabel: item.actionLabel, error: msg });
    }
  }

  return { syncedCount, failedCount, conflicts };
}
