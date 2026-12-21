import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  DEPRECATED_GEMINI_MODELS
} from './constants.js';

const DB_NAME = 'nutrilens_db';
const DB_VERSION = 1;
const MIRROR_KEY = 'nutrilens_mirror_v1';
const SECRETS_KEY = 'nutrilens_secrets_v1';

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('meals')) {
        const mealStore = db.createObjectStore('meals', { keyPath: 'id' });
        mealStore.createIndex('by_timestamp', 'timestamp', { unique: false });
        mealStore.createIndex('by_dateKey', 'dateKey', { unique: false });
      }
      if (!db.objectStoreNames.contains('weighIns')) {
        const wStore = db.createObjectStore('weighIns', { keyPath: 'id' });
        wStore.createIndex('by_dateKey', 'dateKey', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('backups')) {
        const bStore = db.createObjectStore('backups', { keyPath: 'id' });
        bStore.createIndex('by_createdAt', 'createdAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
  return dbPromise;
}

function txRun(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let result;
        try {
          result = fn(store, tx);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
        tx.onerror = () => reject(tx.error || new Error(`IndexedDB transaction failed on ${storeName}`));
        tx.onabort = () => reject(tx.error || new Error(`IndexedDB transaction aborted on ${storeName}`));
      })
  );
}

// Meals
export async function getAllMeals() {
  const list = await txRun('meals', 'readonly', (store) => store.getAll());
  return (list || []).sort((a, b) => b.timestamp - a.timestamp);
}

export async function putMeal(meal) {
  return txRun('meals', 'readwrite', (store) => store.put(meal));
}

export async function deleteMeal(id) {
  return txRun('meals', 'readwrite', (store) => store.delete(id));
}

export async function replaceAllMeals(meals = []) {
  return txRun('meals', 'readwrite', (store) => {
    store.clear();
    for (const m of meals) store.put(m);
  });
}

// Weigh-ins
export async function getAllWeighIns() {
  const list = await txRun('weighIns', 'readonly', (store) => store.getAll());
  return (list || []).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
}

export async function putWeighIn(entry) {
  return txRun('weighIns', 'readwrite', (store) => store.put(entry));
}

export async function deleteWeighIn(id) {
  return txRun('weighIns', 'readwrite', (store) => store.delete(id));
}

export async function replaceAllWeighIns(weighIns = []) {
  return txRun('weighIns', 'readwrite', (store) => {
    store.clear();
    for (const w of weighIns) store.put(w);
  });
}

// Meta
export async function getMeta(key, fallback = null) {
  const rec = await txRun('meta', 'readonly', (store) => store.get(key));
  return rec ? rec.value : fallback;
}

export async function setMeta(key, value) {
  return txRun('meta', 'readwrite', (store) => store.put({ key, value }));
}

// Backups
export async function getAllBackups() {
  const list = await txRun('backups', 'readonly', (store) => store.getAll());
  return (list || []).sort((a, b) => b.createdAt - a.createdAt);
}

export async function getBackup(id) {
  return txRun('backups', 'readonly', (store) => store.get(id));
}

export async function putBackup(snapshot) {
  return txRun('backups', 'readwrite', (store) => store.put(snapshot));
}

export async function deleteBackup(id) {
  return txRun('backups', 'readwrite', (store) => store.delete(id));
}

// Lightweight localStorage mirror & local secrets
export function readMirror() {
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeMirror({ meals = [], weighIns = [], settings = DEFAULT_SETTINGS }) {
  try {
    const existing = readMirror();
    const dates = meals.map((m) => m.dateKey).filter(Boolean).sort();
    const payload = {
      installedAt: existing?.installedAt || new Date().toISOString(),
      lastUpdatedAt: new Date().toISOString(),
      mealCount: meals.length,
      weighInCount: weighIns.length,
      latestMealDate: dates.length ? dates[dates.length - 1] : null,
      theme: settings?.theme || 'system',
      githubEnabled: Boolean(settings?.github?.enabled),
      githubRepo: settings?.github?.ownerRepo || ''
    };
    localStorage.setItem(MIRROR_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors on mirror
  }
}

export function readSecrets() {
  try {
    const raw = localStorage.getItem(SECRETS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      geminiApiKey: parsed.geminiApiKey || '',
      githubToken: parsed.githubToken || ''
    };
  } catch {
    return { geminiApiKey: '', githubToken: '' };
  }
}

export function writeSecrets(secrets) {
  try {
    localStorage.setItem(
      SECRETS_KEY,
      JSON.stringify({
        geminiApiKey: secrets?.geminiApiKey || '',
        githubToken: secrets?.githubToken || ''
      })
    );
  } catch {
    // Ignore
  }
}

export async function requestPersistentStorage() {
  const result = { supported: false, persisted: false, estimate: null };
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      result.supported = true;
      let persisted = await navigator.storage.persisted();
      if (!persisted && typeof navigator.storage.persist === 'function') {
        persisted = await navigator.storage.persist();
      }
      result.persisted = Boolean(persisted);
    }
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      result.estimate = await navigator.storage.estimate();
    }
  } catch {
    // Ignore
  }
  return result;
}

export async function loadInitialAppState() {
  const [
    meals,
    weighIns,
    profile,
    settings,
    syncState,
    deletedIds,
    alertState,
    customFoods,
    aiMemory,
    geminiModelCatalog
  ] = await Promise.all([
    getAllMeals(),
    getAllWeighIns(),
    getMeta('profile', null),
    getMeta('settings', null),
    getMeta('syncState', null),
    getMeta('deletedIds', null),
    getMeta('alertState', null),
    getMeta('customFoods', []),
    getMeta('aiMemory', []),
    getMeta('geminiModelCatalog', null)
  ]);

  const mergedProfile = {
    ...DEFAULT_PROFILE,
    ...(profile || {}),
    targetOverrides: { ...(profile?.targetOverrides || {}) },
    dailySupplements: Array.isArray(profile?.dailySupplements) ? profile.dailySupplements : []
  };

  const mergedSettings = {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
    github: {
      ...DEFAULT_SETTINGS.github,
      ...(settings?.github || {})
    },
    localFolderSync: {
      ...DEFAULT_SETTINGS.localFolderSync,
      ...(settings?.localFolderSync || {})
    }
  };

  let settingsMigrated = false;
  if (!mergedSettings.geminiModel || DEPRECATED_GEMINI_MODELS.includes(mergedSettings.geminiModel)) {
    mergedSettings.geminiModel = DEFAULT_GEMINI_MODEL;
    settingsMigrated = true;
  }
  if (typeof mergedSettings.aiMemoryEnabled !== 'boolean') {
    mergedSettings.aiMemoryEnabled = true;
    settingsMigrated = true;
  }
  if (settingsMigrated) {
    setMeta('settings', mergedSettings).catch(() => {});
  }

  const mergedSyncState = {
    status: mergedSettings.github.enabled ? 'idle' : 'local',
    lastSyncedAt: null,
    lastPulledAt: null,
    lastRemoteSha: null,
    lastRolledDateKey: null,
    pendingReason: null,
    lastError: null,
    ...(syncState || {})
  };

  const normalizedDeletedIds = {
    meals: { ...(deletedIds?.meals || {}) },
    weighIns: { ...(deletedIds?.weighIns || {}) },
    customFoods: { ...(deletedIds?.customFoods || {}) },
    aiMemory: { ...(deletedIds?.aiMemory || {}) }
  };

  const normalizedAlertState = {
    read: { ...(alertState?.read || {}) },
    dismissed: { ...(alertState?.dismissed || {}) },
    restored: { ...(alertState?.restored || {}) }
  };

  const normalizedCustomFoods = Array.isArray(customFoods) ? customFoods : [];
  const normalizedAIMemory = Array.isArray(aiMemory) ? aiMemory : [];

  const secrets = readSecrets();
  const mirror = readMirror();

  return {
    meals,
    weighIns,
    profile: mergedProfile,
    settings: mergedSettings,
    secrets,
    syncState: mergedSyncState,
    deletedIds: normalizedDeletedIds,
    alertState: normalizedAlertState,
    customFoods: normalizedCustomFoods,
    aiMemory: normalizedAIMemory,
    geminiModelCatalog: geminiModelCatalog || null,
    mirror
  };
}

export function detectPossibleEviction(state) {
  const dbEmpty = state.meals.length === 0 && state.weighIns.length === 0;
  if (!dbEmpty) return { detected: false };

  const mirror = state.mirror;
  const hasMirrorHistory = Boolean(mirror && (mirror.mealCount > 0 || mirror.weighInCount > 0));
  if (!hasMirrorHistory) return { detected: false };

  const hasCloudConfig = Boolean(state.settings?.github?.ownerRepo && state.secrets?.githubToken);
  return {
    detected: true,
    hasCloudConfig,
    previousMealCount: mirror.mealCount || 0,
    previousWeighInCount: mirror.weighInCount || 0,
    latestMealDate: mirror.latestMealDate || null
  };
}
