import {
  BackupController,
  createLocalSnapshot,
  fetchGitHubBackupContent,
  restoreFromPayload
} from './backup.js';
import { ALERT_SNOOZE_MS, MODEL_CATALOG_TTL_MS } from './constants.js';
import {
  deleteMeal,
  deleteWeighIn,
  detectPossibleEviction,
  loadInitialAppState,
  putMeal,
  putWeighIn,
  replaceAllMeals,
  replaceAllWeighIns,
  requestPersistentStorage,
  setMeta,
  writeMirror,
  writeSecrets
} from './db.js';
import { buildDemoDataset } from './demoData.js';
import { SUPPLEMENT_PRESETS } from './foods.js';
import { fetchAvailableGeminiModels } from './gemini.js';
import { evaluateNutritionalFlags, getAlertId, isAlertSnoozed } from './nutrition.js';
import {
  escapeHtml,
  formatRelativeTime,
  generateId,
  kgToLbs,
  lbsToKg,
  normalizeNutrients,
  roundTo,
  toLocalDateKey
} from './utils.js';
import { AlertsView } from './views/alertsView.js';
import { LogMealView } from './views/logMealView.js';
import { SettingsView } from './views/settingsView.js';
import { TodayView } from './views/todayView.js';
import { TrendsView } from './views/trendsView.js';

const VIEW_TITLES = {
  log: 'Log Meal',
  today: 'Today',
  trends: 'Trends',
  alerts: 'Alerts',
  settings: 'Settings'
};

class NutriLensApp {
  constructor() {
    this.state = null;
    this.activeView = 'today';
    this.storageInfo = { supported: false, persisted: false, estimate: null };
    this.views = {};
    this.backupController = null;
  }

  async init() {
    this.checkSecureContext();
    this.registerServiceWorker();

    this.storageInfo = await requestPersistentStorage();
    this.state = await loadInitialAppState();
    this.applyTheme(this.state.settings.theme);

    this.backupController = new BackupController({
      getState: () => this.state,
      onSyncStateChanged: () => this.updateSyncPill(),
      onRemoteMerged: (stats) => this.handleRemoteMerged(stats)
    });

    const ctx = {
      getState: () => this.state,
      getStorageInfo: () => this.storageInfo,
      navigate: (viewName) => this.navigate(viewName),
      openLogMeal: () => this.openLogMeal(),
      toast: (msg, kind = 'info') => this.showToast(msg, kind),
      openModal: (html) => this.openModal(html),
      closeModal: () => this.closeModal(),
      openWeighInModal: () => this.openWeighInModal(),
      openSupplementsModal: () => this.openSupplementsModal(),
      saveMeal: (meal) => this.saveMeal(meal),
      editMeal: (meal) => this.editMeal(meal),
      removeMeal: (id) => this.removeMeal(id),
      removeWeighIn: (id) => this.removeWeighIn(id),
      updateProfile: (patch) => this.updateProfile(patch),
      updateSettings: (patch) => this.updateSettings(patch),
      setTheme: (theme) => this.setTheme(theme),
      saveAISettings: (cfg) => this.saveAISettings(cfg),
      refreshGeminiModels: (opts) => this.refreshGeminiModels(opts),
      saveAIMemoryNote: (note, opts) => this.saveAIMemoryNote(note, opts),
      removeAIMemoryNote: (id) => this.removeAIMemoryNote(id),
      saveGitHubConfig: (cfg, opts) => this.saveGitHubConfig(cfg, opts),
      syncGitHubNow: () => this.backupController.triggerCloudSyncNow('manual'),
      backupAndSyncNow: () => this.backupAndSyncNow(),
      restoreBackup: (payload) => this.restoreBackup(payload),
      loadDemoDataset: () => this.loadDemoDataset(),
      clearAllData: () => this.clearAllData(),
      saveCustomFood: (food) => this.saveCustomFood(food),
      removeCustomFood: (id, opts) => this.removeCustomFood(id, opts),
      markAlertRead: (id) => this.markAlertRead(id),
      markAllAlertsRead: (ids) => this.markAllAlertsRead(ids),
      dismissAlert: (id) => this.dismissAlert(id),
      dismissAllAlerts: (ids) => this.dismissAllAlerts(ids),
      restoreAlert: (id) => this.restoreAlert(id),
      restoreAllAlerts: () => this.restoreAllAlerts()
    };

    this.views = {
      log: new LogMealView(document.getElementById('view-log'), ctx),
      today: new TodayView(document.getElementById('view-today'), ctx),
      trends: new TrendsView(document.getElementById('view-trends'), ctx),
      alerts: new AlertsView(document.getElementById('view-alerts'), ctx),
      settings: new SettingsView(document.getElementById('view-settings'), ctx)
    };

    this.bindShellEvents();
    this.updateSyncPill();
    this.updateAlertBadge();
    this.navigate('today');

    if (this.state.secrets?.geminiApiKey && navigator.onLine) {
      this.refreshGeminiModels({ silent: true }).catch(() => {});
    }

    if (
      this.state.settings?.github?.enabled &&
      this.state.settings?.github?.ownerRepo &&
      this.state.secrets?.githubToken &&
      navigator.onLine
    ) {
      await this.backupController.syncTwoWay({
        reason: 'startup',
        pushIfDirty: Boolean(this.state.syncState?.pendingReason)
      });
    }
    this.checkEvictionRecovery();
    await this.backupController.checkDailyRollover();
    setInterval(() => this.updateSyncPill(), 30000);
  }

  handleRemoteMerged(stats = {}) {
    document.getElementById('recovery-banner')?.classList.add('hidden');
    this.updateAlertBadge();
    this.updateSyncPill();

    // Avoid interrupting an active meal capture or review edit in Log Meal
    const inActiveLogFlow =
      this.activeView === 'log' &&
      Boolean(this.views.log?.reviewDraft || this.views.log?.media?.isRecording);
    if (!inActiveLogFlow) {
      this.views[this.activeView].render();
    }

    const parts = [];
    if (stats.pulledMeals) parts.push(`${stats.pulledMeals} meal(s)`);
    if (stats.removedMeals) parts.push(`${stats.removedMeals} deleted`);
    if (stats.pulledWeighIns) parts.push(`${stats.pulledWeighIns} weigh-in(s)`);
    if (stats.pulledCustomFoods) parts.push(`${stats.pulledCustomFoods} saved food(s)`);
    if (stats.pulledAIMemory) parts.push(`${stats.pulledAIMemory} AI note(s)`);
    if (stats.profilePulled) parts.push('profile');
    if (stats.alertStatePulled && parts.length === 0) parts.push('alerts');
    if (parts.length > 0) {
      this.showToast(`Synced from GitHub: ${parts.join(', ')}`, 'success');
    }
  }

  checkSecureContext() {
    if (window.isSecureContext === false) {
      document.getElementById('secure-context-banner')?.classList.remove('hidden');
    }
  }

  registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      const inActiveLogFlow =
        this.activeView === 'log' &&
        Boolean(this.views.log?.reviewDraft || this.views.log?.media?.isRecording);
      if (inActiveLogFlow) return;
      reloading = true;
      window.location.reload();
    });
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {});
  }

  applyTheme(mode = 'system') {
    let resolved = mode;
    if (mode === 'system') {
      resolved = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', resolved);
    const sun = document.getElementById('theme-icon-sun');
    const moon = document.getElementById('theme-icon-moon');
    if (sun && moon) {
      sun.classList.toggle('hidden', resolved !== 'dark');
      moon.classList.toggle('hidden', resolved === 'dark');
    }
    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) metaTheme.setAttribute('content', resolved === 'dark' ? '#0b1218' : '#0f766e');
  }

  async setTheme(mode) {
    await this.updateSettings({ theme: mode });
    this.applyTheme(mode);
    if (this.activeView === 'trends') this.views.trends.render();
  }

  bindShellEvents() {
    document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-view');
        this.navigate(target);
      });
    });

    document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      this.setTheme(current === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('sync-status-pill')?.addEventListener('click', () => {
      const ghReady = Boolean(
        this.state?.settings?.github?.enabled &&
        this.state?.settings?.github?.ownerRepo &&
        this.state?.secrets?.githubToken
      );
      if (ghReady) {
        this.backupController.syncTwoWay({
          reason: 'pill-tap',
          pushIfDirty: Boolean(this.backupController.hasLocalDirty || this.state.syncState?.pendingReason)
        });
      } else {
        this.navigate('settings');
      }
    });

    document.getElementById('modal-root')?.addEventListener('click', (e) => {
      if (e.target.id === 'modal-root' || e.target.closest('[data-close-modal]')) {
        this.closeModal();
      }
    });
  }

  navigate(viewName) {
    if (!this.views[viewName]) return;
    if (this.activeView === 'log' && viewName !== 'log') {
      this.views.log.onDeactivate();
      if (this.views.log.editingMealId) {
        this.views.log.resetDraft({ skipRender: true });
      }
    }
    this.activeView = viewName;

    document.getElementById('header-view-title').textContent = VIEW_TITLES[viewName] || 'NutriLens';

    for (const [key, view] of Object.entries(this.views)) {
      const el = view.container;
      el.classList.toggle('hidden', key !== viewName);
    }

    const navKey = viewName === 'log' ? 'today' : viewName;
    document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
      const isAct = btn.getAttribute('data-view') === navKey;
      btn.classList.toggle('active', isAct);
      if (isAct) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    this.views[viewName].render();
    document.getElementById('app-main')?.scrollTo({ top: 0 });
  }

  updateSyncPill() {
    const pill = document.getElementById('sync-status-pill');
    const txt = document.getElementById('sync-status-text');
    if (!pill || !txt || !this.state) return;

    const ghEnabled = Boolean(this.state.settings?.github?.enabled && this.state.secrets?.githubToken);
    const sync = this.state.syncState || {};

    pill.className = 'sync-pill';
    if (!ghEnabled) {
      pill.classList.add('sync-pill-local');
      txt.textContent = 'Data saved locally';
      return;
    }

    if (sync.status === 'syncing') {
      pill.classList.add('sync-pill-syncing');
      txt.textContent = 'Syncing data…';
    } else if (sync.status === 'queued' || !navigator.onLine) {
      pill.classList.add('sync-pill-queued');
      txt.textContent = 'Offline — queued';
    } else if (sync.status === 'error') {
      pill.classList.add('sync-pill-error');
      txt.textContent = 'Data sync error';
    } else if (sync.lastSyncedAt) {
      pill.classList.add('sync-pill-synced');
      txt.textContent = `Data synced • ${formatRelativeTime(sync.lastSyncedAt)}`;
    } else {
      pill.classList.add('sync-pill-local');
      txt.textContent = 'Cloud sync ready';
    }
  }

  ensureAlertState() {
    if (!this.state.alertState) {
      this.state.alertState = { read: {}, dismissed: {}, restored: {} };
    } else {
      this.state.alertState.read = this.state.alertState.read || {};
      this.state.alertState.dismissed = this.state.alertState.dismissed || {};
      this.state.alertState.restored = this.state.alertState.restored || {};
    }
    return this.state.alertState;
  }

  pruneResolvedAlerts(activeIdSet) {
    const alertState = this.ensureAlertState();
    const now = Date.now();
    let changed = false;
    for (const id of Object.keys(alertState.dismissed)) {
      const dTs = Number(alertState.dismissed[id]) || 0;
      if (!activeIdSet.has(id)) {
        delete alertState.dismissed[id];
        alertState.restored[id] = now;
        changed = true;
      } else if ((now - dTs) >= ALERT_SNOOZE_MS) {
        delete alertState.dismissed[id];
        if ((Number(alertState.read[id]) || 0) <= dTs) {
          delete alertState.read[id];
        }
        changed = true;
      }
    }
    for (const id of Object.keys(alertState.read)) {
      if (!activeIdSet.has(id)) {
        delete alertState.read[id];
        changed = true;
      }
    }
    for (const id of Object.keys(alertState.restored)) {
      const rTs = Number(alertState.restored[id]) || 0;
      if (!rTs || (now - rTs) >= ALERT_SNOOZE_MS) {
        delete alertState.restored[id];
        changed = true;
      }
    }
    if (changed) {
      setMeta('alertState', alertState).catch(() => {});
    }
  }

  updateAlertBadge() {
    const badge = document.getElementById('nav-alerts-badge');
    if (!badge || !this.state) return;
    const { deficiencies, excesses, meta } = evaluateNutritionalFlags(this.state.meals, this.state.profile, this.state.weighIns);
    if (!meta.enoughData) {
      badge.textContent = '0';
      badge.classList.add('hidden');
      return;
    }
    const alertState = this.ensureAlertState();
    const activeIds = [
      ...excesses.map((ex) => getAlertId('excess', ex.key)),
      ...deficiencies.map((def) => getAlertId('deficiency', def.key))
    ];
    this.pruneResolvedAlerts(new Set(activeIds));
    const unreadCount = activeIds.filter(
      (id) => !alertState.read[id] && !isAlertSnoozed(alertState.dismissed, id)
    ).length;
    badge.textContent = String(unreadCount);
    badge.classList.toggle('hidden', unreadCount === 0);
  }

  async markAlertRead(id) {
    if (!id) return;
    const alertState = this.ensureAlertState();
    alertState.read[id] = Date.now();
    await setMeta('alertState', alertState);
    this.refreshMirrorAndNotify('alert-update');
  }

  async markAllAlertsRead(ids = []) {
    const alertState = this.ensureAlertState();
    const now = Date.now();
    for (const id of ids) {
      alertState.read[id] = now;
    }
    await setMeta('alertState', alertState);
    this.showToast('All alerts marked as read.', 'success');
    this.refreshMirrorAndNotify('alert-update');
  }

  async dismissAlert(id) {
    if (!id) return;
    const alertState = this.ensureAlertState();
    const now = Date.now();
    alertState.dismissed[id] = now;
    alertState.read[id] = now;
    delete alertState.restored[id];
    await setMeta('alertState', alertState);
    this.showToast('Alert snoozed for 7 days.');
    this.refreshMirrorAndNotify('alert-update');
  }

  async dismissAllAlerts(ids = []) {
    const alertState = this.ensureAlertState();
    const now = Date.now();
    for (const id of ids) {
      alertState.dismissed[id] = now;
      alertState.read[id] = now;
      delete alertState.restored[id];
    }
    await setMeta('alertState', alertState);
    this.showToast('All active alerts snoozed for 7 days.');
    this.refreshMirrorAndNotify('alert-update');
  }

  async restoreAlert(id) {
    if (!id) return;
    const alertState = this.ensureAlertState();
    delete alertState.dismissed[id];
    alertState.restored[id] = Date.now();
    await setMeta('alertState', alertState);
    this.showToast('Alert restored.');
    this.refreshMirrorAndNotify('alert-update');
  }

  async restoreAllAlerts() {
    const alertState = this.ensureAlertState();
    const now = Date.now();
    for (const id of Object.keys(alertState.dismissed)) {
      alertState.restored[id] = now;
    }
    alertState.dismissed = {};
    await setMeta('alertState', alertState);
    this.showToast('Dismissed alerts restored.', 'success');
    this.refreshMirrorAndNotify('alert-update');
  }

  refreshMirrorAndNotify(reason) {
    writeMirror(this.state);
    this.updateAlertBadge();
    this.updateSyncPill();
    this.backupController.onDataMutated(reason);
  }

  async saveMeal(meal) {
    const stamped = { ...meal, updatedAt: Date.now() };
    await putMeal(stamped);
    const idx = this.state.meals.findIndex((m) => m.id === stamped.id);
    if (idx >= 0) this.state.meals[idx] = stamped;
    else this.state.meals.unshift(stamped);
    this.state.meals.sort((a, b) => b.timestamp - a.timestamp);

    this.showToast(`Saved "${stamped.mealName}"`, 'success');
    this.refreshMirrorAndNotify('meal-save');
  }

  openLogMeal() {
    if (this.views.log?.editingMealId || this.views.log?.reviewDraft) {
      this.views.log.resetDraft({ skipRender: true });
    }
    this.navigate('log');
  }

  editMeal(meal) {
    this.views.log.loadMealForEdit(meal);
    this.navigate('log');
  }

  async removeMeal(id) {
    await deleteMeal(id);
    this.state.meals = this.state.meals.filter((m) => m.id !== id);
    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {} };
    this.state.deletedIds.meals[id] = Date.now();
    await setMeta('deletedIds', this.state.deletedIds);
    this.showToast('Meal deleted.');
    this.refreshMirrorAndNotify('meal-delete');
    this.views[this.activeView].render();
  }

  async removeWeighIn(id) {
    await deleteWeighIn(id);
    this.state.weighIns = this.state.weighIns.filter((w) => w.id !== id);
    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {} };
    this.state.deletedIds.weighIns[id] = Date.now();
    await setMeta('deletedIds', this.state.deletedIds);
    this.showToast('Weigh-in deleted.');
    this.refreshMirrorAndNotify('weighin-delete');
    this.views[this.activeView].render();
  }

  async saveCustomFood(food) {
    this.state.customFoods = Array.isArray(this.state.customFoods) ? this.state.customFoods : [];
    const existingIdx = food.id ? this.state.customFoods.findIndex((f) => f.id === food.id) : -1;
    const isUpdating = existingIdx >= 0 || Boolean(food.isOverride);
    const item = {
      id: food.id || generateId('food'),
      name: String(food.name || 'Custom Food').trim(),
      icon: String(food.icon || '').trim(),
      category: food.category || 'snacks',
      portionDescription: String(food.portionDescription || '1 serving').trim(),
      estimatedGrams: Number(food.estimatedGrams) || 0,
      aliases: Array.isArray(food.aliases) ? food.aliases : [],
      nutrients: normalizeNutrients(food.nutrients),
      custom: !food.isOverride,
      isOverride: Boolean(food.isOverride),
      updatedAt: Date.now()
    };
    if (existingIdx >= 0) this.state.customFoods[existingIdx] = item;
    else this.state.customFoods.unshift(item);

    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {}, customFoods: {} };
    this.state.deletedIds.customFoods = this.state.deletedIds.customFoods || {};
    delete this.state.deletedIds.customFoods[item.id];

    await Promise.all([
      setMeta('customFoods', this.state.customFoods),
      setMeta('deletedIds', this.state.deletedIds)
    ]);
    this.showToast(
      isUpdating ? `Updated "${item.name}" in Quick Foods.` : `Saved "${item.name}" to Quick Foods.`,
      'success'
    );
    this.refreshMirrorAndNotify('custom-food-save');
    return item;
  }

  async removeCustomFood(id, { isReset = false } = {}) {
    if (!id) return;
    this.state.customFoods = (this.state.customFoods || []).filter((f) => f.id !== id);
    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {}, customFoods: {} };
    this.state.deletedIds.customFoods = this.state.deletedIds.customFoods || {};
    this.state.deletedIds.customFoods[id] = Date.now();
    await Promise.all([
      setMeta('customFoods', this.state.customFoods),
      setMeta('deletedIds', this.state.deletedIds)
    ]);
    this.showToast(isReset ? 'Reset Quick Food to default values.' : 'Removed from Quick Foods.');
    this.refreshMirrorAndNotify('custom-food-delete');
  }

  async updateProfile(patch) {
    this.state.profile = { ...this.state.profile, ...patch, updatedAt: Date.now() };
    await setMeta('profile', this.state.profile);
    this.showToast('Profile & daily targets saved.', 'success');
    this.refreshMirrorAndNotify('profile-update');
  }

  async updateSettings(patch) {
    this.state.settings = { ...this.state.settings, ...patch };
    await setMeta('settings', this.state.settings);
    writeMirror(this.state);
    this.updateSyncPill();
  }

  async saveAISettings({ apiKey, geminiModel, customGeminiModel, aiMemoryEnabled }) {
    const prevKey = this.state.secrets?.geminiApiKey || '';
    this.state.secrets.geminiApiKey = apiKey;
    writeSecrets(this.state.secrets);
    const patch = { geminiModel, customGeminiModel };
    if (typeof aiMemoryEnabled === 'boolean') {
      patch.aiMemoryEnabled = aiMemoryEnabled;
    }
    await this.updateSettings(patch);
    this.showToast('AI settings saved locally.', 'success');
    if (
      apiKey &&
      navigator.onLine &&
      (apiKey !== prevKey || !this.state.geminiModelCatalog?.models?.length)
    ) {
      this.refreshGeminiModels({ force: true, silent: true, apiKeyOverride: apiKey }).catch(() => {});
    }
  }

  async refreshGeminiModels({ force = false, silent = false, apiKeyOverride = null } = {}) {
    const apiKey = String(apiKeyOverride ?? this.state.secrets?.geminiApiKey ?? '').trim();
    if (!apiKey) {
      if (!silent) this.showToast('Enter a Gemini API key first.', 'warning');
      return { ok: false, skipped: true };
    }
    if (!navigator.onLine) {
      if (!silent) this.showToast('Offline — cannot refresh Gemini model list.', 'warning');
      return { ok: false, skipped: true };
    }
    const existing = this.state.geminiModelCatalog;
    if (
      !force &&
      existing?.fetchedAt &&
      Date.now() - existing.fetchedAt < MODEL_CATALOG_TTL_MS &&
      Array.isArray(existing.models) &&
      existing.models.length > 0
    ) {
      return { ok: true, cached: true };
    }
    try {
      const catalog = await fetchAvailableGeminiModels(apiKey);
      if (catalog.models.length > 0) {
        this.state.geminiModelCatalog = catalog;
        await setMeta('geminiModelCatalog', catalog);
      }
      if (this.activeView === 'settings') {
        this.views.settings.render();
      }
      if (!silent) {
        this.showToast(`Refreshed ${catalog.models.length} available Gemini model(s).`, 'success');
      }
      return { ok: true, count: catalog.models.length };
    } catch (err) {
      if (!silent) {
        this.showToast(err.message || 'Could not refresh Gemini models.', 'error');
      }
      return { ok: false, error: err.message };
    }
  }

  async saveAIMemoryNote(note, { silent = false } = {}) {
    const foodName = String(note?.foodName || '').trim();
    const noteText = String(note?.note || '').trim();
    if (!foodName || !noteText) return null;
    const referencePortion = String(note?.referencePortion || '1 serving').trim();

    this.state.aiMemory = Array.isArray(this.state.aiMemory) ? this.state.aiMemory : [];
    const normName = foodName.toLowerCase();
    const existingIdx = this.state.aiMemory.findIndex(
      (m) => (note.id && m.id === note.id) || String(m.foodName || '').trim().toLowerCase() === normName
    );
    const entry = {
      id: existingIdx >= 0 ? this.state.aiMemory[existingIdx].id : (note.id || generateId('mem')),
      foodName,
      referencePortion,
      note: noteText,
      source: note.source || 'manual',
      updatedAt: Date.now()
    };
    if (existingIdx >= 0) this.state.aiMemory[existingIdx] = entry;
    else this.state.aiMemory.unshift(entry);
    this.state.aiMemory.sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));

    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {}, customFoods: {}, aiMemory: {} };
    this.state.deletedIds.aiMemory = this.state.deletedIds.aiMemory || {};
    delete this.state.deletedIds.aiMemory[entry.id];

    await Promise.all([
      setMeta('aiMemory', this.state.aiMemory),
      setMeta('deletedIds', this.state.deletedIds)
    ]);
    if (!silent) {
      this.showToast(`Saved AI memory for "${entry.foodName}".`, 'success');
    }
    this.refreshMirrorAndNotify('ai-memory-save');
    return entry;
  }

  async removeAIMemoryNote(id) {
    if (!id) return;
    this.state.aiMemory = (this.state.aiMemory || []).filter((m) => m.id !== id);
    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {}, customFoods: {}, aiMemory: {} };
    this.state.deletedIds.aiMemory = this.state.deletedIds.aiMemory || {};
    this.state.deletedIds.aiMemory[id] = Date.now();
    await Promise.all([
      setMeta('aiMemory', this.state.aiMemory),
      setMeta('deletedIds', this.state.deletedIds)
    ]);
    this.showToast('Removed AI memory note.');
    this.refreshMirrorAndNotify('ai-memory-delete');
  }

  async saveGitHubConfig({ ownerRepo, branch, githubToken, enabled }, { silent = false } = {}) {
    this.state.secrets.githubToken = githubToken;
    writeSecrets(this.state.secrets);
    await this.updateSettings({
      github: { ownerRepo, branch, enabled }
    });
    if (!silent) {
      this.showToast('GitHub two-way sync configuration saved.', 'success');
      if (enabled && ownerRepo && githubToken && navigator.onLine) {
        await this.backupController.syncTwoWay({ reason: 'config-connect', pushIfDirty: false });
      }
    }
  }

  async backupAndSyncNow() {
    const localRes = await createLocalSnapshot(this.state, 'manual');
    const ghConfigured = Boolean(
      this.state.settings?.github?.ownerRepo && this.state.secrets?.githubToken
    );
    let cloudRes = null;
    if (ghConfigured) {
      cloudRes = await this.backupController.triggerCloudSyncNow('manual');
    }
    return {
      localSkipped: Boolean(localRes?.skipped),
      ghConfigured,
      cloudRes
    };
  }

  async restoreBackup(rawPayload) {
    const restored = await restoreFromPayload(rawPayload, this.state);
    this.state.meals = restored.meals;
    this.state.weighIns = restored.weighIns;
    this.state.customFoods = restored.customFoods || [];
    this.state.aiMemory = restored.aiMemory || [];
    this.state.alertState = restored.alertState || { read: {}, dismissed: {}, restored: {} };
    this.state.profile = restored.profile;
    this.state.settings = restored.settings;
    this.state.secrets = restored.secrets;
    this.state.deletedIds = restored.deletedIds || { meals: {}, weighIns: {}, customFoods: {}, aiMemory: {} };
    this.applyTheme(this.state.settings.theme);
    this.updateAlertBadge();
    this.updateSyncPill();
    this.showToast(`Restored ${restored.meals.length} meals & ${restored.weighIns.length} weigh-ins.`, 'success');
    if (this.state.settings?.github?.enabled && this.state.secrets?.githubToken && navigator.onLine) {
      await this.backupController.triggerCloudSyncNow('restore-push', { forcePush: true });
    }
  }

  async loadDemoDataset() {
    if (this.state.meals.length > 0 || this.state.weighIns.length > 0) {
      await createLocalSnapshot(this.state, 'pre-restore');
    }
    const demo = buildDemoDataset(this.state.profile.startingWeightKg);
    const now = Date.now();
    demo.meals = demo.meals.map((m) => ({ ...m, updatedAt: m.updatedAt || now }));
    demo.weighIns = demo.weighIns.map((w) => ({ ...w, updatedAt: w.updatedAt || now }));
    this.state.alertState = { read: {}, dismissed: {}, restored: {} };
    await Promise.all([
      replaceAllMeals(demo.meals),
      replaceAllWeighIns(demo.weighIns),
      setMeta('alertState', this.state.alertState)
    ]);
    this.state.meals = demo.meals;
    this.state.weighIns = demo.weighIns;
    this.showToast(`Loaded ${demo.meals.length} sample meals across 10 days.`, 'success');
    this.refreshMirrorAndNotify('demo-load');
  }

  async clearAllData() {
    await createLocalSnapshot(this.state, 'pre-restore');
    const now = Date.now();
    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {} };
    for (const m of this.state.meals) this.state.deletedIds.meals[m.id] = now;
    for (const w of this.state.weighIns) this.state.deletedIds.weighIns[w.id] = now;
    this.state.alertState = { read: {}, dismissed: {}, restored: {} };
    await Promise.all([
      replaceAllMeals([]),
      replaceAllWeighIns([]),
      setMeta('deletedIds', this.state.deletedIds),
      setMeta('alertState', this.state.alertState)
    ]);
    this.state.meals = [];
    this.state.weighIns = [];
    this.showToast('All meals and weigh-ins cleared (pre-restore snapshot saved).');
    this.refreshMirrorAndNotify('clear-all');
  }

  checkEvictionRecovery() {
    const ev = detectPossibleEviction(this.state);
    if (!ev.detected) return;
    const banner = document.getElementById('recovery-banner');
    const txt = document.getElementById('recovery-banner-text');
    const btnRecover = document.getElementById('btn-recover-cloud');
    const btnDismiss = document.getElementById('btn-dismiss-recovery');
    if (!banner || !txt) return;

    txt.textContent = ev.hasCloudConfig
      ? `Local storage was cleared (previously ${ev.previousMealCount} meals). Restore your latest GitHub cloud backup in one tap.`
      : `Previous install marker detected (${ev.previousMealCount} meals) but local IndexedDB is empty. You can import a JSON backup or reconnect GitHub in Settings.`;

    btnRecover?.classList.toggle('hidden', !ev.hasCloudConfig);
    banner.classList.remove('hidden');

    btnRecover?.addEventListener('click', async () => {
      try {
        const payload = await fetchGitHubBackupContent(
          {
            ownerRepo: this.state.settings.github.ownerRepo,
            branch: this.state.settings.github.branch || 'main',
            token: this.state.secrets.githubToken
          },
          { path: 'latest.json' }
        );
        await this.restoreBackup(payload);
        banner.classList.add('hidden');
        this.views[this.activeView].render();
      } catch (err) {
        this.showToast(err.message || 'Cloud restore failed.', 'error');
      }
    });

    btnDismiss?.addEventListener('click', () => {
      banner.classList.add('hidden');
    });
  }

  openWeighInModal() {
    const unitSystem = this.state.profile.unitSystem || 'metric';
    const isImp = unitSystem === 'imperial';
    const latestKg =
      this.state.weighIns[0]?.weightKg ?? this.state.profile.startingWeightKg ?? 68;
    const defaultDisplay = isImp ? roundTo(kgToLbs(latestKg), 1) : roundTo(latestKg, 1);

    this.openModal(`
      <div class="card-header">
        <h3 class="card-title">Log Scale Weigh-In</h3>
        <button type="button" class="btn btn-xs btn-ghost" data-close-modal>Close</button>
      </div>
      <div class="form-grid">
        <div class="field">
          <label class="field-label" for="modal-weigh-date">Date</label>
          <input id="modal-weigh-date" type="date" class="input" value="${toLocalDateKey()}">
        </div>
        <div class="field">
          <label class="field-label" for="modal-weigh-val">Weight (${isImp ? 'lbs' : 'kg'})</label>
          <input id="modal-weigh-val" type="number" step="0.1" min="20" max="400" class="input num" value="${defaultDisplay}">
        </div>
        <div class="field">
          <label class="field-label" for="modal-weigh-note">Note (optional)</label>
          <input id="modal-weigh-note" type="text" class="input" placeholder="e.g., Morning fasted">
        </div>
        <button type="button" id="btn-save-weighin" class="btn btn-primary">Save Weigh-In</button>
      </div>
    `);

    document.getElementById('btn-save-weighin')?.addEventListener('click', async () => {
      const dateKey = document.getElementById('modal-weigh-date').value || toLocalDateKey();
      const rawVal = Number(document.getElementById('modal-weigh-val').value);
      const note = document.getElementById('modal-weigh-note').value.trim();
      if (!Number.isFinite(rawVal) || rawVal <= 0) {
        this.showToast('Enter a valid weight.', 'warning');
        return;
      }
      const weightKg = isImp ? roundTo(lbsToKg(rawVal), 2) : roundTo(rawVal, 2);
      const now = Date.now();
      const entry = {
        id: generateId('wt'),
        dateKey,
        timestamp: now,
        updatedAt: now,
        weightKg,
        note
      };
      await putWeighIn(entry);
      this.state.weighIns.push(entry);
      this.state.weighIns.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      this.closeModal();
      this.showToast('Weigh-in saved.', 'success');
      this.refreshMirrorAndNotify('weighin-save');
      this.views[this.activeView].render();
    });
  }

  openSupplementsModal() {
    let customFormOpen = false;

    const formatSuppSummary = (supp) => {
      const qty = Math.max(0.25, Number(supp.quantity) || 1);
      const n = supp.nutrients || {};
      const specs = [
        ['vitaminD', 'Vit D', 'mcg'],
        ['vitaminB12', 'B12', 'mcg'],
        ['vitaminC', 'Vit C', 'mg'],
        ['iron', 'Iron', 'mg'],
        ['calcium', 'Ca', 'mg'],
        ['potassium', 'K', 'mg'],
        ['calories', 'kcal', '']
      ];
      const parts = [];
      for (const [k, lbl, unit] of specs) {
        const val = roundTo((Number(n[k]) || 0) * qty, 1);
        if (val > 0) parts.push(`${lbl} ${val}${unit}`);
      }
      return parts.join(' • ') || '0 kcal';
    };

    const persistSupps = async (nextList) => {
      await this.updateProfile({ dailySupplements: nextList });
      this.views[this.activeView]?.render();
      renderModalContent();
    };

    const renderModalContent = () => {
      const list = [...(this.state.profile?.dailySupplements || [])];
      this.openModal(`
        <div class="card-header">
          <div>
            <h3 class="card-title">Daily Vitamins &amp; Supplements</h3>
            <p class="card-subtitle">Enabled items are automatically added to every logged day's totals &amp; deficiency checks.</p>
          </div>
          <button type="button" class="btn btn-xs btn-ghost" data-close-modal>Close</button>
        </div>

        <div class="section-label">Your Daily Stack (${list.length})</div>
        ${list.length === 0 ? `
          <div class="card-muted small muted">
            No daily supplements added yet. Tap a preset below (for example, tap <strong>Daily Multivitamin</strong> twice for 2/day) or enter your exact bottle label.
          </div>
        ` : `
          <div class="meal-list">
            ${list.map((s, idx) => `
              <div class="quick-food-row" style="align-items: flex-start;">
                <input type="checkbox" class="switch-input" style="margin-top: 4px;" data-supp-toggle="${idx}" ${s.enabled !== false ? 'checked' : ''} aria-label="Enable ${escapeHtml(s.name)}">
                <div class="quick-food-info">
                  <div><span aria-hidden="true">${escapeHtml(s.icon || '💊')}</span> <strong>${escapeHtml(s.name)}</strong> <span class="small muted">(${escapeHtml(s.portionDescription || '1 tablet')})</span></div>
                  <div class="small muted num">${escapeHtml(formatSuppSummary(s))}</div>
                </div>
                <div class="qty-stepper">
                  <button type="button" class="qty-btn" data-supp-dec="${idx}" aria-label="Decrease daily dose">−</button>
                  <span class="small num" style="min-width: 30px; text-align: center; font-weight: 700;">${roundTo(s.quantity || 1, 2)}×</span>
                  <button type="button" class="qty-btn" data-supp-inc="${idx}" aria-label="Increase daily dose">+</button>
                  <button type="button" class="btn btn-xs btn-ghost" data-supp-del="${idx}" aria-label="Remove supplement">×</button>
                </div>
              </div>
            `).join('')}
          </div>
        `}

        <div class="section-label" style="margin-top: 6px;">Quick-Add Common Supplements</div>
        <div class="quick-food-list" style="max-height: 210px;">
          ${SUPPLEMENT_PRESETS.map((preset) => `
            <div class="quick-food-row">
              <span class="quick-food-icon" aria-hidden="true">${escapeHtml(preset.icon || '💊')}</span>
              <div class="quick-food-info">
                <div><strong>${escapeHtml(preset.name)}</strong></div>
                <div class="small muted">${escapeHtml(preset.portionDescription)} • ${escapeHtml(formatSuppSummary({ ...preset, quantity: 1 }))}</div>
              </div>
              <button type="button" class="btn btn-xs btn-secondary" data-supp-preset="${escapeHtml(preset.id)}">+ Add</button>
            </div>
          `).join('')}
        </div>

        <details id="supp-custom-details" ${customFormOpen ? 'open' : ''}>
          <summary>+ Add Custom Supplement (from bottle label)</summary>
          <div class="card-muted form-grid" style="margin-top: 8px;">
            <div class="field">
              <label class="field-label" for="cs-name">Supplement Name</label>
              <input id="cs-name" type="text" class="input input-sm" placeholder="e.g., My Multivitamin">
            </div>
            <div class="form-grid form-grid-2">
              <div class="field">
                <label class="field-label" for="cs-dose">Serving Unit</label>
                <input id="cs-dose" type="text" class="input input-sm" value="1 tablet">
              </div>
              <div class="field">
                <label class="field-label" for="cs-qty">Quantity Taken / Day</label>
                <input id="cs-qty" type="number" min="0.5" step="0.5" class="input input-sm num" value="2">
              </div>
            </div>
            <div class="small muted">Enter amounts <strong>per 1 tablet/capsule</strong> from your bottle label:</div>
            <div class="review-item-nutrients">
              <div class="field">
                <label class="field-label" for="cs-vitD">Vitamin D (mcg — 1000 IU = 25 mcg)</label>
                <input id="cs-vitD" type="number" min="0" step="0.1" class="input input-sm num" value="20">
              </div>
              <div class="field">
                <label class="field-label" for="cs-vitB12">Vitamin B12 (mcg)</label>
                <input id="cs-vitB12" type="number" min="0" step="0.1" class="input input-sm num" value="6">
              </div>
              <div class="field">
                <label class="field-label" for="cs-vitC">Vitamin C (mg)</label>
                <input id="cs-vitC" type="number" min="0" step="1" class="input input-sm num" value="90">
              </div>
              <div class="field">
                <label class="field-label" for="cs-iron">Iron (mg)</label>
                <input id="cs-iron" type="number" min="0" step="0.1" class="input input-sm num" value="9">
              </div>
              <div class="field">
                <label class="field-label" for="cs-calcium">Calcium (mg)</label>
                <input id="cs-calcium" type="number" min="0" step="1" class="input input-sm num" value="150">
              </div>
              <div class="field">
                <label class="field-label" for="cs-potassium">Potassium (mg)</label>
                <input id="cs-potassium" type="number" min="0" step="1" class="input input-sm num" value="80">
              </div>
              <div class="field">
                <label class="field-label" for="cs-calories">Calories (kcal)</label>
                <input id="cs-calories" type="number" min="0" step="1" class="input input-sm num" value="0">
              </div>
              <div class="field">
                <label class="field-label" for="cs-fat">Fat (g)</label>
                <input id="cs-fat" type="number" min="0" step="0.1" class="input input-sm num" value="0">
              </div>
            </div>
            <button type="button" id="btn-add-custom-supp" class="btn btn-sm btn-primary">Add to Daily Stack</button>
          </div>
        </details>
      `);

      document.querySelectorAll('[data-supp-toggle]').forEach((chk) => {
        chk.addEventListener('change', async () => {
          const idx = Number(chk.getAttribute('data-supp-toggle'));
          const next = [...(this.state.profile?.dailySupplements || [])];
          if (!next[idx]) return;
          next[idx] = { ...next[idx], enabled: chk.checked };
          await persistSupps(next);
        });
      });

      document.querySelectorAll('[data-supp-dec]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.getAttribute('data-supp-dec'));
          const next = [...(this.state.profile?.dailySupplements || [])];
          if (!next[idx]) return;
          const curQty = Number(next[idx].quantity) || 1;
          if (curQty <= 1) return;
          next[idx] = { ...next[idx], quantity: Math.max(1, roundTo(curQty - 1, 2)) };
          await persistSupps(next);
        });
      });

      document.querySelectorAll('[data-supp-inc]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.getAttribute('data-supp-inc'));
          const next = [...(this.state.profile?.dailySupplements || [])];
          if (!next[idx]) return;
          const curQty = Number(next[idx].quantity) || 1;
          next[idx] = { ...next[idx], quantity: roundTo(curQty + 1, 2) };
          await persistSupps(next);
        });
      });

      document.querySelectorAll('[data-supp-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const idx = Number(btn.getAttribute('data-supp-del'));
          const next = [...(this.state.profile?.dailySupplements || [])];
          next.splice(idx, 1);
          await persistSupps(next);
        });
      });

      document.querySelectorAll('[data-supp-preset]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-supp-preset');
          const preset = SUPPLEMENT_PRESETS.find((p) => p.id === id);
          if (!preset) return;
          const next = [...(this.state.profile?.dailySupplements || [])];
          const existingIdx = next.findIndex(
            (s) => s.presetId === preset.id || s.name.toLowerCase() === preset.name.toLowerCase()
          );
          if (existingIdx >= 0) {
            const curQty = Number(next[existingIdx].quantity) || 1;
            next[existingIdx] = { ...next[existingIdx], quantity: roundTo(curQty + 1, 2), enabled: true };
          } else {
            next.push({
              id: generateId('supp'),
              presetId: preset.id,
              name: preset.name,
              icon: preset.icon || '💊',
              portionDescription: preset.portionDescription,
              quantity: 1,
              enabled: true,
              nutrients: normalizeNutrients(preset.nutrients)
            });
          }
          await persistSupps(next);
        });
      });

      const detailsEl = document.getElementById('supp-custom-details');
      detailsEl?.addEventListener('toggle', () => {
        customFormOpen = detailsEl.open;
      });

      document.getElementById('btn-add-custom-supp')?.addEventListener('click', async () => {
        const name = document.getElementById('cs-name')?.value.trim();
        if (!name) {
          this.showToast('Enter a supplement name first.', 'warning');
          return;
        }
        const qty = Math.max(0.5, Number(document.getElementById('cs-qty')?.value) || 1);
        const dose = document.getElementById('cs-dose')?.value.trim() || '1 tablet';
        const valOf = (elId) => {
          const v = Number(document.getElementById(elId)?.value);
          return Number.isFinite(v) && v >= 0 ? v : 0;
        };
        const nutrients = normalizeNutrients({
          vitaminD: valOf('cs-vitD'),
          vitaminB12: valOf('cs-vitB12'),
          vitaminC: valOf('cs-vitC'),
          iron: valOf('cs-iron'),
          calcium: valOf('cs-calcium'),
          potassium: valOf('cs-potassium'),
          calories: valOf('cs-calories'),
          fat: valOf('cs-fat')
        });
        const next = [...(this.state.profile?.dailySupplements || [])];
        next.push({
          id: generateId('supp'),
          name,
          icon: '💊',
          portionDescription: dose,
          quantity: qty,
          enabled: true,
          nutrients
        });
        customFormOpen = false;
        await persistSupps(next);
      });
    };

    renderModalContent();
  }

  openModal(html) {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = `<div class="modal-card">${html}</div>`;
    root.classList.remove('hidden');
  }

  closeModal() {
    const root = document.getElementById('modal-root');
    if (!root) return;
    root.classList.add('hidden');
    root.innerHTML = '';
  }

  showToast(message, kind = 'info') {
    const root = document.getElementById('toast-root');
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast toast-${kind}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3400);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new NutriLensApp();
  window.__nutriLensApp = app;
  app.init().catch((err) => {
    console.error('NutriLens init failed:', err);
  });
});
