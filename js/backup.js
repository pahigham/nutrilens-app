import {
  ALERT_SNOOZE_MS,
  AUTO_SNAPSHOT_DEBOUNCE_MS,
  CLOUD_PULL_POLL_MS,
  CLOUD_PULL_THROTTLE_MS,
  CLOUD_SYNC_DEBOUNCE_MS,
  DEFAULT_PROFILE,
  RETENTION_MAX_SNAPSHOTS,
  SCHEMA_VERSION,
  TOMBSTONE_MAX_AGE_MS
} from './constants.js';
import {
  deleteBackup,
  getAllBackups,
  getMeta,
  putBackup,
  replaceAllMeals,
  replaceAllWeighIns,
  setMeta,
  writeMirror,
  writeSecrets
} from './db.js';
import {
  base64ToUtf8,
  getWeekStartKey,
  sha256Hex,
  toLocalDateKey,
  utf8ToBase64
} from './utils.js';

export function pruneDeletedIds(deletedIds = {}, now = Date.now()) {
  const cutoff = now - TOMBSTONE_MAX_AGE_MS;
  const cleanBucket = (bucket = {}) => {
    const out = {};
    for (const [id, ts] of Object.entries(bucket || {})) {
      const n = Number(ts);
      if (Number.isFinite(n) && n >= cutoff) out[id] = n;
    }
    return out;
  };
  return {
    meals: cleanBucket(deletedIds?.meals),
    weighIns: cleanBucket(deletedIds?.weighIns),
    customFoods: cleanBucket(deletedIds?.customFoods),
    aiMemory: cleanBucket(deletedIds?.aiMemory)
  };
}

export function normalizeAlertState(alertState = {}, now = Date.now()) {
  const cleanMap = (bucket = {}, maxAgeMs = null) => {
    const out = {};
    for (const [id, ts] of Object.entries(bucket || {})) {
      const n = Number(ts);
      if (!Number.isFinite(n) || n <= 0) continue;
      if (maxAgeMs !== null && (now - n) >= maxAgeMs) continue;
      out[id] = n;
    }
    return out;
  };
  return {
    read: cleanMap(alertState?.read),
    dismissed: cleanMap(alertState?.dismissed, ALERT_SNOOZE_MS),
    restored: cleanMap(alertState?.restored, ALERT_SNOOZE_MS)
  };
}

function canonicalAlertJson(norm) {
  const sortBucket = (obj) =>
    Object.fromEntries(Object.entries(obj).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({
    read: sortBucket(norm.read),
    dismissed: sortBucket(norm.dismissed),
    restored: sortBucket(norm.restored)
  });
}

function mergeAlertStates(localRaw = {}, remoteRaw = {}) {
  const local = normalizeAlertState(localRaw);
  const remote = normalizeAlertState(remoteRaw);
  const merged = { read: {}, dismissed: {}, restored: {} };

  const readIds = new Set([...Object.keys(local.read), ...Object.keys(remote.read)]);
  for (const id of readIds) {
    merged.read[id] = Math.max(local.read[id] || 0, remote.read[id] || 0);
  }

  const actionIds = new Set([
    ...Object.keys(local.dismissed),
    ...Object.keys(remote.dismissed),
    ...Object.keys(local.restored),
    ...Object.keys(remote.restored)
  ]);
  for (const id of actionIds) {
    const dTs = Math.max(local.dismissed[id] || 0, remote.dismissed[id] || 0);
    const rTs = Math.max(local.restored[id] || 0, remote.restored[id] || 0);
    if (dTs > rTs && dTs > 0) {
      merged.dismissed[id] = dTs;
    } else if (rTs > 0) {
      merged.restored[id] = rTs;
    }
  }

  const mergedJson = canonicalAlertJson(merged);
  return {
    merged,
    localChanged: canonicalAlertJson(local) !== mergedJson,
    remoteNeedsPush: canonicalAlertJson(remote) !== mergedJson
  };
}

export function buildBackupPayload(state, { includeSecrets = false } = {}) {
  const meals = [...(state.meals || [])].sort((a, b) => a.timestamp - b.timestamp);
  const weighIns = [...(state.weighIns || [])].sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  const dates = meals.map((m) => m.dateKey).filter(Boolean).sort();

  const settingsCopy = JSON.parse(JSON.stringify(state.settings || {}));
  const data = {
    schemaVersion: SCHEMA_VERSION,
    profile: JSON.parse(JSON.stringify(state.profile || {})),
    settings: settingsCopy,
    meals,
    weighIns,
    customFoods: [...(state.customFoods || [])],
    aiMemory: [...(state.aiMemory || [])],
    alertState: normalizeAlertState(state.alertState),
    deletedIds: pruneDeletedIds(state.deletedIds)
  };

  if (includeSecrets) {
    data.secrets = {
      geminiApiKey: state.secrets?.geminiApiKey || '',
      githubToken: state.secrets?.githubToken || ''
    };
  }

  return {
    app: 'NutriLens',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    summary: {
      mealCount: meals.length,
      weighInCount: weighIns.length,
      dateRangeStart: dates.length ? dates[0] : null,
      dateRangeEnd: dates.length ? dates[dates.length - 1] : null
    },
    data
  };
}

export function validateBackupPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Backup file is not a valid JSON object.');
  }
  const data = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  if (!Array.isArray(data.meals)) {
    throw new Error('Backup missing "meals" array.');
  }
  if (!Array.isArray(data.weighIns)) {
    throw new Error('Backup missing "weighIns" array.');
  }
  return {
    app: raw.app || 'NutriLens',
    schemaVersion: raw.schemaVersion || data.schemaVersion || 1,
    exportedAt: raw.exportedAt || new Date().toISOString(),
    summary: raw.summary || {
      mealCount: data.meals.length,
      weighInCount: data.weighIns.length,
      dateRangeStart: null,
      dateRangeEnd: null
    },
    data
  };
}

export async function createLocalSnapshot(state, trigger = 'manual') {
  const includeSecrets = Boolean(state.settings?.includeSecretsInBackups);
  const payload = buildBackupPayload(state, { includeSecrets });
  const dataCanonical = JSON.stringify(payload.data);
  const hash = await sha256Hex(dataCanonical);

  const existing = await getAllBackups();
  if (existing.length > 0 && existing[0].hash === hash && trigger !== 'pre-restore') {
    return { skipped: true, reason: 'duplicate', existing: existing[0] };
  }

  const fullJson = JSON.stringify(payload);
  const now = Date.now();
  const snapshot = {
    id: `bak_${now}_${Math.random().toString(36).slice(2, 7)}`,
    createdAt: now,
    dateKey: toLocalDateKey(now),
    trigger,
    hash,
    mealCount: payload.summary.mealCount,
    weighInCount: payload.summary.weighInCount,
    dateRangeStart: payload.summary.dateRangeStart,
    dateRangeEnd: payload.summary.dateRangeEnd,
    sizeBytes: new Blob([fullJson]).size,
    payload
  };

  await putBackup(snapshot);
  await pruneLocalSnapshots();
  return { skipped: false, snapshot };
}

export async function pruneLocalSnapshots() {
  const all = await getAllBackups(); // newest first
  if (all.length <= 1) return;

  const todayKey = toLocalDateKey();
  const msPerDay = 86400000;
  const now = Date.now();

  const keepIds = new Set();
  const dailyBuckets = new Set();
  const weeklyBuckets = new Set();

  for (const snap of all) {
    const ageDays = (now - snap.createdAt) / msPerDay;
    if (ageDays <= 7) {
      keepIds.add(snap.id);
    } else if (ageDays <= 30) {
      const dk = snap.dateKey || toLocalDateKey(snap.createdAt);
      if (!dailyBuckets.has(dk)) {
        dailyBuckets.add(dk);
        keepIds.add(snap.id);
      }
    } else {
      const wk = getWeekStartKey(snap.dateKey || toLocalDateKey(snap.createdAt));
      if (!weeklyBuckets.has(wk)) {
        weeklyBuckets.add(wk);
        keepIds.add(snap.id);
      }
    }
  }

  // Always keep newest snapshot and enforce max 60 snapshots
  keepIds.add(all[0].id);
  const keptOrdered = all.filter((s) => keepIds.has(s.id));
  if (keptOrdered.length > RETENTION_MAX_SNAPSHOTS) {
    const allowed = new Set(keptOrdered.slice(0, RETENTION_MAX_SNAPSHOTS).map((s) => s.id));
    for (const snap of all) {
      if (!allowed.has(snap.id)) await deleteBackup(snap.id);
    }
  } else {
    for (const snap of all) {
      if (!keepIds.has(snap.id)) await deleteBackup(snap.id);
    }
  }
  void todayKey;
}

export function computeSnapshotDiff(currentState, candidateRaw) {
  const validated = validateBackupPayload(candidateRaw);
  const candData = validated.data;

  const curMeals = new Map((currentState.meals || []).map((m) => [m.id, m]));
  const candMeals = new Map((candData.meals || []).map((m) => [m.id, m]));

  let addedMeals = 0;
  let removedMeals = 0;
  let modifiedMeals = 0;

  for (const [id, m] of candMeals.entries()) {
    if (!curMeals.has(id)) {
      addedMeals++;
    } else {
      const cur = curMeals.get(id);
      if (JSON.stringify(cur) !== JSON.stringify(m)) modifiedMeals++;
    }
  }
  for (const id of curMeals.keys()) {
    if (!candMeals.has(id)) removedMeals++;
  }

  const curDates = (currentState.meals || []).map((m) => m.dateKey).filter(Boolean).sort();
  const candDates = (candData.meals || []).map((m) => m.dateKey).filter(Boolean).sort();

  return {
    currentMealCount: curMeals.size,
    candidateMealCount: candMeals.size,
    mealDelta: candMeals.size - curMeals.size,
    addedMeals,
    removedMeals,
    modifiedMeals,
    currentWeighInCount: (currentState.weighIns || []).length,
    candidateWeighInCount: (candData.weighIns || []).length,
    currentDateRange: curDates.length ? `${curDates[0]} to ${curDates[curDates.length - 1]}` : 'None',
    candidateDateRange: candDates.length ? `${candDates[0]} to ${candDates[candDates.length - 1]}` : 'None',
    profileChanged: JSON.stringify(currentState.profile || {}) !== JSON.stringify(candData.profile || {})
  };
}

export async function restoreFromPayload(rawPayload, currentState) {
  const validated = validateBackupPayload(rawPayload);
  // Always create a pre-restore safety snapshot of current state first
  await createLocalSnapshot(currentState, 'pre-restore');

  const data = validated.data;
  const restoredMeals = data.meals || [];
  const restoredWeighIns = data.weighIns || [];
  const restoredCustomFoods = Array.isArray(data.customFoods) ? data.customFoods : (currentState.customFoods || []);
  const restoredAIMemory = Array.isArray(data.aiMemory) ? data.aiMemory : (currentState.aiMemory || []);
  const restoredAlertState = data.alertState
    ? normalizeAlertState(data.alertState)
    : normalizeAlertState(currentState.alertState);
  const restoredProfile = { ...currentState.profile, ...(data.profile || {}) };
  const restoredDeletedIds = pruneDeletedIds(data.deletedIds || { meals: {}, weighIns: {}, customFoods: {}, aiMemory: {} });
  const restoredSettings = {
    ...currentState.settings,
    ...(data.settings || {}),
    github: {
      ...currentState.settings.github,
      ...(data.settings?.github || {})
    },
    localFolderSync: {
      ...currentState.settings.localFolderSync,
      ...(data.settings?.localFolderSync || {})
    }
  };

  await Promise.all([
    replaceAllMeals(restoredMeals),
    replaceAllWeighIns(restoredWeighIns),
    setMeta('customFoods', restoredCustomFoods),
    setMeta('aiMemory', restoredAIMemory),
    setMeta('alertState', restoredAlertState),
    setMeta('profile', restoredProfile),
    setMeta('settings', restoredSettings),
    setMeta('deletedIds', restoredDeletedIds)
  ]);

  let restoredSecrets = { ...currentState.secrets };
  if (data.secrets && typeof data.secrets === 'object') {
    restoredSecrets = {
      geminiApiKey: data.secrets.geminiApiKey || currentState.secrets.geminiApiKey || '',
      githubToken: data.secrets.githubToken || currentState.secrets.githubToken || ''
    };
    writeSecrets(restoredSecrets);
  }

  writeMirror({
    meals: restoredMeals,
    weighIns: restoredWeighIns,
    settings: restoredSettings
  });

  return {
    meals: restoredMeals,
    weighIns: restoredWeighIns,
    customFoods: restoredCustomFoods,
    aiMemory: restoredAIMemory,
    alertState: restoredAlertState,
    profile: restoredProfile,
    settings: restoredSettings,
    secrets: restoredSecrets,
    deletedIds: restoredDeletedIds
  };
}

function isProfileDifferentFromDefault(profile = {}) {
  const keys = [
    'unitSystem', 'sex', 'age', 'heightCm', 'startingWeightKg',
    'activityLevel', 'weightGoal', 'goalPaceKcal', 'dietaryPattern'
  ];
  for (const k of keys) {
    if (profile[k] !== DEFAULT_PROFILE[k]) return true;
  }
  if (Array.isArray(profile.dailySupplements) && profile.dailySupplements.length > 0) return true;
  return Object.keys(profile.targetOverrides || {}).length > 0;
}

export function mergeAppStates(localState, remotePayloadRaw) {
  const validated = validateBackupPayload(remotePayloadRaw);
  const remoteData = validated.data;

  const localDeleted = pruneDeletedIds(localState.deletedIds);
  const remoteDeleted = pruneDeletedIds(remoteData.deletedIds);
  const mergedDeletedIds = { meals: {}, weighIns: {}, customFoods: {}, aiMemory: {} };

  for (const bucket of ['meals', 'weighIns', 'customFoods', 'aiMemory']) {
    const ids = new Set([
      ...Object.keys(localDeleted[bucket] || {}),
      ...Object.keys(remoteDeleted[bucket] || {})
    ]);
    for (const id of ids) {
      mergedDeletedIds[bucket][id] = Math.max(
        localDeleted[bucket][id] || 0,
        remoteDeleted[bucket][id] || 0
      );
    }
  }

  const mergeCollection = (localArr = [], remoteArr = [], delMap = {}) => {
    const localMap = new Map(localArr.map((item) => [item.id, item]));
    const remoteMap = new Map(remoteArr.map((item) => [item.id, item]));
    const allIds = new Set([...localMap.keys(), ...remoteMap.keys()]);

    const merged = [];
    let pulled = 0;
    let removed = 0;
    let pushed = 0;

    for (const id of allIds) {
      const l = localMap.get(id);
      const r = remoteMap.get(id);
      const lVer = l ? (Number(l.updatedAt) || Number(l.timestamp) || 0) : -1;
      const rVer = r ? (Number(r.updatedAt) || Number(r.timestamp) || 0) : -1;
      const dVer = delMap[id] ?? -1;

      if (dVer >= Math.max(lVer, rVer)) {
        if (l) removed++;
        if (r) pushed++;
        continue;
      }

      if (r && (!l || rVer > lVer)) {
        merged.push(r);
        pulled++;
      } else if (l) {
        merged.push(l);
        if (!r || lVer > rVer) pushed++;
      }
    }

    return { merged, pulled, removed, pushed };
  };

  const mealMerge = mergeCollection(
    localState.meals || [],
    remoteData.meals || [],
    mergedDeletedIds.meals
  );
  mealMerge.merged.sort((a, b) => b.timestamp - a.timestamp);

  const weighMerge = mergeCollection(
    localState.weighIns || [],
    remoteData.weighIns || [],
    mergedDeletedIds.weighIns
  );
  weighMerge.merged.sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const customFoodsMerge = mergeCollection(
    localState.customFoods || [],
    remoteData.customFoods || [],
    mergedDeletedIds.customFoods
  );
  customFoodsMerge.merged.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

  const aiMemoryMerge = mergeCollection(
    localState.aiMemory || [],
    remoteData.aiMemory || [],
    mergedDeletedIds.aiMemory
  );
  aiMemoryMerge.merged.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

  // Profile merge (device-local settings & secrets are intentionally NOT overwritten)
  const localProfile = { ...DEFAULT_PROFILE, ...(localState.profile || {}) };
  const remoteProfile = { ...DEFAULT_PROFILE, ...(remoteData.profile || {}) };
  const lProfVer = Number(localProfile.updatedAt) || 0;
  const rProfVer = Number(remoteProfile.updatedAt) || 0;

  let mergedProfile = localProfile;
  let profilePulled = false;
  let profileNeedsPush = false;

  if (
    rProfVer > lProfVer ||
    (lProfVer === 0 && !isProfileDifferentFromDefault(localProfile) && isProfileDifferentFromDefault(remoteProfile))
  ) {
    mergedProfile = remoteProfile;
    profilePulled = JSON.stringify(localProfile) !== JSON.stringify(remoteProfile);
  } else if (lProfVer > rProfVer || (rProfVer === 0 && isProfileDifferentFromDefault(localProfile) && !isProfileDifferentFromDefault(remoteProfile))) {
    profileNeedsPush = JSON.stringify(localProfile) !== JSON.stringify(remoteProfile);
  }

  const deletedChangedLocally = JSON.stringify(localDeleted) !== JSON.stringify(mergedDeletedIds);
  const deletedNeedsPush = JSON.stringify(remoteDeleted) !== JSON.stringify(mergedDeletedIds);
  const alertMerge = mergeAlertStates(localState.alertState, remoteData.alertState);

  const localChanged =
    mealMerge.pulled > 0 ||
    mealMerge.removed > 0 ||
    weighMerge.pulled > 0 ||
    weighMerge.removed > 0 ||
    customFoodsMerge.pulled > 0 ||
    customFoodsMerge.removed > 0 ||
    aiMemoryMerge.pulled > 0 ||
    aiMemoryMerge.removed > 0 ||
    profilePulled ||
    deletedChangedLocally ||
    alertMerge.localChanged;

  const remoteNeedsPush =
    mealMerge.pushed > 0 ||
    weighMerge.pushed > 0 ||
    customFoodsMerge.pushed > 0 ||
    aiMemoryMerge.pushed > 0 ||
    profileNeedsPush ||
    deletedNeedsPush ||
    alertMerge.remoteNeedsPush;

  return {
    merged: {
      meals: mealMerge.merged,
      weighIns: weighMerge.merged,
      customFoods: customFoodsMerge.merged,
      aiMemory: aiMemoryMerge.merged,
      profile: mergedProfile,
      deletedIds: mergedDeletedIds,
      alertState: alertMerge.merged
    },
    localChanged,
    remoteNeedsPush,
    stats: {
      pulledMeals: mealMerge.pulled,
      removedMeals: mealMerge.removed,
      pulledWeighIns: weighMerge.pulled,
      removedWeighIns: weighMerge.removed,
      pulledCustomFoods: customFoodsMerge.pulled,
      removedCustomFoods: customFoodsMerge.removed,
      pulledAIMemory: aiMemoryMerge.pulled,
      removedAIMemory: aiMemoryMerge.removed,
      alertStatePulled: alertMerge.localChanged,
      profilePulled
    }
  };
}

// ---------- GitHub Contents REST API (Tier 2A) ----------

function parseOwnerRepo(ownerRepo) {
  const parts = String(ownerRepo || '').trim().replace(/^https?:\/\/github\.com\//i, '').split('/').filter(Boolean);
  if (parts.length < 2) return null;
  return { owner: parts[0], repo: parts[1].replace(/\.git$/i, '') };
}

function ghHeaders(token) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json'
  };
}

async function getGitHubFileMeta(config, path) {
  const parsed = parseOwnerRepo(config.ownerRepo);
  if (!parsed) throw new Error('Invalid GitHub repository format. Use owner/repo.');
  const branch = config.branch || 'main';
  const url = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents/${path}?ref=${encodeURIComponent(branch)}&_ts=${Date.now()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: ghHeaders(config.token),
    cache: 'no-store'
  });
  if (res.status === 404) return null;
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub GET failed (${res.status})`);
  }
  return res.json();
}

async function putGitHubFile(config, path, contentString, message) {
  const parsed = parseOwnerRepo(config.ownerRepo);
  if (!parsed) throw new Error('Invalid GitHub repository format. Use owner/repo.');
  const branch = config.branch || 'main';
  const url = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/contents/${path}`;

  const attemptPut = async () => {
    const existing = await getGitHubFileMeta(config, path);
    const body = {
      message,
      content: utf8ToBase64(contentString),
      branch
    };
    if (existing?.sha) body.sha = existing.sha;

    const res = await fetch(url, {
      method: 'PUT',
      headers: ghHeaders(config.token),
      body: JSON.stringify(body),
      cache: 'no-store'
    });
    return res;
  };

  let res = await attemptPut();
  if (res.status === 409) {
    // Retry once on SHA conflict
    res = await attemptPut();
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody.message || `GitHub PUT failed (${res.status})`);
  }
  return res.json();
}

export async function syncToGitHub(state, reason = 'auto-sync') {
  const ownerRepo = state.settings?.github?.ownerRepo;
  const branch = state.settings?.github?.branch || 'main';
  const token = state.secrets?.githubToken;
  if (!ownerRepo || !token) {
    throw new Error('GitHub owner/repo and Personal Access Token are required.');
  }

  const includeSecrets = Boolean(state.settings?.includeSecretsInBackups);
  const payload = buildBackupPayload(state, { includeSecrets });
  const json = JSON.stringify(payload, null, 2);
  const todayKey = toLocalDateKey();
  const stamp = new Date().toISOString();

  const latestPutRes = await putGitHubFile(
    { ownerRepo, branch, token },
    'latest.json',
    json,
    `NutriLens ${reason}: ${payload.summary.mealCount} meals (${stamp})`
  );

  await putGitHubFile(
    { ownerRepo, branch, token },
    `backups/${todayKey}.json`,
    json,
    `NutriLens daily backup ${todayKey}`
  );

  return {
    syncedAt: Date.now(),
    dateKey: todayKey,
    mealCount: payload.summary.mealCount,
    remoteSha: latestPutRes?.content?.sha || null
  };
}

export async function fetchGitHubLatestWithMeta(config) {
  const meta = await getGitHubFileMeta(config, 'latest.json');
  if (!meta) return { exists: false, sha: null, payload: null };
  if (meta.content) {
    return {
      exists: true,
      sha: meta.sha || null,
      payload: JSON.parse(base64ToUtf8(meta.content))
    };
  }
  const payload = await fetchGitHubBackupContent(config, { path: 'latest.json' });
  return {
    exists: true,
    sha: meta.sha || null,
    payload
  };
}

export async function listGitHubBackups(config) {
  const parsed = parseOwnerRepo(config.ownerRepo);
  if (!parsed || !config.token) throw new Error('GitHub owner/repo and token are required.');
  const branch = config.branch || 'main';
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;

  const entries = [];

  const latestMeta = await getGitHubFileMeta(config, 'latest.json');
  if (latestMeta) {
    entries.push({
      id: `gh_latest_${latestMeta.sha}`,
      kind: 'latest',
      label: 'latest.json (Current Cloud Backup)',
      path: 'latest.json',
      sha: latestMeta.sha,
      sizeBytes: latestMeta.size || 0
    });
  }

  // List dated files in backups/
  const dirRes = await fetch(`${baseUrl}/contents/backups?ref=${encodeURIComponent(branch)}`, {
    headers: ghHeaders(config.token),
    cache: 'no-store'
  });
  if (dirRes.ok) {
    const files = await dirRes.json();
    if (Array.isArray(files)) {
      const jsonFiles = files
        .filter((f) => f.type === 'file' && f.name.endsWith('.json'))
        .sort((a, b) => b.name.localeCompare(a.name));
      for (const f of jsonFiles) {
        entries.push({
          id: `gh_file_${f.sha}`,
          kind: 'daily',
          label: `Daily Snapshot (${f.name.replace('.json', '')})`,
          path: f.path,
          sha: f.sha,
          sizeBytes: f.size || 0
        });
      }
    }
  }

  // Also list recent commits on latest.json for point-in-time Git rollback
  const commitsRes = await fetch(
    `${baseUrl}/commits?path=latest.json&sha=${encodeURIComponent(branch)}&per_page=15`,
    { headers: ghHeaders(config.token), cache: 'no-store' }
  );
  if (commitsRes.ok) {
    const commits = await commitsRes.json();
    if (Array.isArray(commits)) {
      for (const c of commits) {
        entries.push({
          id: `gh_commit_${c.sha}`,
          kind: 'commit',
          label: c.commit?.message || 'Git Commit Snapshot',
          path: 'latest.json',
          ref: c.sha,
          committedAt: c.commit?.author?.date || null,
          sizeBytes: null
        });
      }
    }
  }

  return entries;
}

export async function fetchGitHubBackupContent(config, entry) {
  const parsed = parseOwnerRepo(config.ownerRepo);
  if (!parsed || !config.token) throw new Error('GitHub config missing.');
  const ref = entry.ref || config.branch || 'main';
  const baseUrl = `https://api.github.com/repos/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}`;

  const res = await fetch(`${baseUrl}/contents/${entry.path}?ref=${encodeURIComponent(ref)}`, {
    headers: ghHeaders(config.token),
    cache: 'no-store'
  });
  if (!res.ok) {
    throw new Error(`Could not fetch ${entry.path} (${res.status})`);
  }
  const meta = await res.json();

  if (meta.content) {
    return JSON.parse(base64ToUtf8(meta.content));
  }
  // Fallback for files > 1MB using Git Blobs API
  if (meta.sha) {
    const blobRes = await fetch(`${baseUrl}/git/blobs/${meta.sha}`, {
      headers: ghHeaders(config.token),
      cache: 'no-store'
    });
    if (!blobRes.ok) throw new Error(`Failed to fetch large backup blob (${blobRes.status})`);
    const blob = await blobRes.json();
    return JSON.parse(base64ToUtf8(blob.content));
  }
  throw new Error('Backup file content was empty.');
}

// ---------- Desktop Chrome File System Access API (Tier 2B) ----------

export function isFileSystemAccessSupported() {
  return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export async function linkLocalBackupFolder() {
  if (!isFileSystemAccessSupported()) {
    throw new Error('File System Access API is only supported in desktop Chromium browsers.');
  }
  const handle = await window.showDirectoryPicker({
    id: 'nutrilens-backups',
    mode: 'readwrite'
  });
  await setMeta('localFolderHandle', handle);
  return handle;
}

export async function unlinkLocalBackupFolder() {
  await setMeta('localFolderHandle', null);
}

export async function getLocalFolderStatus() {
  if (!isFileSystemAccessSupported()) return { supported: false, linked: false, permission: 'unsupported' };
  const handle = await getMeta('localFolderHandle', null);
  if (!handle) return { supported: true, linked: false, permission: 'none', name: '' };
  try {
    const perm = await handle.queryPermission({ mode: 'readwrite' });
    return { supported: true, linked: true, permission: perm, name: handle.name || 'Linked Folder', handle };
  } catch {
    return { supported: true, linked: false, permission: 'denied', name: '' };
  }
}

export async function writeBackupToLocalFolder(state, { requestPermission = false } = {}) {
  if (!isFileSystemAccessSupported()) return { written: false, reason: 'unsupported' };
  const handle = await getMeta('localFolderHandle', null);
  if (!handle) return { written: false, reason: 'unlinked' };

  let perm = await handle.queryPermission({ mode: 'readwrite' });
  if (perm !== 'granted' && requestPermission) {
    perm = await handle.requestPermission({ mode: 'readwrite' });
  }
  if (perm !== 'granted') {
    return { written: false, reason: 'permission-needed', name: handle.name };
  }

  const includeSecrets = Boolean(state.settings?.includeSecretsInBackups);
  const payload = buildBackupPayload(state, { includeSecrets });
  const json = JSON.stringify(payload, null, 2);

  const writeFile = async (filename) => {
    const fh = await handle.getFileHandle(filename, { create: true });
    const writable = await fh.createWritable();
    await writable.write(json);
    await writable.close();
  };

  const now = new Date();
  const tsStamp = `${toLocalDateKey(now)}_${String(now.getHours()).padStart(2, '0')}-${String(now.getMinutes()).padStart(2, '0')}-${String(now.getSeconds()).padStart(2, '0')}`;
  await writeFile('nutrilens-latest.json');
  await writeFile(`nutrilens-backup-${tsStamp}.json`);

  return { written: true, folderName: handle.name, timestamp: Date.now() };
}

// ---------- Backup Controller (Orchestrator) ----------

export class BackupController {
  constructor({ getState, onSyncStateChanged, onRemoteMerged }) {
    this.getState = getState;
    this.onSyncStateChanged = onSyncStateChanged;
    this.onRemoteMerged = onRemoteMerged;
    this.autoSnapshotTimer = null;
    this.cloudSyncTimer = null;
    this.isDirtyForSnapshot = false;
    this.hasLocalDirty = false;
    this.syncInFlight = false;
    this.retriggerSync = false;
    this.lastCheckMs = 0;
    this.retryTimer = null;
    this.lastSyncFailed = false;

    window.addEventListener('online', () => {
      const state = this.getState();
      if (state.settings?.github?.enabled && state.secrets?.githubToken) {
        this.syncTwoWay({
          reason: 'online-retry',
          pushIfDirty: Boolean(this.hasLocalDirty || state.syncState?.pendingReason)
        });
      }
    });

    window.addEventListener('pageshow', () => {
      this.pullFromCloudIfDue('pageshow', { force: true });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.pullFromCloudIfDue('resume', { force: true });
      } else if (document.visibilityState === 'hidden') {
        this.flushPendingLocalSnapshot();
        this.flushPendingCloudPush();
      }
    });

    window.addEventListener('pagehide', () => {
      this.flushPendingLocalSnapshot();
      this.flushPendingCloudPush();
    });

    window.addEventListener('focus', () => {
      this.pullFromCloudIfDue('focus');
    });

    this.pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        this.pullFromCloudIfDue('poll');
      }
    }, CLOUD_PULL_POLL_MS);
  }

  flushPendingLocalSnapshot() {
    if (!this.isDirtyForSnapshot) return;
    this.isDirtyForSnapshot = false;
    clearTimeout(this.autoSnapshotTimer);
    createLocalSnapshot(this.getState(), 'auto-save').catch(() => {});
  }

  flushPendingCloudPush() {
    if (!this.hasLocalDirty || this.syncInFlight) return;
    const state = this.getState();
    if (
      !state.settings?.github?.enabled ||
      !state.settings?.github?.ownerRepo ||
      !state.secrets?.githubToken ||
      !navigator.onLine
    ) {
      return;
    }
    clearTimeout(this.cloudSyncTimer);
    this.syncTwoWay({ reason: 'background-flush', pushIfDirty: true }).catch(() => {});
  }

  async checkDailyRollover() {
    const state = this.getState();
    const todayKey = toLocalDateKey();
    const backups = await getAllBackups();
    const hasDailyToday = backups.some((b) => b.dateKey === todayKey && b.trigger === 'daily');
    if (!hasDailyToday && (state.meals.length > 0 || state.weighIns.length > 0)) {
      await createLocalSnapshot(state, 'daily');
    }
    if (
      state.settings?.github?.enabled &&
      state.secrets?.githubToken &&
      state.syncState?.lastRolledDateKey !== todayKey &&
      (state.meals.length > 0 || state.weighIns.length > 0)
    ) {
      await this.syncTwoWay({ reason: 'daily-rollover', pushIfDirty: true });
    }
  }

  async pullFromCloudIfDue(reason = 'focus', { force = false } = {}) {
    const state = this.getState();
    if (!state.settings?.github?.enabled || !state.settings?.github?.ownerRepo || !state.secrets?.githubToken) {
      return { ok: false, skipped: true };
    }
    if (!navigator.onLine || this.syncInFlight) return { ok: false, skipped: true };
    if (!force && !this.lastSyncFailed && Date.now() - this.lastCheckMs < CLOUD_PULL_THROTTLE_MS) {
      return { ok: false, throttled: true };
    }
    return this.syncTwoWay({
      reason,
      pushIfDirty: Boolean(this.hasLocalDirty || state.syncState?.pendingReason)
    });
  }

  async onDataMutated(reason = 'edit') {
    const state = this.getState();
    this.isDirtyForSnapshot = true;
    this.hasLocalDirty = true;

    // Tier 1 trigger (1): First data change of each calendar day
    const todayKey = toLocalDateKey();
    const backups = await getAllBackups();
    const hasDailyToday = backups.some((b) => b.dateKey === todayKey && b.trigger === 'daily');
    if (!hasDailyToday) {
      await createLocalSnapshot(state, 'daily');
      this.isDirtyForSnapshot = false;
    }

    // Tier 1 trigger (2): Debounced 10-minute auto-save
    clearTimeout(this.autoSnapshotTimer);
    this.autoSnapshotTimer = setTimeout(async () => {
      if (!this.isDirtyForSnapshot) return;
      this.isDirtyForSnapshot = false;
      await createLocalSnapshot(this.getState(), 'auto-save');
    }, AUTO_SNAPSHOT_DEBOUNCE_MS);

    // Tier 2B: Desktop Chrome auto-folder sync (if linked & permitted)
    if (state.settings?.localFolderSync?.enabled) {
      writeBackupToLocalFolder(state, { requestPermission: false }).catch(() => {});
    }

    // Tier 2A: Debounced 30-second GitHub Two-Way Sync
    if (state.settings?.github?.enabled && state.settings?.github?.ownerRepo && state.secrets?.githubToken) {
      await this.updateSyncState({ status: navigator.onLine ? 'syncing' : 'queued', pendingReason: reason, lastError: null });
      clearTimeout(this.cloudSyncTimer);
      this.cloudSyncTimer = setTimeout(() => {
        this.syncTwoWay({ reason, pushIfDirty: true });
      }, CLOUD_SYNC_DEBOUNCE_MS);
    }
  }

  async updateSyncState(patch) {
    const state = this.getState();
    const next = { ...(state.syncState || {}), ...patch };
    state.syncState = next;
    await setMeta('syncState', next);
    if (this.onSyncStateChanged) this.onSyncStateChanged(next);
  }

  async triggerCloudSyncNow(reason = 'manual', opts = {}) {
    return this.syncTwoWay({
      reason,
      pushIfDirty: true,
      forcePush: Boolean(opts?.forcePush)
    });
  }

  async syncTwoWay({ reason = 'manual', pushIfDirty = true, forcePush = false, isRetry = false } = {}) {
    const state = this.getState();
    const ownerRepo = state.settings?.github?.ownerRepo;
    const branch = state.settings?.github?.branch || 'main';
    const token = state.secrets?.githubToken;

    if (!ownerRepo || !token) {
      await this.updateSyncState({ status: 'local', pendingReason: null });
      return { ok: false, error: 'GitHub not configured' };
    }
    if (!navigator.onLine) {
      if (pushIfDirty || forcePush || state.syncState?.pendingReason) {
        await this.updateSyncState({ status: 'queued', pendingReason: reason, lastError: 'Offline — queued' });
      }
      return { ok: false, queued: true };
    }
    if (this.syncInFlight) {
      if (pushIfDirty || forcePush) this.retriggerSync = true;
      return { ok: false, busy: true };
    }

    clearTimeout(this.retryTimer);
    this.syncInFlight = true;
    this.lastCheckMs = Date.now();
    await this.updateSyncState({ status: 'syncing', lastError: null });

    try {
      const ghConfig = { ownerRepo, branch, token };
      const remoteMeta = await getGitHubFileMeta(ghConfig, 'latest.json');
      const hasPendingLocal = Boolean(pushIfDirty || this.hasLocalDirty || state.syncState?.pendingReason);

      // Fast path: remote SHA unchanged and no local changes waiting to push
      if (
        !forcePush &&
        !hasPendingLocal &&
        remoteMeta?.sha &&
        remoteMeta.sha === state.syncState?.lastRemoteSha
      ) {
        const now = Date.now();
        this.lastSyncFailed = false;
        await this.updateSyncState({
          status: 'synced',
          lastSyncedAt: now,
          lastPulledAt: now,
          lastError: null
        });
        return { ok: true, upToDate: true, pulled: false, pushed: false };
      }

      let stats = { pulledMeals: 0, removedMeals: 0, pulledWeighIns: 0, removedWeighIns: 0, profilePulled: false };
      let shouldPush = false;
      const todayKey = toLocalDateKey();

      if (remoteMeta && !forcePush) {
        let remotePayload;
        if (remoteMeta.content) {
          remotePayload = JSON.parse(base64ToUtf8(remoteMeta.content));
        } else {
          remotePayload = await fetchGitHubBackupContent(ghConfig, { path: 'latest.json' });
        }

        const mergeRes = mergeAppStates(state, remotePayload);
        stats = mergeRes.stats;

        if (mergeRes.localChanged) {
          if (mergeRes.stats.removedMeals > 0) {
            await createLocalSnapshot(state, 'pre-restore');
          }
          await Promise.all([
            replaceAllMeals(mergeRes.merged.meals),
            replaceAllWeighIns(mergeRes.merged.weighIns),
            setMeta('customFoods', mergeRes.merged.customFoods),
            setMeta('aiMemory', mergeRes.merged.aiMemory),
            setMeta('alertState', mergeRes.merged.alertState),
            setMeta('profile', mergeRes.merged.profile),
            setMeta('deletedIds', mergeRes.merged.deletedIds)
          ]);
          state.meals = mergeRes.merged.meals;
          state.weighIns = mergeRes.merged.weighIns;
          state.customFoods = mergeRes.merged.customFoods;
          state.aiMemory = mergeRes.merged.aiMemory;
          state.alertState = mergeRes.merged.alertState;
          state.profile = mergeRes.merged.profile;
          state.deletedIds = mergeRes.merged.deletedIds;
          writeMirror(state);
          if (this.onRemoteMerged) this.onRemoteMerged(stats);
        }

        shouldPush =
          mergeRes.remoteNeedsPush ||
          (hasPendingLocal && state.syncState?.lastRolledDateKey !== todayKey);
      } else {
        // Repo has no latest.json yet, or explicit forcePush after restoring an older snapshot
        shouldPush = forcePush || hasPendingLocal || state.meals.length > 0 || state.weighIns.length > 0;
      }

      let finalSha = remoteMeta?.sha || state.syncState?.lastRemoteSha || null;
      let rolledDate = state.syncState?.lastRolledDateKey || null;

      if (shouldPush) {
        const pushRes = await syncToGitHub(this.getState(), reason);
        finalSha = pushRes.remoteSha || finalSha;
        rolledDate = pushRes.dateKey;
      }

      this.hasLocalDirty = false;
      this.lastSyncFailed = false;
      const now = Date.now();
      await this.updateSyncState({
        status: 'synced',
        lastSyncedAt: now,
        lastPulledAt: now,
        lastRemoteSha: finalSha,
        lastRolledDateKey: rolledDate,
        pendingReason: null,
        lastError: null
      });

      const pulledAny =
        stats.pulledMeals > 0 ||
        stats.removedMeals > 0 ||
        stats.pulledWeighIns > 0 ||
        stats.removedWeighIns > 0 ||
        stats.pulledCustomFoods > 0 ||
        stats.removedCustomFoods > 0 ||
        stats.pulledAIMemory > 0 ||
        stats.removedAIMemory > 0 ||
        stats.alertStatePulled ||
        stats.profilePulled;

      return { ok: true, pulled: pulledAny, pushed: shouldPush, stats };
    } catch (err) {
      this.lastSyncFailed = true;
      const isOffline = !navigator.onLine || /network|failed to fetch/i.test(err.message || '');
      await this.updateSyncState({
        status: isOffline ? 'queued' : 'error',
        pendingReason: isOffline ? reason : (state.syncState?.pendingReason || null),
        lastError: err.message || 'Sync failed'
      });
      if (!isRetry && navigator.onLine && ['startup', 'resume', 'pageshow', 'focus'].includes(reason)) {
        clearTimeout(this.retryTimer);
        this.retryTimer = setTimeout(() => {
          this.syncTwoWay({ reason, pushIfDirty, forcePush, isRetry: true });
        }, 2500);
      }
      return { ok: false, error: err.message };
    } finally {
      this.syncInFlight = false;
      if (this.retriggerSync) {
        this.retriggerSync = false;
        setTimeout(() => {
          this.syncTwoWay({ reason: 'followup', pushIfDirty: true });
        }, 250);
      }
    }
  }
}
