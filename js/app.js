import {
  BackupController,
  createLocalSnapshot,
  fetchGitHubBackupContent,
  restoreFromPayload
} from './backup.js';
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
import { evaluateNutritionalFlags, getAlertId } from './nutrition.js';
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
      toast: (msg, kind = 'info') => this.showToast(msg, kind),
      openModal: (html) => this.openModal(html),
      closeModal: () => this.closeModal(),
      openWeighInModal: () => this.openWeighInModal(),
      saveMeal: (meal) => this.saveMeal(meal),
      editMeal: (meal) => this.editMeal(meal),
      removeMeal: (id) => this.removeMeal(id),
      removeWeighIn: (id) => this.removeWeighIn(id),
      updateProfile: (patch) => this.updateProfile(patch),
      updateSettings: (patch) => this.updateSettings(patch),
      setTheme: (theme) => this.setTheme(theme),
      saveAISettings: (cfg) => this.saveAISettings(cfg),
      saveGitHubConfig: (cfg, opts) => this.saveGitHubConfig(cfg, opts),
      syncGitHubNow: () => this.backupController.triggerCloudSyncNow('manual'),
      backupAndSyncNow: () => this.backupAndSyncNow(),
      restoreBackup: (payload) => this.restoreBackup(payload),
      loadDemoDataset: () => this.loadDemoDataset(),
      clearAllData: () => this.clearAllData(),
      saveCustomFood: (food) => this.saveCustomFood(food),
      removeCustomFood: (id) => this.removeCustomFood(id),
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

    if (
      this.state.settings?.github?.enabled &&
      this.state.settings?.github?.ownerRepo &&
      this.state.secrets?.githubToken &&
      navigator.onLine
    ) {
      await this.backupController.syncTwoWay({ reason: 'startup', pushIfDirty: false });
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
    if (stats.profilePulled) parts.push('profile');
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
    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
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
        this.navigate(btn.getAttribute('data-view'));
      });
    });

    document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') || 'light';
      this.setTheme(current === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('sync-status-pill')?.addEventListener('click', () => {
      this.navigate('settings');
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
    }
    this.activeView = viewName;

    document.getElementById('header-view-title').textContent = VIEW_TITLES[viewName] || 'NutriLens';

    for (const [key, view] of Object.entries(this.views)) {
      const el = view.container;
      el.classList.toggle('hidden', key !== viewName);
    }

    document.querySelectorAll('#bottom-nav .nav-item').forEach((btn) => {
      const isAct = btn.getAttribute('data-view') === viewName;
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
      this.state.alertState = { read: {}, dismissed: {} };
    } else {
      this.state.alertState.read = this.state.alertState.read || {};
      this.state.alertState.dismissed = this.state.alertState.dismissed || {};
    }
    return this.state.alertState;
  }

  pruneResolvedAlerts(activeIdSet) {
    const alertState = this.ensureAlertState();
    let changed = false;
    for (const id of Object.keys(alertState.read)) {
      if (!activeIdSet.has(id)) {
        delete alertState.read[id];
        changed = true;
      }
    }
    for (const id of Object.keys(alertState.dismissed)) {
      if (!activeIdSet.has(id)) {
        delete alertState.dismissed[id];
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
    const { deficiencies, excesses, meta } = evaluateNutritionalFlags(this.state.meals, this.state.profile);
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
      (id) => !alertState.read[id] && !alertState.dismissed[id]
    ).length;
    badge.textContent = String(unreadCount);
    badge.classList.toggle('hidden', unreadCount === 0);
  }

  async markAlertRead(id) {
    if (!id) return;
    const alertState = this.ensureAlertState();
    alertState.read[id] = Date.now();
    await setMeta('alertState', alertState);
    this.updateAlertBadge();
  }

  async markAllAlertsRead(ids = []) {
    const alertState = this.ensureAlertState();
    const now = Date.now();
    for (const id of ids) {
      alertState.read[id] = now;
    }
    await setMeta('alertState', alertState);
    this.updateAlertBadge();
    this.showToast('All alerts marked as read.', 'success');
  }

  async dismissAlert(id) {
    if (!id) return;
    const alertState = this.ensureAlertState();
    const now = Date.now();
    alertState.dismissed[id] = now;
    alertState.read[id] = now;
    await setMeta('alertState', alertState);
    this.updateAlertBadge();
    this.showToast('Alert dismissed.');
  }

  async dismissAllAlerts(ids = []) {
    const alertState = this.ensureAlertState();
    const now = Date.now();
    for (const id of ids) {
      alertState.dismissed[id] = now;
      alertState.read[id] = now;
    }
    await setMeta('alertState', alertState);
    this.updateAlertBadge();
    this.showToast('All active alerts dismissed.');
  }

  async restoreAlert(id) {
    if (!id) return;
    const alertState = this.ensureAlertState();
    delete alertState.dismissed[id];
    await setMeta('alertState', alertState);
    this.updateAlertBadge();
    this.showToast('Alert restored.');
  }

  async restoreAllAlerts() {
    const alertState = this.ensureAlertState();
    alertState.dismissed = {};
    await setMeta('alertState', alertState);
    this.updateAlertBadge();
    this.showToast('Dismissed alerts restored.', 'success');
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
    const item = {
      id: food.id || generateId('food'),
      name: String(food.name || 'Custom Food').trim(),
      icon: String(food.icon || '').trim(),
      category: food.category || 'snacks',
      portionDescription: String(food.portionDescription || '1 serving').trim(),
      estimatedGrams: Number(food.estimatedGrams) || 0,
      aliases: Array.isArray(food.aliases) ? food.aliases : [],
      nutrients: normalizeNutrients(food.nutrients),
      custom: true,
      updatedAt: Date.now()
    };
    this.state.customFoods = Array.isArray(this.state.customFoods) ? this.state.customFoods : [];
    const idx = this.state.customFoods.findIndex((f) => f.id === item.id);
    if (idx >= 0) this.state.customFoods[idx] = item;
    else this.state.customFoods.unshift(item);

    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {}, customFoods: {} };
    this.state.deletedIds.customFoods = this.state.deletedIds.customFoods || {};
    delete this.state.deletedIds.customFoods[item.id];

    await Promise.all([
      setMeta('customFoods', this.state.customFoods),
      setMeta('deletedIds', this.state.deletedIds)
    ]);
    this.showToast(`Saved "${item.name}" to Quick Foods.`, 'success');
    this.refreshMirrorAndNotify('custom-food-save');
    return item;
  }

  async removeCustomFood(id) {
    if (!id) return;
    this.state.customFoods = (this.state.customFoods || []).filter((f) => f.id !== id);
    this.state.deletedIds = this.state.deletedIds || { meals: {}, weighIns: {}, customFoods: {} };
    this.state.deletedIds.customFoods = this.state.deletedIds.customFoods || {};
    this.state.deletedIds.customFoods[id] = Date.now();
    await Promise.all([
      setMeta('customFoods', this.state.customFoods),
      setMeta('deletedIds', this.state.deletedIds)
    ]);
    this.showToast('Removed from Quick Foods.');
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

  async saveAISettings({ apiKey, geminiModel, customGeminiModel }) {
    this.state.secrets.geminiApiKey = apiKey;
    writeSecrets(this.state.secrets);
    await this.updateSettings({ geminiModel, customGeminiModel });
    this.showToast('AI settings saved locally.', 'success');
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
    this.state.profile = restored.profile;
    this.state.settings = restored.settings;
    this.state.secrets = restored.secrets;
    this.state.deletedIds = restored.deletedIds || { meals: {}, weighIns: {}, customFoods: {} };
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
    this.state.alertState = { read: {}, dismissed: {} };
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
    this.state.alertState = { read: {}, dismissed: {} };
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
