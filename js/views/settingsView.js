import {
  buildBackupPayload,
  computeSnapshotDiff,
  fetchGitHubBackupContent,
  getLocalFolderStatus,
  isFileSystemAccessSupported,
  linkLocalBackupFolder,
  listGitHubBackups,
  unlinkLocalBackupFolder,
  writeBackupToLocalFolder
} from '../backup.js';
import {
  ACTIVITY_LEVELS,
  DEFAULT_GEMINI_MODEL,
  DIETARY_PATTERNS,
  GEMINI_MODELS,
  NUTRIENTS,
  WEIGHT_GOALS
} from '../constants.js';
import { getAllBackups } from '../db.js';
import { testGeminiConnection } from '../gemini.js';
import { calculateBMR, calculateRecommendedTargets, calculateTDEE } from '../nutrition.js';
import {
  cmToFtIn,
  escapeHtml,
  formatBytes,
  formatDateTimeShort,
  formatRelativeTime,
  ftInToCm,
  kgToLbs,
  lbsToKg,
  roundTo
} from '../utils.js';

export class SettingsView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
    this.backupTab = 'local'; // 'local' | 'cloud'
    this.showApiKey = false;
    this.showGhToken = false;
    this.localBackups = [];
    this.cloudBackups = [];
    this.cloudLoading = false;
    this.cloudError = '';
    this.refreshingModels = false;
    this.aiMemoryOpen = false;
    this.localHistoryOpen = false;
    this.localShowAll = false;
    this.cloudHistoryOpen = false;
    this.cloudShowAll = false;
    this.folderStatus = { supported: isFileSystemAccessSupported(), linked: false, permission: 'none', name: '' };
  }

  formatBackupTriggerLabel(trigger) {
    const map = {
      daily: 'Daily Backup',
      'auto-save': 'Auto-Saved',
      'pre-restore': 'Safety Backup',
      manual: 'Manual Backup'
    };
    return map[trigger] || trigger || 'Backup';
  }

  async refreshBackupMetadata() {
    this.localBackups = await getAllBackups();
    this.folderStatus = await getLocalFolderStatus();
  }

  async render() {
    await this.refreshBackupMetadata();

    const state = this.ctx.getState();
    const { profile, settings, secrets, syncState } = state;
    const storageInfo = this.ctx.getStorageInfo();

    const bmr = calculateBMR(profile);
    const tdee = calculateTDEE(profile);
    const recommended = calculateRecommendedTargets(profile);
    const isImperial = profile.unitSystem === 'imperial';
    const ftIn = cmToFtIn(profile.heightCm);
    const displayWeight = isImperial ? roundTo(kgToLbs(profile.startingWeightKg), 1) : roundTo(profile.startingWeightKg, 1);

    const catalog = state.geminiModelCatalog;
    const hasLiveCatalog = Boolean(catalog?.models?.length);
    const baseModels = hasLiveCatalog
      ? catalog.models
      : GEMINI_MODELS.filter((m) => m.id !== 'custom');
    const selectedMissingFromLive =
      hasLiveCatalog &&
      settings.geminiModel &&
      settings.geminiModel !== 'custom' &&
      !baseModels.some((m) => m.id === settings.geminiModel);

    const modelOptions = [...baseModels];
    if (
      settings.geminiModel &&
      settings.geminiModel !== 'custom' &&
      !modelOptions.some((m) => m.id === settings.geminiModel)
    ) {
      modelOptions.unshift({
        id: settings.geminiModel,
        label: `${settings.geminiModel}${hasLiveCatalog ? ' (may be unavailable)' : ''}`
      });
    }
    modelOptions.push({ id: 'custom', label: 'Custom model ID…' });

    const aiMemoryList = Array.isArray(state.aiMemory) ? state.aiMemory : [];

    const activeModelId =
      settings.geminiModel === 'custom'
        ? (settings.customGeminiModel || 'custom model')
        : (settings.geminiModel || DEFAULT_GEMINI_MODEL);

    this.container.innerHTML = `
      <!-- 1. Gemini AI Configuration -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Gemini Multimodal AI</h2>
            <p class="card-subtitle">Saved locally in your browser. Direct client-to-Gemini REST API calls.</p>
          </div>
          <span class="badge ${secrets.geminiApiKey ? 'badge-success' : 'badge-warning'}">${secrets.geminiApiKey ? 'Key Saved' : 'No Key'}</span>
        </div>

        <div class="form-grid">
          <div class="field">
            <label class="field-label" for="set-gemini-key">Google Gemini API Key</label>
            <div class="input-with-btn">
              <input id="set-gemini-key" type="${this.showApiKey ? 'text' : 'password'}" class="input" placeholder="AIza..." value="${escapeHtml(secrets.geminiApiKey || '')}">
              <button type="button" id="btn-toggle-key-vis" class="btn btn-secondary">${this.showApiKey ? 'Hide' : 'Show'}</button>
            </div>
          </div>

          <div class="form-grid form-grid-2">
            <div class="field">
              <label class="field-label" for="set-gemini-model">Gemini Model</label>
              <select id="set-gemini-model" class="select">
                ${modelOptions.map((m) => `<option value="${escapeHtml(m.id)}" ${settings.geminiModel === m.id ? 'selected' : ''}>${escapeHtml(m.label)}</option>`).join('')}
              </select>
            </div>
            <div class="field ${settings.geminiModel === 'custom' ? '' : 'hidden'}" id="custom-model-wrap">
              <label class="field-label" for="set-custom-model">Custom Model ID</label>
              <input id="set-custom-model" type="text" class="input" placeholder="e.g. gemini-3.8-flash" value="${escapeHtml(settings.customGeminiModel || '')}">
            </div>
          </div>

          <div class="small muted">
            ${hasLiveCatalog
              ? `Live model list updated ${formatRelativeTime(catalog.fetchedAt)} (${catalog.models.length} models). Auto-refreshes every 24h.`
              : 'Using built-in model list — save an API key or tap Refresh Models to fetch Google\'s live list.'}
          </div>

          ${selectedMissingFromLive ? `
            <div class="card-muted small" style="border-color: rgba(217, 119, 6, 0.45); color: var(--warning);">
              <strong>Heads up:</strong> Selected model <code>${escapeHtml(settings.geminiModel)}</code> was not found in Google's current list — pick a current model above and save.
            </div>
          ` : ''}

          <div class="btn-row">
            <button type="button" id="btn-save-ai" class="btn btn-primary">Save AI Settings</button>
            <button type="button" id="btn-refresh-models" class="btn btn-secondary" ${this.refreshingModels ? 'disabled' : ''}>
              ${this.refreshingModels ? 'Refreshing…' : 'Refresh Models'}
            </button>
            <button type="button" id="btn-test-gemini" class="btn btn-secondary">Test Connection (${escapeHtml(activeModelId)})</button>
          </div>

          <div style="border-top: 1px solid var(--border); padding-top: 10px; margin-top: 4px; display: flex; flex-direction: column; gap: 8px;">
            <label class="switch-row">
              <span class="small"><strong>AI Meal &amp; Label Memory</strong> — reuse past meals (including by date, e.g. "yesterday" or "18 Dec") &amp; saved carton labels during Gemini scans (syncs via GitHub)</span>
              <input id="set-ai-memory-enabled" type="checkbox" class="switch-input" ${settings.aiMemoryEnabled !== false ? 'checked' : ''}>
            </label>
            <details id="ai-memory-details" ${this.aiMemoryOpen ? 'open' : ''}>
              <summary>AI Food &amp; Label Memory (${aiMemoryList.length} saved)</summary>
              <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 8px;">
                ${aiMemoryList.length === 0 ? `
                  <div class="card-muted small muted">
                    No saved product/label notes yet. Show Gemini a nutrition label photo or tell it exact numbers (e.g., "42 kcal per 100ml"), or add one manually below.
                  </div>
                ` : `
                  <div class="backup-list">
                    ${aiMemoryList.map((m) => `
                      <div class="backup-row">
                        <div class="backup-row-top">
                          <div style="flex: 1; min-width: 0;">
                            <strong>${escapeHtml(m.foodName)}</strong>
                            <span class="badge badge-info" style="margin-left: 6px;">per ${escapeHtml(m.referencePortion || '1 serving')}</span>
                            <div class="small muted" style="margin-top: 2px;">${escapeHtml(m.note)}</div>
                          </div>
                          <button type="button" class="btn btn-xs btn-ghost" data-del-ai-memory="${escapeHtml(m.id)}" aria-label="Delete ${escapeHtml(m.foodName)} memory">Delete</button>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                `}
                <div class="card-muted form-grid" style="margin-top: 4px;">
                  <div class="small"><strong>+ Add Food / Label Note</strong></div>
                  <div class="form-grid form-grid-2">
                    <div class="field">
                      <label class="field-label" for="mem-food-name">Food / Brand Name</label>
                      <input id="mem-food-name" type="text" class="input input-sm" placeholder="e.g., Orange Juice (Carton)">
                    </div>
                    <div class="field">
                      <label class="field-label" for="mem-ref-portion">Reference Portion</label>
                      <input id="mem-ref-portion" type="text" class="input input-sm" placeholder="e.g., 100 ml">
                    </div>
                  </div>
                  <div class="field">
                    <label class="field-label" for="mem-note">Nutrition / Portion Details</label>
                    <input id="mem-note" type="text" class="input input-sm" placeholder="e.g., 42 kcal, 9g carbs, 0.7g protein, 0g fat, 8g sugars">
                  </div>
                  <button type="button" id="btn-add-ai-memory" class="btn btn-xs btn-secondary" style="align-self: flex-start;">Save Food Note</button>
                </div>
              </div>
            </details>
          </div>
        </div>
      </div>

      <!-- 2. Profile, TDEE & Dietary Targets -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Profile, TDEE &amp; Targets</h2>
            <p class="card-subtitle">Mifflin-St Jeor BMR: <strong class="num">${bmr}</strong> kcal • TDEE: <strong class="num">${tdee}</strong> kcal • Goal: <strong class="num">${recommended.calories}</strong> kcal</p>
          </div>
        </div>

        <div class="form-grid form-grid-2">
          <div class="field">
            <label class="field-label" for="prof-units">Unit System</label>
            <select id="prof-units" class="select">
              <option value="metric" ${!isImperial ? 'selected' : ''}>Metric (kg, cm)</option>
              <option value="imperial" ${isImperial ? 'selected' : ''}>Imperial (lbs, ft/in)</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="prof-sex">Sex (for BMR &amp; RNI)</label>
            <select id="prof-sex" class="select">
              <option value="female" ${profile.sex === 'female' ? 'selected' : ''}>Female</option>
              <option value="male" ${profile.sex === 'male' ? 'selected' : ''}>Male</option>
              <option value="other" ${profile.sex === 'other' ? 'selected' : ''}>Other / Neutral</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="prof-age">Age (years)</label>
            <input id="prof-age" type="number" min="13" max="110" class="input num" value="${profile.age}">
          </div>
          <div class="field">
            <label class="field-label" for="prof-weight">Starting / Baseline Weight (${isImperial ? 'lbs' : 'kg'})</label>
            <input id="prof-weight" type="number" step="0.1" min="25" max="400" class="input num" value="${displayWeight}">
          </div>

          ${!isImperial ? `
            <div class="field">
              <label class="field-label" for="prof-height-cm">Height (cm)</label>
              <input id="prof-height-cm" type="number" min="100" max="250" class="input num" value="${Math.round(profile.heightCm)}">
            </div>
          ` : `
            <div class="field">
              <label class="field-label">Height (ft / in)</label>
              <div class="input-with-btn">
                <input id="prof-height-ft" type="number" min="3" max="8" class="input num" value="${ftIn.feet}" aria-label="Feet">
                <input id="prof-height-in" type="number" min="0" max="11" class="input num" value="${ftIn.inches}" aria-label="Inches">
              </div>
            </div>
          `}

          <div class="field">
            <label class="field-label" for="prof-activity">Activity Level</label>
            <select id="prof-activity" class="select">
              ${ACTIVITY_LEVELS.map((a) => `<option value="${a.id}" ${profile.activityLevel === a.id ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="prof-goal">Weight Goal</label>
            <select id="prof-goal" class="select">
              ${WEIGHT_GOALS.map((g) => `<option value="${g.id}" ${profile.weightGoal === g.id ? 'selected' : ''}>${escapeHtml(g.label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label class="field-label" for="prof-pace">Daily Calorie Adjustment (kcal)</label>
            <input id="prof-pace" type="number" step="50" min="100" max="1000" class="input num" value="${profile.goalPaceKcal || 400}" ${profile.weightGoal === 'maintain' ? 'disabled' : ''}>
          </div>
          <div class="field" style="grid-column: 1 / -1;">
            <label class="field-label" for="prof-pattern">Dietary Pattern (Tailors Macros, RNI &amp; Food Suggestions)</label>
            <select id="prof-pattern" class="select">
              ${Object.values(DIETARY_PATTERNS).map((p) => `<option value="${p.id}" ${profile.dietaryPattern === p.id ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')}
            </select>
          </div>
        </div>

        <details style="margin-top: 12px;">
          <summary>Manual Daily Nutrient Target Overrides (14 Nutrients)</summary>
          <div class="form-grid form-grid-2" style="margin-top: 10px;">
            ${NUTRIENTS.map((n) => {
              const ov = profile.targetOverrides?.[n.key];
              return `
                <div class="field">
                  <label class="field-label">${n.label} (${n.unit}) — rec: ${recommended[n.key]}</label>
                  <input type="number" step="${n.decimals ? '0.1' : '1'}" min="0" class="input input-sm num" data-target-override="${n.key}" placeholder="${recommended[n.key]}" value="${ov ?? ''}">
                </div>
              `;
            }).join('')}
          </div>
          <button type="button" id="btn-reset-overrides" class="btn btn-xs btn-ghost" style="margin-top: 8px;">Reset All to Recommended</button>
        </details>

        <div class="btn-row" style="margin-top: 12px;">
          <button type="button" id="btn-save-profile" class="btn btn-primary">Save Profile &amp; Targets</button>
        </div>
      </div>

      <!-- Daily Vitamins & Supplements -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Daily Vitamins &amp; Supplements</h2>
            <p class="card-subtitle">Multivitamins and daily supplements you set here are automatically counted in every logged day and deficiency alert.</p>
          </div>
        </div>
        ${(profile.dailySupplements || []).filter((s) => s && s.enabled !== false).length > 0 ? `
          <div class="card-muted small" style="margin-bottom: 10px;">
            <strong>Active stack:</strong> ${escapeHtml(profile.dailySupplements.filter((s) => s && s.enabled !== false).map((s) => `${s.quantity || 1}× ${s.name}`).join(', '))}
          </div>
        ` : `
          <div class="small muted" style="margin-bottom: 10px;">No daily multivitamin or supplement configured yet.</div>
        `}
        <button type="button" id="btn-manage-supplements" class="btn btn-secondary">💊 Manage Daily Supplements</button>
      </div>

      <!-- 3. Appearance & Persistent Storage -->
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Appearance &amp; Browser Storage</h2>
          <span class="badge ${storageInfo.persisted ? 'badge-success' : 'badge-neutral'}">${storageInfo.persisted ? 'Persistent Storage Granted' : 'Standard Storage'}</span>
        </div>
        <div class="form-grid form-grid-2">
          <div class="field">
            <label class="field-label" for="set-theme">Theme</label>
            <select id="set-theme" class="select">
              <option value="system" ${settings.theme === 'system' ? 'selected' : ''}>System Default</option>
              <option value="light" ${settings.theme === 'light' ? 'selected' : ''}>Light</option>
              <option value="dark" ${settings.theme === 'dark' ? 'selected' : ''}>Dark</option>
            </select>
          </div>
          <div class="field">
            <label class="field-label">IndexedDB Usage</label>
            <div class="card-muted small num">
              ${storageInfo.estimate ? `${formatBytes(storageInfo.estimate.usage || 0)} used of ${formatBytes(storageInfo.estimate.quota || 0)}` : 'IndexedDB active'}
            </div>
          </div>
        </div>
        <p class="small muted" style="margin: 10px 0 0;">
          <strong>iPhone Tip:</strong> Tap Share → <em>Add to Home Screen</em> in iOS Safari or Chrome to launch NutriLens full-screen and exempt local data from the 7-day inactivity eviction timer.
        </p>
      </div>

      <!-- 4. Unified Backups & Cloud Sync -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Backups &amp; Cloud Sync</h2>
            <p class="card-subtitle">Whenever you log or edit a meal, NutriLens automatically saves a backup on this device and mirrors it to your private GitHub cloud (keeping your iPhone and Mac in sync).</p>
          </div>
        </div>

        <div class="card-muted">
          <div class="date-bar small">
            <span><strong>On this device:</strong> ${this.localBackups.length} saved backup(s)</span>
            <span class="muted">${this.localBackups[0] ? `Latest ${formatRelativeTime(this.localBackups[0].createdAt)}` : 'None yet'}</span>
          </div>
          <div class="date-bar small" style="margin-top: 6px;">
            <span><strong>Cloud Sync (GitHub):</strong> ${settings.github?.enabled && settings.github?.ownerRepo && secrets.githubToken ? `<code>${escapeHtml(settings.github.ownerRepo)}</code>` : 'Not connected'}</span>
            <span class="badge ${syncState.status === 'synced' ? 'badge-success' : syncState.status === 'error' ? 'badge-danger' : syncState.status === 'queued' ? 'badge-warning' : 'badge-neutral'}">
              ${syncState.lastSyncedAt && settings.github?.enabled ? `Synced ${formatRelativeTime(syncState.lastSyncedAt)}` : escapeHtml(syncState.status || 'local')}
            </span>
          </div>
          ${syncState.lastError ? `<div class="small" style="color: var(--danger); margin-top: 6px;">${escapeHtml(syncState.lastError)}</div>` : ''}
          <div class="btn-row" style="margin-top: 10px;">
            <button type="button" id="btn-backup-sync-now" class="btn btn-sm btn-primary">Back Up &amp; Sync Now</button>
            ${this.backupTab === 'cloud' ? `<button type="button" id="btn-refresh-cloud" class="btn btn-sm btn-secondary">Refresh Cloud List</button>` : ''}
          </div>
        </div>

        <details style="margin-top: 12px;" ${settings.github?.enabled && settings.github?.ownerRepo && secrets.githubToken ? '' : 'open'}>
          <summary>Cloud Sync Settings (GitHub)</summary>
          <div class="card-muted" style="margin-top: 8px;">
            <div class="form-grid form-grid-2">
              <div class="field">
                <label class="field-label" for="gh-owner-repo">Repository (<code>owner/repo</code>)</label>
                <input id="gh-owner-repo" type="text" class="input input-sm" placeholder="username/nutrilens-data" value="${escapeHtml(settings.github?.ownerRepo || '')}">
              </div>
              <div class="field">
                <label class="field-label" for="gh-branch">Branch</label>
                <input id="gh-branch" type="text" class="input input-sm" placeholder="main" value="${escapeHtml(settings.github?.branch || 'main')}">
              </div>
              <div class="field" style="grid-column: 1 / -1;">
                <label class="field-label" for="gh-token">Fine-Grained GitHub PAT (<code>Contents: Read and write</code>)</label>
                <div class="input-with-btn">
                  <input id="gh-token" type="${this.showGhToken ? 'text' : 'password'}" class="input input-sm" placeholder="github_pat_..." value="${escapeHtml(secrets.githubToken || '')}">
                  <button type="button" id="btn-toggle-gh-vis" class="btn btn-xs btn-secondary">${this.showGhToken ? 'Hide' : 'Show'}</button>
                </div>
              </div>
            </div>
            <label class="switch-row">
              <span class="small">Enable automatic two-way sync (syncs on open/focus, every 2m, and 5s after edits)</span>
              <input id="gh-enabled" type="checkbox" class="switch-input" ${settings.github?.enabled ? 'checked' : ''}>
            </label>
            <div class="btn-row">
              <button type="button" id="btn-save-gh" class="btn btn-sm btn-primary">Save Cloud Settings</button>
            </div>
            <details style="margin-top: 8px;">
              <summary>GitHub Fine-Grained Token Setup Guide</summary>
              <ol class="small muted" style="margin: 6px 0 0; padding-left: 18px;">
                <li>Create a <strong>private</strong> GitHub repo (e.g. <code>yourname/nutrilens-data</code>) with a README so <code>main</code> exists.</li>
                <li>Go to GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens.</li>
                <li>Scope to <em>Only select repositories</em> → pick your data repo, and grant <strong>Contents: Read and write</strong>.</li>
              </ol>
            </details>
          </div>
        </details>

        <div style="margin-top: 14px;">
          <div class="section-label">Restore a Previous Backup</div>
          <p class="small muted" style="margin: 0 0 10px;">Choose any recent backup below to restore your meals, weigh-ins, and profile. Your current data is always saved as a <strong>Safety Backup</strong> first so you can undo anytime.</p>

          <div class="segmented" style="margin-bottom: 12px;">
            <button type="button" class="seg-btn ${this.backupTab === 'local' ? 'active' : ''}" data-bak-tab="local">On This Device (${this.localBackups.length})</button>
            <button type="button" class="seg-btn ${this.backupTab === 'cloud' ? 'active' : ''}" data-bak-tab="cloud">In Cloud (GitHub)</button>
          </div>

          ${this.backupTab === 'local' ? this.renderLocalBackupList() : this.renderCloudBackupList()}
        </div>

        <details style="margin-top: 14px;">
          <summary>Advanced &amp; Danger Zone</summary>
          <div style="margin-top: 10px; display: flex; flex-direction: column; gap: 10px;">
            <div class="card-muted">
              <div class="date-bar" style="margin-bottom: 6px;">
                <strong>Desktop Chrome Auto-Folder Sync</strong>
                <span class="badge ${this.folderStatus.linked ? 'badge-success' : 'badge-neutral'}">
                  ${!this.folderStatus.supported ? 'Desktop Chrome Only' : this.folderStatus.linked ? this.folderStatus.permission : 'Not Linked'}
                </span>
              </div>
              ${this.folderStatus.supported ? `
                <p class="small muted" style="margin: 0 0 8px;">
                  Optional: also write JSON backup files into a folder on this computer (e.g., iCloud Drive or Google Drive).
                  ${this.folderStatus.linked ? `Linked: <code>${escapeHtml(this.folderStatus.name)}</code>` : ''}
                </p>
                <div class="btn-row">
                  <button type="button" id="btn-link-folder" class="btn btn-sm btn-secondary">${this.folderStatus.linked ? 'Change Folder' : 'Link Local Backup Folder'}</button>
                  ${this.folderStatus.linked ? `
                    <button type="button" id="btn-write-folder-now" class="btn btn-sm btn-secondary">Write Backup Now</button>
                    <button type="button" id="btn-unlink-folder" class="btn btn-sm btn-ghost">Unlink</button>
                  ` : ''}
                </div>
                ${this.folderStatus.linked ? `
                  <label class="switch-row" style="margin-top: 6px;">
                    <span class="small">Auto-write to linked folder on edits</span>
                    <input id="set-folder-enabled" type="checkbox" class="switch-input" ${settings.localFolderSync?.enabled ? 'checked' : ''}>
                  </label>
                ` : ''}
              ` : `
                <p class="small muted" style="margin: 0;">Available in Desktop Chrome/Edge via the File System Access API.</p>
              `}
            </div>

            <label class="switch-row">
              <span class="small">Include API keys &amp; GitHub token inside backups/exports (OFF by default for safety)</span>
              <input id="set-include-secrets" type="checkbox" class="switch-input" ${settings.includeSecretsInBackups ? 'checked' : ''}>
            </label>

            <div class="btn-row">
              <button type="button" id="btn-export-json" class="btn btn-sm btn-secondary">Download Backup File (.json)</button>
              <label class="btn btn-sm btn-secondary" style="cursor:pointer;">
                Import Backup File (.json)
                <input id="input-import-json" type="file" accept=".json,application/json" class="hidden">
              </label>
              <button type="button" id="btn-load-demo" class="btn btn-sm btn-secondary">Load 10-Day Sample Data</button>
            </div>

            <div class="card-muted" style="border-color: rgba(220, 38, 38, 0.3);">
              <div class="small muted" style="margin-bottom: 8px;">
                <strong>Clear All Meals &amp; Weigh-Ins:</strong> Removes all meals &amp; weigh-ins from this device (and syncs the reset to GitHub). A <strong>Safety Backup</strong> is automatically saved on this device first so you can restore it above.
              </div>
              <button type="button" id="btn-clear-all" class="btn btn-sm btn-danger">Clear All Meals &amp; Weigh-Ins</button>
            </div>
          </div>
        </details>
      </div>
    `;

    this.bindEvents();
  }

  renderLocalBackupList() {
    if (!this.localBackups.length) {
      return `<div class="card-muted small muted">No backups on this device yet. Your first meal or profile edit automatically creates a backup after 30 seconds.</div>`;
    }
    const renderRow = (b) => {
      const range = b.dateRangeStart ? `${b.dateRangeStart} → ${b.dateRangeEnd}` : 'Empty';
      const label = this.formatBackupTriggerLabel(b.trigger);
      return `
        <div class="backup-row">
          <div class="backup-row-top">
            <div>
              <strong>${escapeHtml(formatDateTimeShort(b.createdAt))}</strong>
              <span class="badge badge-info" style="margin-left: 6px;">${escapeHtml(label)}</span>
              <div class="small muted num">${b.mealCount} meals • ${b.weighInCount} weigh-ins • ${escapeHtml(range)} • ${formatBytes(b.sizeBytes)}</div>
            </div>
          </div>
          <div class="btn-row">
            <button type="button" class="btn btn-xs btn-secondary" data-local-preview="${escapeHtml(b.id)}">Preview</button>
            <button type="button" class="btn btn-xs btn-secondary" data-local-compare="${escapeHtml(b.id)}">Compare</button>
            <button type="button" class="btn btn-xs btn-primary" data-local-restore="${escapeHtml(b.id)}">Restore</button>
            <button type="button" class="btn btn-xs btn-ghost" data-local-download="${escapeHtml(b.id)}">Download</button>
          </div>
        </div>
      `;
    };

    const latest = this.localBackups[0];
    const older = this.localBackups.slice(1);
    const visibleOlder = this.localShowAll ? older : older.slice(0, 10);
    const hiddenCount = older.length - visibleOlder.length;

    return `
      <div class="backup-list">
        ${renderRow(latest)}
      </div>
      ${older.length > 0 ? `
        <details id="local-older-backups" ${this.localHistoryOpen ? 'open' : ''} style="margin-top: 8px;">
          <summary>Older backups (${older.length > 10 && !this.localShowAll ? `next 10 of ${older.length}` : older.length})</summary>
          <div class="backup-list" style="margin-top: 8px;">
            ${visibleOlder.map(renderRow).join('')}
          </div>
          ${older.length > 10 ? `
            <button type="button" id="btn-toggle-all-local-backups" class="btn btn-xs btn-ghost" style="margin-top: 8px;">
              ${this.localShowAll ? 'Show only 10 older backups' : `Show all ${older.length} older backups (+${hiddenCount} more)`}
            </button>
          ` : ''}
        </details>
      ` : ''}
    `;
  }

  renderCloudBackupList() {
    const state = this.ctx.getState();
    if (!state.settings?.github?.ownerRepo || !state.secrets?.githubToken) {
      return `<div class="card-muted small muted">Open <strong>Cloud Sync Settings (GitHub)</strong> above to connect your private GitHub repository.</div>`;
    }
    if (this.cloudLoading) {
      return `<div class="card-muted small"><span class="spinner"></span> Fetching GitHub backup history…</div>`;
    }
    if (this.cloudError) {
      return `<div class="card-muted small" style="color: var(--danger);">${escapeHtml(this.cloudError)}</div>`;
    }
    if (!this.cloudBackups.length) {
      return `<div class="card-muted small muted">No cloud backups found yet. Tap <strong>Back Up &amp; Sync Now</strong> or <strong>Refresh Cloud List</strong>.</div>`;
    }

    const renderRow = (entry, origIdx) => `
      <div class="backup-row">
        <div class="backup-row-top">
          <div>
            <strong>${escapeHtml(entry.label)}</strong>
            <span class="badge badge-neutral" style="margin-left:6px;">${escapeHtml(entry.kind)}</span>
            <div class="small muted">
              <code>${escapeHtml(entry.path)}</code>
              ${entry.committedAt ? ` • ${escapeHtml(formatDateTimeShort(entry.committedAt))}` : ''}
              ${entry.sizeBytes ? ` • ${formatBytes(entry.sizeBytes)}` : ''}
            </div>
          </div>
        </div>
        <div class="btn-row">
          <button type="button" class="btn btn-xs btn-secondary" data-cloud-preview="${origIdx}">Preview</button>
          <button type="button" class="btn btn-xs btn-secondary" data-cloud-compare="${origIdx}">Compare</button>
          <button type="button" class="btn btn-xs btn-primary" data-cloud-restore="${origIdx}">Restore</button>
          <button type="button" class="btn btn-xs btn-ghost" data-cloud-download="${origIdx}">Download</button>
        </div>
      </div>
    `;

    const latest = this.cloudBackups[0];
    const older = this.cloudBackups.slice(1);
    const visibleOlder = this.cloudShowAll ? older : older.slice(0, 10);
    const hiddenCount = older.length - visibleOlder.length;

    return `
      <div class="backup-list">
        ${renderRow(latest, 0)}
      </div>
      ${older.length > 0 ? `
        <details id="cloud-older-backups" ${this.cloudHistoryOpen ? 'open' : ''} style="margin-top: 8px;">
          <summary>Older cloud backups (${older.length > 10 && !this.cloudShowAll ? `next 10 of ${older.length}` : older.length})</summary>
          <div class="backup-list" style="margin-top: 8px;">
            ${visibleOlder.map((entry, i) => renderRow(entry, i + 1)).join('')}
          </div>
          ${older.length > 10 ? `
            <button type="button" id="btn-toggle-all-cloud-backups" class="btn btn-xs btn-ghost" style="margin-top: 8px;">
              ${this.cloudShowAll ? 'Show only 10 older backups' : `Show all ${older.length} older backups (+${hiddenCount} more)`}
            </button>
          ` : ''}
        </details>
      ` : ''}
    `;
  }

  async loadCloudHistory() {
    const state = this.ctx.getState();
    if (!state.settings?.github?.ownerRepo || !state.secrets?.githubToken) return;
    this.cloudLoading = true;
    this.cloudError = '';
    this.render();
    try {
      this.cloudBackups = await listGitHubBackups({
        ownerRepo: state.settings.github.ownerRepo,
        branch: state.settings.github.branch || 'main',
        token: state.secrets.githubToken
      });
    } catch (err) {
      this.cloudError = err.message || 'Failed to load cloud history';
    } finally {
      this.cloudLoading = false;
      this.render();
    }
  }

  downloadJsonObject(obj, filename) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  showPreviewModal(title, payload) {
    const data = payload.data || payload;
    const meals = data.meals || [];
    const weighIns = data.weighIns || [];
    const dates = meals.map((m) => m.dateKey).filter(Boolean).sort();
    const recentMeals = [...meals].sort((a, b) => b.timestamp - a.timestamp).slice(0, 6);

    this.ctx.openModal(`
      <div class="card-header">
        <h3 class="card-title">${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-xs btn-ghost" data-close-modal>Close</button>
      </div>
      <div class="card-muted small">
        <div><strong>Exported:</strong> ${escapeHtml(formatDateTimeShort(payload.exportedAt || Date.now()))}</div>
        <div><strong>Meals:</strong> ${meals.length} • <strong>Weigh-Ins:</strong> ${weighIns.length}</div>
        <div><strong>Date Range:</strong> ${dates.length ? `${dates[0]} to ${dates[dates.length - 1]}` : 'Empty'}</div>
        <div><strong>Diet Pattern:</strong> ${escapeHtml(data.profile?.dietaryPattern || 'standard')}</div>
      </div>
      ${recentMeals.length ? `
        <div>
          <div class="section-label">Latest Meals in Snapshot</div>
          <div class="bar-list" style="gap:6px;">
            ${recentMeals.map((m) => `<div class="date-bar small"><span>${escapeHtml(m.mealName)}</span><span class="muted">${escapeHtml(m.dateKey)}</span></div>`).join('')}
          </div>
        </div>
      ` : ''}
    `);
  }

  showCompareModal(title, payload) {
    const diff = computeSnapshotDiff(this.ctx.getState(), payload);
    this.ctx.openModal(`
      <div class="card-header">
        <h3 class="card-title">Compare: ${escapeHtml(title)}</h3>
        <button type="button" class="btn btn-xs btn-ghost" data-close-modal>Close</button>
      </div>
      <div class="card-muted small">
        <div><strong>Meals:</strong> Current ${diff.currentMealCount} → Snapshot ${diff.candidateMealCount} (<strong>${diff.mealDelta >= 0 ? `+${diff.mealDelta}` : diff.mealDelta}</strong>)</div>
        <div><strong>Changes if restored:</strong> +${diff.addedMeals} added, −${diff.removedMeals} removed, ${diff.modifiedMeals} modified</div>
        <div><strong>Weigh-ins:</strong> Current ${diff.currentWeighInCount} → Snapshot ${diff.candidateWeighInCount}</div>
        <div><strong>Current Range:</strong> ${escapeHtml(diff.currentDateRange)}</div>
        <div><strong>Snapshot Range:</strong> ${escapeHtml(diff.candidateDateRange)}</div>
        <div><strong>Profile Changed:</strong> ${diff.profileChanged ? 'Yes' : 'No'}</div>
      </div>
    `);
  }

  bindEvents() {
    this.container.querySelector('#btn-toggle-key-vis')?.addEventListener('click', (e) => {
      this.showApiKey = !this.showApiKey;
      const keyInput = this.container.querySelector('#set-gemini-key');
      if (keyInput) keyInput.type = this.showApiKey ? 'text' : 'password';
      e.currentTarget.textContent = this.showApiKey ? 'Hide' : 'Show';
    });

    this.container.querySelector('#btn-toggle-gh-vis')?.addEventListener('click', () => {
      this.showGhToken = !this.showGhToken;
      this.render();
    });

    const syncTestGeminiButton = () => {
      const selEl = this.container.querySelector('#set-gemini-model');
      const custEl = this.container.querySelector('#set-custom-model');
      const wrap = this.container.querySelector('#custom-model-wrap');
      const testBtn = this.container.querySelector('#btn-test-gemini');
      const sel = selEl?.value || DEFAULT_GEMINI_MODEL;
      const cust = custEl?.value.trim() || '';
      if (wrap) wrap.classList.toggle('hidden', sel !== 'custom');
      if (testBtn && !testBtn.disabled) {
        const displayModel = sel === 'custom' ? (cust || 'custom model') : sel;
        testBtn.textContent = `Test Connection (${displayModel})`;
      }
    };

    this.container.querySelector('#set-gemini-model')?.addEventListener('change', syncTestGeminiButton);
    this.container.querySelector('#set-custom-model')?.addEventListener('input', syncTestGeminiButton);

    this.container.querySelector('#btn-save-ai')?.addEventListener('click', async () => {
      const apiKey = this.container.querySelector('#set-gemini-key').value.trim();
      const geminiModel = this.container.querySelector('#set-gemini-model').value;
      const customGeminiModel = this.container.querySelector('#set-custom-model').value.trim();
      const aiMemoryEnabled = Boolean(this.container.querySelector('#set-ai-memory-enabled')?.checked);
      await this.ctx.saveAISettings({ apiKey, geminiModel, customGeminiModel, aiMemoryEnabled });
      this.render();
    });

    this.container.querySelector('#btn-refresh-models')?.addEventListener('click', async (e) => {
      const apiKey = this.container.querySelector('#set-gemini-key')?.value.trim() || '';
      const btn = e.currentTarget;
      this.refreshingModels = true;
      btn.disabled = true;
      btn.textContent = 'Refreshing…';
      try {
        await this.ctx.refreshGeminiModels({ force: true, apiKeyOverride: apiKey || null });
      } finally {
        this.refreshingModels = false;
        const liveBtn = this.container.querySelector('#btn-refresh-models');
        if (liveBtn) {
          liveBtn.disabled = false;
          liveBtn.textContent = 'Refresh Models';
        }
      }
    });

    this.container.querySelector('#set-ai-memory-enabled')?.addEventListener('change', async (e) => {
      await this.ctx.updateSettings({ aiMemoryEnabled: e.target.checked });
    });

    const memDetailsEl = this.container.querySelector('#ai-memory-details');
    memDetailsEl?.addEventListener('toggle', () => {
      this.aiMemoryOpen = memDetailsEl.open;
    });

    this.container.querySelector('#btn-add-ai-memory')?.addEventListener('click', async () => {
      const foodName = this.container.querySelector('#mem-food-name')?.value.trim() || '';
      const referencePortion = this.container.querySelector('#mem-ref-portion')?.value.trim() || '1 serving';
      const note = this.container.querySelector('#mem-note')?.value.trim() || '';
      if (!foodName || !note) {
        this.ctx.toast('Enter both a food name and nutrition/portion details.', 'warning');
        return;
      }
      this.aiMemoryOpen = true;
      await this.ctx.saveAIMemoryNote({ foodName, referencePortion, note, source: 'manual' });
      this.render();
    });

    this.container.querySelectorAll('[data-del-ai-memory]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-ai-memory');
        this.aiMemoryOpen = true;
        await this.ctx.removeAIMemoryNote(id);
        this.render();
      });
    });

    this.container.querySelector('#btn-test-gemini')?.addEventListener('click', async (e) => {
      const apiKey = this.container.querySelector('#set-gemini-key').value.trim();
      const sel = this.container.querySelector('#set-gemini-model').value;
      const cust = this.container.querySelector('#set-custom-model').value.trim();
      if (sel === 'custom' && !cust) {
        this.ctx.toast('Enter a Custom Model ID before testing the connection.', 'warning');
        return;
      }
      const model = sel === 'custom' ? cust : sel;
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = `Testing ${model}…`;
      try {
        await testGeminiConnection({ apiKey, model });
        this.ctx.toast(`Connected to ${model} successfully!`, 'success');
      } catch (err) {
        this.ctx.toast(err.message || 'Gemini connection test failed.', 'error');
      } finally {
        btn.disabled = false;
        syncTestGeminiButton();
      }
    });

    this.container.querySelector('#prof-units')?.addEventListener('change', async (e) => {
      await this.ctx.updateProfile({ unitSystem: e.target.value });
      this.render();
    });

    this.container.querySelector('#prof-goal')?.addEventListener('change', (e) => {
      const pace = this.container.querySelector('#prof-pace');
      if (pace) pace.disabled = e.target.value === 'maintain';
    });

    this.container.querySelector('#btn-reset-overrides')?.addEventListener('click', () => {
      this.container.querySelectorAll('[data-target-override]').forEach((inp) => {
        inp.value = '';
      });
    });

    this.container.querySelector('#btn-save-profile')?.addEventListener('click', async () => {
      const unitSystem = this.container.querySelector('#prof-units').value;
      const sex = this.container.querySelector('#prof-sex').value;
      const age = Math.max(13, Math.min(110, Number(this.container.querySelector('#prof-age').value) || 32));
      const rawW = Number(this.container.querySelector('#prof-weight').value) || 68;
      const startingWeightKg = unitSystem === 'imperial' ? roundTo(lbsToKg(rawW), 2) : roundTo(rawW, 2);

      let heightCm = 168;
      if (unitSystem === 'imperial') {
        const ft = Number(this.container.querySelector('#prof-height-ft').value) || 5;
        const inc = Number(this.container.querySelector('#prof-height-in').value) || 6;
        heightCm = roundTo(ftInToCm(ft, inc), 1);
      } else {
        heightCm = Number(this.container.querySelector('#prof-height-cm').value) || 168;
      }

      const activityLevel = this.container.querySelector('#prof-activity').value;
      const weightGoal = this.container.querySelector('#prof-goal').value;
      const goalPaceKcal = Number(this.container.querySelector('#prof-pace').value) || 400;
      const dietaryPattern = this.container.querySelector('#prof-pattern').value;

      const targetOverrides = {};
      this.container.querySelectorAll('[data-target-override]').forEach((inp) => {
        const key = inp.getAttribute('data-target-override');
        const val = inp.value.trim();
        if (val !== '' && Number(val) > 0) targetOverrides[key] = Number(val);
      });

      await this.ctx.updateProfile({
        unitSystem,
        sex,
        age,
        heightCm,
        startingWeightKg,
        activityLevel,
        weightGoal,
        goalPaceKcal,
        dietaryPattern,
        targetOverrides
      });
      this.render();
    });

    this.container.querySelector('#btn-manage-supplements')?.addEventListener('click', () => {
      this.ctx.openSupplementsModal();
    });

    this.container.querySelector('#set-theme')?.addEventListener('change', async (e) => {
      await this.ctx.setTheme(e.target.value);
      this.render();
    });

    this.container.querySelector('#set-include-secrets')?.addEventListener('change', async (e) => {
      await this.ctx.updateSettings({ includeSecretsInBackups: e.target.checked });
    });

    this.container.querySelector('#btn-backup-sync-now')?.addEventListener('click', async () => {
      const repoInput = this.container.querySelector('#gh-owner-repo');
      if (repoInput) {
        const ownerRepo = repoInput.value.trim();
        const branch = this.container.querySelector('#gh-branch').value.trim() || 'main';
        const githubToken = this.container.querySelector('#gh-token').value.trim();
        const enabled = this.container.querySelector('#gh-enabled').checked;
        if (ownerRepo && githubToken) {
          await this.ctx.saveGitHubConfig({ ownerRepo, branch, githubToken, enabled }, { silent: true });
        }
      }
      const res = await this.ctx.backupAndSyncNow();
      if (!res.ghConfigured) {
        this.ctx.toast(res.localSkipped ? 'Device backup is already up to date.' : 'Saved backup on this device.', 'success');
      } else if (res.cloudRes?.ok) {
        if (res.cloudRes.upToDate) this.ctx.toast('Device backup & GitHub cloud are up to date.', 'success');
        else if (res.cloudRes.pushed) this.ctx.toast('Saved device backup & synced to GitHub.', 'success');
        else this.ctx.toast('Backup & two-way sync complete.', 'success');
      } else if (res.cloudRes?.queued) {
        this.ctx.toast('Saved on this device (offline — cloud sync queued).', 'warning');
      } else if (res.cloudRes?.error) {
        this.ctx.toast(`Device backup saved; cloud error: ${res.cloudRes.error}`, 'error');
      }
      this.render();
    });

    this.container.querySelector('#btn-save-gh')?.addEventListener('click', async () => {
      const ownerRepo = this.container.querySelector('#gh-owner-repo').value.trim();
      const branch = this.container.querySelector('#gh-branch').value.trim() || 'main';
      const githubToken = this.container.querySelector('#gh-token').value.trim();
      const enabled = this.container.querySelector('#gh-enabled').checked;
      await this.ctx.saveGitHubConfig({ ownerRepo, branch, githubToken, enabled });
      this.render();
    });

    this.container.querySelector('#btn-link-folder')?.addEventListener('click', async () => {
      try {
        const handle = await linkLocalBackupFolder();
        await this.ctx.updateSettings({ localFolderSync: { enabled: true, folderName: handle.name } });
        const writeRes = await writeBackupToLocalFolder(this.ctx.getState(), { requestPermission: true });
        if (writeRes.written) this.ctx.toast(`Linked & wrote backup to "${handle.name}"`, 'success');
        this.render();
      } catch (err) {
        if (err.name !== 'AbortError') this.ctx.toast(err.message || 'Could not link folder.', 'error');
      }
    });

    this.container.querySelector('#btn-write-folder-now')?.addEventListener('click', async () => {
      try {
        const res = await writeBackupToLocalFolder(this.ctx.getState(), { requestPermission: true });
        if (res.written) this.ctx.toast(`Backup written to "${res.folderName}"`, 'success');
        else this.ctx.toast('Folder write permission not granted.', 'warning');
        this.render();
      } catch (err) {
        this.ctx.toast(err.message || 'Folder write failed.', 'error');
      }
    });

    this.container.querySelector('#btn-unlink-folder')?.addEventListener('click', async () => {
      await unlinkLocalBackupFolder();
      await this.ctx.updateSettings({ localFolderSync: { enabled: false, folderName: '' } });
      this.ctx.toast('Unlinked local backup folder.');
      this.render();
    });

    this.container.querySelector('#set-folder-enabled')?.addEventListener('change', async (e) => {
      const cur = this.ctx.getState().settings.localFolderSync || {};
      await this.ctx.updateSettings({ localFolderSync: { ...cur, enabled: e.target.checked } });
    });

    this.container.querySelectorAll('[data-bak-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.backupTab = btn.getAttribute('data-bak-tab');
        if (this.backupTab === 'cloud' && this.cloudBackups.length === 0) {
          this.loadCloudHistory();
        } else {
          this.render();
        }
      });
    });

    this.container.querySelector('#btn-refresh-cloud')?.addEventListener('click', () => this.loadCloudHistory());

    const localOlderEl = this.container.querySelector('#local-older-backups');
    localOlderEl?.addEventListener('toggle', () => {
      this.localHistoryOpen = localOlderEl.open;
    });
    this.container.querySelector('#btn-toggle-all-local-backups')?.addEventListener('click', () => {
      this.localHistoryOpen = true;
      this.localShowAll = !this.localShowAll;
      this.render();
    });

    const cloudOlderEl = this.container.querySelector('#cloud-older-backups');
    cloudOlderEl?.addEventListener('toggle', () => {
      this.cloudHistoryOpen = cloudOlderEl.open;
    });
    this.container.querySelector('#btn-toggle-all-cloud-backups')?.addEventListener('click', () => {
      this.cloudHistoryOpen = true;
      this.cloudShowAll = !this.cloudShowAll;
      this.render();
    });

    // Local snapshot actions
    this.container.querySelectorAll('[data-local-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snap = this.localBackups.find((b) => b.id === btn.getAttribute('data-local-preview'));
        if (snap) this.showPreviewModal(`Device Backup (${this.formatBackupTriggerLabel(snap.trigger)})`, snap.payload);
      });
    });

    this.container.querySelectorAll('[data-local-compare]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snap = this.localBackups.find((b) => b.id === btn.getAttribute('data-local-compare'));
        if (snap) this.showCompareModal(`Device Backup (${this.formatBackupTriggerLabel(snap.trigger)})`, snap.payload);
      });
    });

    this.container.querySelectorAll('[data-local-restore]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const snap = this.localBackups.find((b) => b.id === btn.getAttribute('data-local-restore'));
        if (snap && confirm(`Restore backup from ${formatDateTimeShort(snap.createdAt)}? A Safety Backup of your current data will be saved on this device first.`)) {
          await this.ctx.restoreBackup(snap.payload);
          this.render();
        }
      });
    });

    this.container.querySelectorAll('[data-local-download]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const snap = this.localBackups.find((b) => b.id === btn.getAttribute('data-local-download'));
        if (snap) this.downloadJsonObject(snap.payload, `nutrilens-snapshot-${snap.dateKey || 'backup'}.json`);
      });
    });

    // Cloud snapshot actions
    const fetchCloudEntry = async (idx) => {
      const entry = this.cloudBackups[idx];
      const state = this.ctx.getState();
      return {
        entry,
        payload: await fetchGitHubBackupContent(
          {
            ownerRepo: state.settings.github.ownerRepo,
            branch: state.settings.github.branch || 'main',
            token: state.secrets.githubToken
          },
          entry
        )
      };
    };

    this.container.querySelectorAll('[data-cloud-preview]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const { entry, payload } = await fetchCloudEntry(Number(btn.getAttribute('data-cloud-preview')));
          this.showPreviewModal(entry.label, payload);
        } catch (err) {
          this.ctx.toast(err.message, 'error');
        }
      });
    });

    this.container.querySelectorAll('[data-cloud-compare]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const { entry, payload } = await fetchCloudEntry(Number(btn.getAttribute('data-cloud-compare')));
          this.showCompareModal(entry.label, payload);
        } catch (err) {
          this.ctx.toast(err.message, 'error');
        }
      });
    });

    this.container.querySelectorAll('[data-cloud-restore]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const { entry, payload } = await fetchCloudEntry(Number(btn.getAttribute('data-cloud-restore')));
          if (confirm(`Restore cloud backup "${entry.label}"? A local pre-restore snapshot will be created first.`)) {
            await this.ctx.restoreBackup(payload);
            this.render();
          }
        } catch (err) {
          this.ctx.toast(err.message, 'error');
        }
      });
    });

    this.container.querySelectorAll('[data-cloud-download]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          const { entry, payload } = await fetchCloudEntry(Number(btn.getAttribute('data-cloud-download')));
          this.downloadJsonObject(payload, `nutrilens-cloud-${entry.path.replace(/\//g, '_')}`);
        } catch (err) {
          this.ctx.toast(err.message, 'error');
        }
      });
    });

    // Manual Export / Import / Demo / Clear
    this.container.querySelector('#btn-export-json')?.addEventListener('click', () => {
      const state = this.ctx.getState();
      const payload = buildBackupPayload(state, { includeSecrets: Boolean(state.settings?.includeSecretsInBackups) });
      this.downloadJsonObject(payload, `nutrilens-export-${new Date().toISOString().slice(0, 10)}.json`);
    });

    this.container.querySelector('#input-import-json')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        await this.ctx.restoreBackup(parsed);
        this.render();
      } catch (err) {
        this.ctx.toast(err.message || 'Invalid JSON backup file.', 'error');
      } finally {
        e.target.value = '';
      }
    });

    this.container.querySelector('#btn-load-demo')?.addEventListener('click', async () => {
      await this.ctx.loadDemoDataset();
      this.render();
    });

    this.container.querySelector('#btn-clear-all')?.addEventListener('click', async () => {
      if (confirm('Clear all meals and weigh-ins? A Safety Backup of your current data will be saved on this device first so you can undo anytime.')) {
        await this.ctx.clearAllData();
        this.render();
      }
    });
  }
}
