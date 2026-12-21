import { TrendsChartsManager } from '../charts.js';
import { NUTRIENT_MAP } from '../constants.js';
import {
  buildActualWeightSeries,
  buildTimeSeries,
  calculateTDEE,
  computeLoggedDayAverages,
  getEffectiveTargets
} from '../nutrition.js';
import { escapeHtml, formatDateShort, formatWeight, kgToLbs, roundTo } from '../utils.js';

const PERIOD_OPTIONS = [
  { id: '7d', label: 'Last Week' },
  { id: '30d', label: 'Last Month' },
  { id: '90d', label: 'Last 3 Months' },
  { id: 'all', label: 'All' }
];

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

function getPeriodLabel(id) {
  return PERIOD_OPTIONS.find((o) => o.id === id)?.label || 'All';
}

function renderPeriodChips(attrName, activeId) {
  return `
    <div class="chip-row" style="margin-bottom: 10px;">
      ${PERIOD_OPTIONS.map((opt) => `
        <button type="button" class="chip ${activeId === opt.id ? 'active' : ''}" ${attrName}="${opt.id}">${opt.label}</button>
      `).join('')}
    </div>
  `;
}

export class TrendsView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
    this.charts = new TrendsChartsManager();
    this.granularity = 'daily'; // 'daily' | 'weekly' | 'monthly'
    this.macroMode = 'grams'; // 'grams' | 'percent'
    this.selectedMicro = 'fiber';
    this.weightWindow = 'all';
    this.caloriesWindow = 'all';
    this.macrosWindow = 'all';
  }

  render() {
    const state = this.ctx.getState();
    const { meals, weighIns, profile } = state;
    const tdee = calculateTDEE(profile);
    const targets = getEffectiveTargets(profile);
    const series = buildTimeSeries(meals, profile, this.granularity);
    const weightSeries = buildActualWeightSeries(weighIns, this.weightWindow);
    const calAvg = computeLoggedDayAverages(meals, profile, this.caloriesWindow, { excludeToday: true });
    const macroAvg = computeLoggedDayAverages(meals, profile, this.macrosWindow, { excludeToday: true });
    const unitSystem = profile.unitSystem || 'metric';
    const chartLibReady = typeof window.Chart !== 'undefined';

    const weightWinLabel = getPeriodLabel(this.weightWindow);
    const calWinLabel = getPeriodLabel(this.caloriesWindow);
    const macroWinLabel = getPeriodLabel(this.macrosWindow);

    const formatWeightChange = (deltaKg) => {
      if (deltaKg === null || deltaKg === undefined) return '—';
      const val = unitSystem === 'imperial' ? roundTo(kgToLbs(deltaKg), 1) : roundTo(deltaKg, 1);
      const unit = unitSystem === 'imperial' ? 'lbs' : 'kg';
      const sign = val > 0 ? '+' : '';
      return `${sign}${val} ${unit}`;
    };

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

      <!-- Logged Scale Weight -->
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Logged Weight</h2>
            <p class="card-subtitle">Actual scale weigh-ins logged over time</p>
          </div>
          <button type="button" id="btn-trends-weigh-in" class="btn btn-sm btn-primary">⚖️ Log Weigh-In</button>
        </div>

        ${renderPeriodChips('data-weight-win', this.weightWindow)}

        ${weightSeries.count === 0 ? `
          <div class="card-muted small muted">
            No weigh-ins logged in ${escapeHtml(weightWinLabel)}. Tap <strong>Log Weigh-In</strong> to record your scale weight.
          </div>
        ` : `
          <div class="card-muted">
            <div class="date-bar small">
              <span>Latest: <strong class="num">${formatWeight(weightSeries.latestKg, unitSystem)}</strong></span>
              <span>Change: <strong class="num">${formatWeightChange(weightSeries.deltaKg)}</strong></span>
              <span>Entries: <strong class="num">${weightSeries.count}</strong></span>
            </div>
          </div>

          ${!chartLibReady ? `
            <div class="card-muted small" style="margin-top:10px;">Chart.js is unavailable offline right now. Connect once to cache charts.</div>
          ` : `
            <div class="chart-box" style="margin-top: 12px;">
              <canvas id="chart-weight"></canvas>
            </div>
          `}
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

      <!-- Calories vs Total Daily Energy Expenditure (TDEE) Chart -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Calories vs. Total Daily Energy Expenditure (TDEE)</h3>
            <p class="card-subtitle">
              ${this.granularity === 'daily' ? 'Daily totals' : 'Average per logged day'} •
              ${calAvg.loggedDays > 0
                ? `Avg: <strong class="num">${calAvg.calories} kcal</strong> (${escapeHtml(calWinLabel)}, ${calAvg.loggedDays} completed day${calAvg.loggedDays === 1 ? '' : 's'}, excl. today)`
                : `No completed days in ${escapeHtml(calWinLabel)} (today excluded)`}
            </p>
          </div>
        </div>
        ${renderPeriodChips('data-cal-win', this.caloriesWindow)}
        ${chartLibReady ? `<div class="chart-box"><canvas id="chart-calories"></canvas></div>` : ''}
      </div>

      <!-- Macro Split Chart -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Macronutrient Split</h3>
            <p class="card-subtitle">
              ${macroAvg.loggedDays > 0
                ? `Averages across ${macroAvg.loggedDays} completed day${macroAvg.loggedDays === 1 ? '' : 's'} (${escapeHtml(macroWinLabel)}, excl. today)`
                : `No completed days in ${escapeHtml(macroWinLabel)} (today excluded)`}
            </p>
          </div>
          <div class="chip-row">
            <button type="button" class="chip ${this.macroMode === 'grams' ? 'active' : ''}" data-macro-mode="grams">Grams</button>
            <button type="button" class="chip ${this.macroMode === 'percent' ? 'active' : ''}" data-macro-mode="percent">% kcal</button>
          </div>
        </div>
        ${renderPeriodChips('data-macro-win', this.macrosWindow)}
        <div class="macro-legend-row" aria-label="Macronutrient legend and averages">
          <div class="macro-legend-item">
            <div class="macro-legend-head">
              <span class="macro-legend-swatch" style="background: var(--accent-protein);"></span>
              <span>${this.macroMode === 'percent' ? 'Protein %' : 'Protein (g)'}</span>
            </div>
            <div class="macro-legend-avg num">${macroAvg.loggedDays > 0 ? `Avg: ${macroAvg.protein}g` : 'Avg: —'}</div>
          </div>
          <div class="macro-legend-item">
            <div class="macro-legend-head">
              <span class="macro-legend-swatch" style="background: var(--accent-carbs);"></span>
              <span>${this.macroMode === 'percent' ? 'Carbs %' : 'Carbs (g)'}</span>
            </div>
            <div class="macro-legend-avg num">${macroAvg.loggedDays > 0 ? `Avg: ${macroAvg.carbs}g` : 'Avg: —'}</div>
          </div>
          <div class="macro-legend-item">
            <div class="macro-legend-head">
              <span class="macro-legend-swatch" style="background: var(--accent-fat);"></span>
              <span>${this.macroMode === 'percent' ? 'Fat %' : 'Fat (g)'}</span>
            </div>
            <div class="macro-legend-avg num">${macroAvg.loggedDays > 0 ? `Avg: ${macroAvg.fat}g` : 'Avg: —'}</div>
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
      if (weightSeries.count > 0) {
        this.charts.renderWeightChart(this.container.querySelector('#chart-weight'), weightSeries, unitSystem);
      } else {
        this.charts.destroy('weight');
      }
      this.charts.renderCaloriesChart(
        this.container.querySelector('#chart-calories'),
        series,
        targets,
        tdee,
        calAvg.calories,
        calWinLabel
      );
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

    this.container.querySelectorAll('[data-weight-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.weightWindow = btn.getAttribute('data-weight-win');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-cal-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.caloriesWindow = btn.getAttribute('data-cal-win');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-macro-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.macrosWindow = btn.getAttribute('data-macro-win');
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
