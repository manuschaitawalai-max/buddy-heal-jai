import type { AppState, LocalAccountRecord } from '../types/app';
import { mergeWithDefaultState } from '../utils/helpers';

const STORAGE_KEY = 'buddy_heal_jai_state_v1';
const LOCAL_ACCOUNTS_KEY = 'buddy_heal_jai_accounts_v1';
const SESSION_KEY = 'buddy_heal_jai_active_session_v1';
const IDB_NAME = 'BuddyHealJaiDB';
const IDB_STORE = 'kv_store';

let inMemoryAccounts: Record<string, LocalAccountRecord> = {};

function openIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      resolve(null);
      return;
    }
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = (e) => {
        const db = (e.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
      };
      req.onsuccess = (e) => resolve((e.target as IDBOpenDBRequest).result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet(key: string, val: unknown): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB errors
  }
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIdb();
  if (!db) return null;
  try {
    return await new Promise<T | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export function loadLocalAccounts(): Record<string, LocalAccountRecord> {
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, LocalAccountRecord>;
      inMemoryAccounts = { ...inMemoryAccounts, ...parsed };
      return inMemoryAccounts;
    }
  } catch {
    // Ignore
  }
  return inMemoryAccounts;
}

export function saveLocalAccounts(accountsObj: Record<string, LocalAccountRecord>): void {
  inMemoryAccounts = accountsObj;
  try {
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(accountsObj));
  } catch {
    // Ignore quota errors
  }
  void idbSet(LOCAL_ACCOUNTS_KEY, accountsObj);
}

export interface SessionMarker {
  loggedIn: boolean;
  username: string;
  name: string;
  uid: string;
  updatedAt: number;
}

export function saveSessionMarker(meta: { username: string; name: string; uid: string }): void {
  if (!meta.username) return;
  const payload: SessionMarker = {
    loggedIn: true,
    username: meta.username,
    name: meta.name || '',
    uid: meta.uid || '',
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore
  }
  void idbSet(SESSION_KEY, payload);
}

export function clearSessionMarker(): void {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // Ignore
  }
  void idbSet(SESSION_KEY, null);
}

export function getSessionMarker(): SessionMarker | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SessionMarker;
      if (parsed && parsed.loggedIn && parsed.username) return parsed;
    }
  } catch {
    // Ignore
  }
  return null;
}

export function loadLocalStateImmediate(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return mergeWithDefaultState(JSON.parse(raw) as Partial<AppState>);
    }
  } catch {
    // Ignore
  }
  return mergeWithDefaultState(null);
}

export function persistLocalState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore
  }
  void idbSet(STORAGE_KEY, state);

  if (state.student.loggedIn && state.student.username) {
    const accounts = loadLocalAccounts();
    const key = state.student.username.toLowerCase();
    accounts[key] = {
      ...(accounts[key] || { passwordHash: '', createdAt: Date.now() }),
      username: state.student.username,
      uid: state.student.uid || '',
      updatedAt: Date.now(),
      appState: state,
    };
    saveLocalAccounts(accounts);
    saveSessionMarker({
      username: state.student.username,
      name: state.student.name,
      uid: state.student.uid || '',
    });
  }
}

export function clearLocalCurrentState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  void idbSet(STORAGE_KEY, null);
}

export async function hydrateIndexedDBAccounts(): Promise<{
  accounts: Record<string, LocalAccountRecord>;
  session: SessionMarker | null;
  mainState: AppState | null;
}> {
  const [idbAccounts, idbSession, idbMain] = await Promise.all([
    idbGet<Record<string, LocalAccountRecord>>(LOCAL_ACCOUNTS_KEY),
    idbGet<SessionMarker>(SESSION_KEY),
    idbGet<Partial<AppState>>(STORAGE_KEY),
  ]);

  if (idbAccounts && typeof idbAccounts === 'object') {
    const current = loadLocalAccounts();
    const merged: Record<string, LocalAccountRecord> = { ...idbAccounts, ...current };
    saveLocalAccounts(merged);
  }

  return {
    accounts: loadLocalAccounts(),
    session: idbSession,
    mainState: idbMain ? mergeWithDefaultState(idbMain) : null,
  };
}
