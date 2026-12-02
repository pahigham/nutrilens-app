import { TrendsChartsManager } from '../charts.js';
import { NUTRIENT_MAP } from '../constants.js';
import {
  buildTimeSeries,
  calculateTDEE,
  computeWeightEstimates,
  getEffectiveTargets
} from '../nutrition.js';
import { escapeHtml, formatDateShort, formatWeight, roundTo } from '../utils.js';

const MICRO_OPTIONS = [
  'fiber',
  'sodium',
  'potassium',
  'calcium',
  'iron',
  'vitaminC',
  'vitaminD',
  'vitaminB12'
];

export class TrendsView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
    this.charts = new TrendsChartsManager();
    this.granularity = 'daily'; // 'daily' | 'weekly' | 'monthly'
    this.macroMode = 'grams'; // 'grams' | 'percent'
    this.selectedMicro = 'fiber';
  }

  render() {
    const state = this.ctx.getState();
    const { meals, weighIns, profile } = state;
    const tdee = calculateTDEE(profile);
    const targets = getEffectiveTargets(profile);
    const series = buildTimeSeries(meals, profile, this.granularity);
    const weightEst = computeWeightEstimates(meals, weighIns, profile);
    const unitSystem = profile.unitSystem || 'metric';
    const chartLibReady = typeof window.Chart !== 'undefined';

    const formatDelta = (win) => {
      const sign = win.estimatedDeltaKg > 0 ? '+' : '';
      const primary =
        unitSystem === 'imperial'
          ? `${win.estimatedDeltaLbs > 0 ? '+' : ''}${win.estimatedDeltaLbs} lbs`
          : `${sign}${win.estimatedDeltaKg} kg`;
      const secondary =
        unitSystem === 'imperial'
          ? `(${sign}${win.estimatedDeltaKg} kg)`
          : `(${win.estimatedDeltaLbs > 0 ? '+' : ''}${win.estimatedDeltaLbs} lbs)`;
      return { primary, secondary };
    };

    const w7 = weightEst.windows['7d'];
    const w30 = weightEst.windows['30d'];
    const wAll = weightEst.windows.all;

    // Average of selected micronutrient across logged buckets
    const loggedBuckets = series.filter((p) => p.loggedDays > 0);
    const microMeta = NUTRIENT_MAP[this.selectedMicro] || NUTRIENT_MAP.fiber;
    const microAvg =
      loggedBuckets.length > 0
        ? roundTo(
            loggedBuckets.reduce((acc, p) => acc + (p.totals[this.selectedMicro] || 0), 0) / loggedBuckets.length,
            microMeta.decimals
          )
        : 0;
    const microPct = targets[this.selectedMicro]
      ? Math.round((microAvg / targets[this.selectedMicro]) * 100)
      : 0;

    this.container.innerHTML = `
      <!-- Timeframe Toggle -->
      <div class="card" style="padding: 10px 12px;">
        <div class="segmented" role="tablist" aria-label="Trends Timeframe">
          <button type="button" class="seg-btn ${this.granularity === 'daily' ? 'active' : ''}" data-gran="daily">Daily (14d)</button>
          <button type="button" class="seg-btn ${this.granularity === 'weekly' ? 'active' : ''}" data-gran="weekly">Weekly (12w)</button>
          <button type="button" class="seg-btn ${this.granularity === 'monthly' ? 'active' : ''}" data-gran="monthly">Monthly (12m)</button>
        </div>
      </div>

      <!-- Weight Loss / Gain Estimator -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Weight Change Estimator</h2>
            <p class="card-subtitle">Energy balance (Intake − ${tdee} kcal TDEE) at 7,700 kcal/kg (3,500 kcal/lb)</p>
          </div>
          <button type="button" id="btn-trends-weigh-in" class="btn btn-sm btn-primary">⚖️ Log Weigh-In</button>
        </div>

        <div class="estimate-grid">
          ${[
            { title: '7-Day Window', win: w7 },
            { title: '30-Day Window', win: w30 },
            { title: 'All-Time', win: wAll }
          ].map(({ title, win }) => {
            const d = formatDelta(win);
            const balSign = win.cumulativeBalanceKcal > 0 ? '+' : '';
            return `
              <div class="estimate-tile">
                <div class="small muted">${title}</div>
                <div class="num" style="font-size: 1.15rem; font-weight: 800; margin: 2px 0;">
                  ${d.primary} <span class="small muted" style="font-weight: 500;">${d.secondary}</span>
                </div>
                <div class="small muted num">${balSign}${win.cumulativeBalanceKcal.toLocaleString()} kcal • ${win.loggedDays} logged day(s)</div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="card-muted" style="margin-top: 10px;">
          <div class="date-bar small">
            <span>Predicted Current Weight: <strong class="num">${formatWeight(weightEst.latestPredictedKg, unitSystem)}</strong></span>
            <span>Latest Scale: <strong class="num">${weightEst.latestActualKg !== null ? formatWeight(weightEst.latestActualKg, unitSystem) : 'None yet'}</strong></span>
          </div>
        </div>

        ${!chartLibReady ? `
          <div class="card-muted small" style="margin-top:10px;">Chart.js is unavailable offline right now. Connect once to cache charts.</div>
        ` : `
          <div class="chart-box" style="margin-top: 12px;">
            <canvas id="chart-weight"></canvas>
          </div>
        `}

        ${weighIns.length > 0 ? `
          <details style="margin-top: 10px;">
            <summary>Scale Weigh-In History (${weighIns.length})</summary>
            <div class="bar-list" style="margin-top: 8px; gap: 6px;">
              ${weighIns.map((w) => `
                <div class="date-bar small">
                  <span><strong>${escapeHtml(formatDateShort(w.dateKey))}</strong> (${w.dateKey}) ${w.note ? `• <span class="muted">${escapeHtml(w.note)}</span>` : ''}</span>
                  <div class="btn-row">
                    <span class="num"><strong>${formatWeight(w.weightKg, unitSystem)}</strong></span>
                    <button type="button" class="btn btn-xs btn-danger" data-del-weigh="${escapeHtml(w.id)}">×</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </details>
        ` : ''}
      </div>

      <!-- Calories vs TDEE Chart -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Calories vs. TDEE</h3>
            <p class="card-subtitle">${this.granularity === 'daily' ? 'Daily totals' : 'Average intake per logged day'}</p>
          </div>
        </div>
        ${chartLibReady ? `<div class="chart-box"><canvas id="chart-calories"></canvas></div>` : ''}
      </div>

      <!-- Macro Split Chart -->
      <div class="card">
        <div class="card-header">
          <h3 class="card-title">Macronutrient Split</h3>
          <div class="chip-row">
            <button type="button" class="chip ${this.macroMode === 'grams' ? 'active' : ''}" data-macro-mode="grams">Grams</button>
            <button type="button" class="chip ${this.macroMode === 'percent' ? 'active' : ''}" data-macro-mode="percent">% kcal</button>
          </div>
        </div>
        ${chartLibReady ? `<div class="chart-box"><canvas id="chart-macros"></canvas></div>` : ''}
      </div>

      <!-- Micronutrients, Fiber & Sodium Chart -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Micronutrients, Fiber &amp; Sodium</h3>
            <p class="card-subtitle">Avg: <strong class="num">${microAvg} ${microMeta.unit}</strong> (${microPct}% of ${targets[this.selectedMicro]} ${microMeta.unit})</p>
          </div>
        </div>
        <div class="chip-row" style="margin-bottom: 10px;">
          ${MICRO_OPTIONS.map((mk) => {
            const m = NUTRIENT_MAP[mk];
            return `<button type="button" class="chip ${this.selectedMicro === mk ? 'active' : ''}" data-micro-key="${mk}">${m.label}</button>`;
          }).join('')}
        </div>
        ${chartLibReady ? `<div class="chart-box"><canvas id="chart-micro"></canvas></div>` : ''}
      </div>
    `;

    this.bindEvents();

    if (chartLibReady) {
      this.charts.renderWeightChart(this.container.querySelector('#chart-weight'), weightEst, unitSystem);
      this.charts.renderCaloriesChart(this.container.querySelector('#chart-calories'), series, targets, tdee);
      this.charts.renderMacroSplitChart(this.container.querySelector('#chart-macros'), series, this.macroMode);
      this.charts.renderMicroChart(this.container.querySelector('#chart-micro'), series, targets, this.selectedMicro);
    }
  }

  bindEvents() {
    this.container.querySelectorAll('[data-gran]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.granularity = btn.getAttribute('data-gran');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-macro-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.macroMode = btn.getAttribute('data-macro-mode');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-micro-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedMicro = btn.getAttribute('data-micro-key');
        this.render();
      });
    });

    this.container.querySelector('#btn-trends-weigh-in')?.addEventListener('click', () => this.ctx.openWeighInModal());

    this.container.querySelectorAll('[data-del-weigh]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-weigh');
        await this.ctx.removeWeighIn(id);
      });
    });
  }
}
