import { evaluateNutritionalFlags, getAlertId } from '../nutrition.js';
import { escapeHtml } from '../utils.js';

export class AlertsView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
    this.dismissedOpen = false;
  }

  render() {
    const state = this.ctx.getState();
    const { deficiencies, excesses, streaks, meta } = evaluateNutritionalFlags(state.meals, state.profile);
    const readMap = state.alertState?.read || {};
    const dismissedMap = state.alertState?.dismissed || {};

    const visibleExcesses = excesses.filter((ex) => !dismissedMap[getAlertId('excess', ex.key)]);
    const visibleDeficiencies = deficiencies.filter((def) => !dismissedMap[getAlertId('deficiency', def.key)]);

    const dismissedAlerts = [
      ...excesses
        .filter((ex) => dismissedMap[getAlertId('excess', ex.key)])
        .map((ex) => ({
          id: getAlertId('excess', ex.key),
          title: ex.label,
          detail: `${ex.windowLabel} recurring excess`
        })),
      ...deficiencies
        .filter((def) => dismissedMap[getAlertId('deficiency', def.key)])
        .map((def) => ({
          id: getAlertId('deficiency', def.key),
          title: `Low ${def.label} (${def.pct}% of target)`,
          detail: `${def.windowLabel} sustained deficiency`
        }))
    ];

    const visibleIds = [
      ...visibleExcesses.map((ex) => getAlertId('excess', ex.key)),
      ...visibleDeficiencies.map((def) => getAlertId('deficiency', def.key))
    ];
    const unreadIds = visibleIds.filter((id) => !readMap[id]);

    this.container.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Smart Nutritional Flags</h2>
            <p class="card-subtitle">Rolling 3-day (${meta.loggedDays3} logged) &amp; 7-day (${meta.loggedDays7} logged) pattern analysis</p>
          </div>
          <span class="badge badge-info">${escapeHtml(meta.dietaryPatternLabel)}</span>
        </div>

        ${!meta.enoughData ? `
          <div class="card-muted">
            <strong>Need at least 2 logged days to detect rolling trends.</strong>
            <p class="small muted" style="margin: 6px 0 10px;">Log meals across 2–7 days (or load the 10-day demo dataset in Settings) to evaluate sustained deficiencies, recurring excesses, and positive streaks.</p>
            <div class="btn-row">
              <button type="button" id="btn-alerts-log" class="btn btn-sm btn-primary">Log Meal</button>
              <button type="button" id="btn-alerts-settings" class="btn btn-sm btn-secondary">Open Settings</button>
            </div>
          </div>
        ` : `
          <div class="estimate-grid">
            <div class="estimate-tile">
              <div class="small muted">Sustained Deficiencies</div>
              <div class="num" style="font-size:1.3rem; font-weight:800; color: ${visibleDeficiencies.length ? 'var(--warning)' : 'var(--success)'};">${visibleDeficiencies.length}</div>
            </div>
            <div class="estimate-tile">
              <div class="small muted">Recurring Excesses</div>
              <div class="num" style="font-size:1.3rem; font-weight:800; color: ${visibleExcesses.length ? 'var(--danger)' : 'var(--success)'};">${visibleExcesses.length}</div>
            </div>
            <div class="estimate-tile">
              <div class="small muted">Positive Streaks</div>
              <div class="num" style="font-size:1.3rem; font-weight:800; color: var(--success);">${streaks.length}</div>
            </div>
          </div>

          ${(visibleIds.length > 0 || dismissedAlerts.length > 0) ? `
            <div class="alerts-toolbar">
              <span class="badge ${unreadIds.length > 0 ? 'badge-danger' : 'badge-success'}">
                ${unreadIds.length > 0 ? `${unreadIds.length} unread` : 'All caught up'}
              </span>
              <div class="btn-row">
                ${unreadIds.length > 0 ? `<button type="button" id="btn-alerts-mark-all-read" class="btn btn-sm btn-primary">Mark All Read</button>` : ''}
                ${visibleIds.length > 0 ? `<button type="button" id="btn-alerts-dismiss-all" class="btn btn-sm btn-secondary">Dismiss All</button>` : ''}
              </div>
            </div>
          ` : ''}
        `}
      </div>

      ${meta.enoughData ? `
        <!-- Positive Streaks -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Positive Streaks</h3>
          </div>
          ${streaks.length === 0 ? `
            <div class="small muted">Keep logging consistently to build 2+ day goal streaks!</div>
          ` : `
            <div class="meal-list">
              ${streaks.map((s) => `
                <div class="alert-card alert-streak">
                  <div class="date-bar">
                    <strong>🔥 ${escapeHtml(s.title)}</strong>
                    <span class="badge badge-success">Streak</span>
                  </div>
                  <div class="small muted">${escapeHtml(s.detail)}</div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <!-- Recurring Excesses -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Recurring Excesses &amp; Rate Warnings</h3>
          </div>
          ${excesses.length === 0 ? `
            <div class="small muted">No recurring sodium, saturated fat, sugar, or extreme calorie-rate flags detected.</div>
          ` : visibleExcesses.length === 0 ? `
            <div class="small muted">All recurring excess alerts are dismissed. You can restore them below.</div>
          ` : `
            <div class="meal-list">
              ${visibleExcesses.map((ex) => {
                const id = getAlertId('excess', ex.key);
                const isUnread = !readMap[id];
                return `
                  <div class="alert-card alert-excess ${isUnread ? 'alert-unread' : 'alert-read'}">
                    <div class="date-bar">
                      <div class="alert-title-group">
                        <strong>⚠️ ${escapeHtml(ex.label)}</strong>
                        ${isUnread ? '<span class="badge badge-danger">New</span>' : ''}
                      </div>
                      <span class="badge badge-danger">${escapeHtml(ex.windowLabel)}</span>
                    </div>
                    <div class="small num">
                      ${ex.avg3 !== null ? `3d avg: <strong>${ex.avg3}</strong>` : ''}
                      ${ex.avg3 !== null && ex.avg7 !== null ? ' • ' : ''}
                      ${ex.avg7 !== null ? `7d avg: <strong>${ex.avg7}</strong>` : ''}
                      ${ex.key.startsWith('extreme') ? ` (TDEE: ${ex.limit} kcal)` : ` vs limit ${ex.limit} ${ex.unit} (${ex.pct}%)`}
                    </div>
                    <div class="small muted">${escapeHtml(ex.advice)}</div>
                    <div class="alert-card-actions">
                      ${isUnread
                        ? `<button type="button" class="btn btn-xs btn-secondary" data-mark-read="${escapeHtml(id)}">Mark Read</button>`
                        : `<span class="small muted">Read ✓</span>`}
                      <button type="button" class="btn btn-xs btn-ghost" data-dismiss-alert="${escapeHtml(id)}">Dismiss</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <!-- Sustained Deficiencies -->
        <div class="card">
          <div class="card-header">
            <div>
              <h3 class="card-title">Sustained Deficiencies</h3>
              ${meta.activeSupplementsCount > 0 ? `<p class="card-subtitle">Includes your ${meta.activeSupplementsCount} active daily supplement(s) in rolling averages.</p>` : ''}
            </div>
            <button type="button" id="btn-alerts-supplements" class="btn btn-xs btn-secondary">
              💊 ${meta.activeSupplementsCount > 0 ? `Daily Supplements (${meta.activeSupplementsCount})` : '+ Add Multivitamin'}
            </button>
          </div>
          ${deficiencies.length === 0 ? `
            <div class="small muted">All tracked key nutrients (Protein, Fiber, Iron, B12, Calcium, Potassium, Vitamin D) are meeting rolling targets!</div>
          ` : visibleDeficiencies.length === 0 ? `
            <div class="small muted">All sustained deficiency alerts are dismissed. You can restore them below.</div>
          ` : `
            <div class="meal-list">
              ${visibleDeficiencies.map((def) => {
                const id = getAlertId('deficiency', def.key);
                const isUnread = !readMap[id];
                return `
                  <div class="alert-card alert-deficiency ${isUnread ? 'alert-unread' : 'alert-read'}">
                    <div class="date-bar">
                      <div class="alert-title-group">
                        <strong>Low ${escapeHtml(def.label)} (${def.pct}% of target)</strong>
                        ${isUnread ? '<span class="badge badge-danger">New</span>' : ''}
                      </div>
                      <span class="badge ${def.severity === 'high' ? 'badge-danger' : 'badge-warning'}">${escapeHtml(def.windowLabel)}</span>
                    </div>
                    <div class="small num">
                      ${def.avg3 !== null ? `3d avg: <strong>${def.avg3} ${def.unit}</strong>` : ''}
                      ${def.avg3 !== null && def.avg7 !== null ? ' • ' : ''}
                      ${def.avg7 !== null ? `7d avg: <strong>${def.avg7} ${def.unit}</strong>` : ''}
                      • Target: ${def.target} ${def.unit}
                    </div>
                    <div class="small">
                      <strong>${escapeHtml(meta.dietaryPatternLabel)} food ideas:</strong>
                      ${def.suggestions.map((s) => `<span class="macro-pill">${escapeHtml(s)}</span>`).join(' ')}
                    </div>
                    <div class="alert-card-actions">
                      ${isUnread
                        ? `<button type="button" class="btn btn-xs btn-secondary" data-mark-read="${escapeHtml(id)}">Mark Read</button>`
                        : `<span class="small muted">Read ✓</span>`}
                      <button type="button" class="btn btn-xs btn-ghost" data-dismiss-alert="${escapeHtml(id)}">Dismiss</button>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        ${dismissedAlerts.length > 0 ? `
          <div class="card">
            <details id="dismissed-alerts-details" ${this.dismissedOpen ? 'open' : ''}>
              <summary>Dismissed Alerts (${dismissedAlerts.length})</summary>
              <div class="btn-row" style="margin: 10px 0;">
                <button type="button" id="btn-alerts-restore-all" class="btn btn-xs btn-secondary">Restore All</button>
              </div>
              <div class="backup-list">
                ${dismissedAlerts.map((item) => `
                  <div class="backup-row">
                    <div class="backup-row-top">
                      <div>
                        <strong>${escapeHtml(item.title)}</strong>
                        <div class="small muted">${escapeHtml(item.detail)}</div>
                      </div>
                      <button type="button" class="btn btn-xs btn-secondary" data-restore-alert="${escapeHtml(item.id)}">Restore</button>
                    </div>
                  </div>
                `).join('')}
              </div>
            </details>
          </div>
        ` : ''}
      ` : ''}
    `;

    this.container.querySelector('#btn-alerts-log')?.addEventListener('click', () => this.ctx.navigate('log'));
    this.container.querySelector('#btn-alerts-settings')?.addEventListener('click', () => this.ctx.navigate('settings'));
    this.container.querySelector('#btn-alerts-supplements')?.addEventListener('click', () => this.ctx.openSupplementsModal());

    this.container.querySelector('#btn-alerts-mark-all-read')?.addEventListener('click', async () => {
      await this.ctx.markAllAlertsRead(unreadIds);
      this.render();
    });

    this.container.querySelector('#btn-alerts-dismiss-all')?.addEventListener('click', async () => {
      await this.ctx.dismissAllAlerts(visibleIds);
      this.render();
    });

    this.container.querySelectorAll('[data-mark-read]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await this.ctx.markAlertRead(btn.getAttribute('data-mark-read'));
        this.render();
      });
    });

    this.container.querySelectorAll('[data-dismiss-alert]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await this.ctx.dismissAlert(btn.getAttribute('data-dismiss-alert'));
        this.render();
      });
    });

    this.container.querySelectorAll('[data-restore-alert]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await this.ctx.restoreAlert(btn.getAttribute('data-restore-alert'));
        this.render();
      });
    });

    this.container.querySelector('#btn-alerts-restore-all')?.addEventListener('click', async () => {
      await this.ctx.restoreAllAlerts();
      this.render();
    });

    const detailsEl = this.container.querySelector('#dismissed-alerts-details');
    detailsEl?.addEventListener('toggle', () => {
      this.dismissedOpen = detailsEl.open;
    });
  }
}
