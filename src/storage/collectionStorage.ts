import type { FireworkProduct } from '../types/firework';

const DB_NAME = 'firework-maker-sim';
const DB_VERSION = 1;
const STORE_NAME = 'products';
const LOCAL_STORAGE_KEY = 'firework-maker-sim:products:v1';

function isIndexedDBAvailable(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!isIndexedDBAvailable()) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB'));
  });
}

function sortProductsDesc(products: FireworkProduct[]): FireworkProduct[] {
  return [...products].sort((a, b) => {
    const tA = Date.parse(a.updatedAt || a.createdAt) || 0;
    const tB = Date.parse(b.updatedAt || b.createdAt) || 0;
    return tB - tA;
  });
}

function readLocalFallback(): FireworkProduct[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return sortProductsDesc(parsed as FireworkProduct[]);
  } catch {
    return [];
  }
}

function writeLocalFallback(products: FireworkProduct[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(products));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export async function loadCollection(): Promise<FireworkProduct[]> {
  if (!isIndexedDBAvailable()) {
    return readLocalFallback();
  }
  try {
    const db = await openDatabase();
    return await new Promise<FireworkProduct[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? (req.result as FireworkProduct[]) : [];
        db.close();
        resolve(sortProductsDesc(items));
      };
      req.onerror = () => {
        db.close();
        reject(req.error ?? new Error('Failed to read products'));
      };
    });
  } catch {
    return readLocalFallback();
  }
}

export async function saveProductToStorage(product: FireworkProduct): Promise<void> {
  if (!isIndexedDBAvailable()) {
    const existing = readLocalFallback().filter((item) => item.id !== product.id);
    writeLocalFallback(sortProductsDesc([product, ...existing]));
    return;
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(product);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to save product'));
      };
    });
  } catch {
    const existing = readLocalFallback().filter((item) => item.id !== product.id);
    writeLocalFallback(sortProductsDesc([product, ...existing]));
  }
}

export async function deleteProductFromStorage(id: string): Promise<void> {
  if (!isIndexedDBAvailable()) {
    const remaining = readLocalFallback().filter((item) => item.id !== id);
    writeLocalFallback(remaining);
    return;
  }
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error ?? new Error('Failed to delete product'));
      };
    });
  } catch {
    const remaining = readLocalFallback().filter((item) => item.id !== id);
    writeLocalFallback(remaining);
  }
}

export function getNextCollectionNumber(existing: FireworkProduct[]): string {
  let maxNum = 0;
  for (const item of existing) {
    const match = item.collectionNumber.match(/\d+/);
    if (match) {
      const parsed = parseInt(match[0], 10);
      if (!Number.isNaN(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `#${String(maxNum + 1).padStart(3, '0')}`;
}
