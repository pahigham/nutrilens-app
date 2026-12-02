import { evaluateNutritionalFlags } from '../nutrition.js';
import { escapeHtml } from '../utils.js';

export class AlertsView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
  }

  render() {
    const state = this.ctx.getState();
    const { deficiencies, excesses, streaks, meta } = evaluateNutritionalFlags(state.meals, state.profile);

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
              <div class="num" style="font-size:1.3rem; font-weight:800; color: ${deficiencies.length ? 'var(--warning)' : 'var(--success)'};">${deficiencies.length}</div>
            </div>
            <div class="estimate-tile">
              <div class="small muted">Recurring Excesses</div>
              <div class="num" style="font-size:1.3rem; font-weight:800; color: ${excesses.length ? 'var(--danger)' : 'var(--success)'};">${excesses.length}</div>
            </div>
            <div class="estimate-tile">
              <div class="small muted">Positive Streaks</div>
              <div class="num" style="font-size:1.3rem; font-weight:800; color: var(--success);">${streaks.length}</div>
            </div>
          </div>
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
          ` : `
            <div class="meal-list">
              ${excesses.map((ex) => `
                <div class="alert-card alert-excess">
                  <div class="date-bar">
                    <strong>⚠️ ${escapeHtml(ex.label)}</strong>
                    <span class="badge badge-danger">${escapeHtml(ex.windowLabel)}</span>
                  </div>
                  <div class="small num">
                    ${ex.avg3 !== null ? `3d avg: <strong>${ex.avg3}</strong>` : ''}
                    ${ex.avg3 !== null && ex.avg7 !== null ? ' • ' : ''}
                    ${ex.avg7 !== null ? `7d avg: <strong>${ex.avg7}</strong>` : ''}
                    ${ex.key.startsWith('extreme') ? ` (TDEE: ${ex.limit} kcal)` : ` vs limit ${ex.limit} ${ex.unit} (${ex.pct}%)`}
                  </div>
                  <div class="small muted">${escapeHtml(ex.advice)}</div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <!-- Sustained Deficiencies -->
        <div class="card">
          <div class="card-header">
            <h3 class="card-title">Sustained Deficiencies</h3>
          </div>
          ${deficiencies.length === 0 ? `
            <div class="small muted">All tracked key nutrients (Protein, Fiber, Iron, B12, Calcium, Potassium, Vitamin D) are meeting rolling targets!</div>
          ` : `
            <div class="meal-list">
              ${deficiencies.map((def) => `
                <div class="alert-card alert-deficiency">
                  <div class="date-bar">
                    <strong>Low ${escapeHtml(def.label)} (${def.pct}% of target)</strong>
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
                </div>
              `).join('')}
            </div>
          `}
        </div>
      ` : ''}
    `;

    this.container.querySelector('#btn-alerts-log')?.addEventListener('click', () => this.ctx.navigate('log'));
    this.container.querySelector('#btn-alerts-settings')?.addEventListener('click', () => this.ctx.navigate('settings'));
  }
}
