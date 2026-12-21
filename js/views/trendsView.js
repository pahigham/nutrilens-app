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

const MACRO_OPTIONS = ['protein', 'carbs', 'fat'];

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

function renderAvgSubtitle(avgVal, unit, targetVal, loggedDays, winLabel, targetLabel = '') {
  if (!loggedDays || avgVal === null || avgVal === undefined) {
    return `No completed days in ${escapeHtml(winLabel)} (today excluded)`;
  }
  const pct = targetVal ? Math.round((avgVal / targetVal) * 100) : 0;
  const suffix = targetLabel ? ` ${targetLabel}` : '';
  return `Avg: <strong class="num">${avgVal} ${unit}</strong> (${pct}% of ${targetVal} ${unit}${suffix} • ${escapeHtml(winLabel)}, ${loggedDays} completed day${loggedDays === 1 ? '' : 's'}, excl. today)`;
}

function renderEmptySeriesMsg(granularity, winLabel) {
  const unitWord = granularity === 'weekly' ? 'weeks' : granularity === 'monthly' ? 'months' : 'days';
  const hint = granularity !== 'daily' ? ' — try switching Time (x-axis) Units to Days' : '';
  return `<div class="card-muted small muted">No complete ${unitWord} logged in ${escapeHtml(winLabel)} yet${hint}.</div>`;
}

export class TrendsView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
    this.charts = new TrendsChartsManager();
    this.granularity = 'daily'; // 'daily' | 'weekly' | 'monthly'
    this.selectedMacro = 'protein';
    this.selectedMicro = 'fiber';
    this.caloriesWindow = 'all';
    this.macrosWindow = 'all';
    this.microWindow = 'all';
    this.weightWindow = 'all';
  }

  render() {
    const state = this.ctx.getState();
    const { meals, weighIns, profile } = state;
    const tdee = calculateTDEE(profile);
    const targets = getEffectiveTargets(profile);
    const calSeries = buildTimeSeries(meals, profile, this.granularity, this.caloriesWindow);
    const macroSeries = buildTimeSeries(meals, profile, this.granularity, this.macrosWindow);
    const microSeries = buildTimeSeries(meals, profile, this.granularity, this.microWindow);
    const weightSeries = buildActualWeightSeries(weighIns, this.weightWindow);
    const calAvg = computeLoggedDayAverages(meals, profile, this.caloriesWindow, { excludeToday: true });
    const macroAvgData = computeLoggedDayAverages(meals, profile, this.macrosWindow, { excludeToday: true });
    const microAvgData = computeLoggedDayAverages(meals, profile, this.microWindow, { excludeToday: true });
    const unitSystem = profile.unitSystem || 'metric';
    const chartLibReady = typeof window.Chart !== 'undefined';

    const calWinLabel = getPeriodLabel(this.caloriesWindow);
    const macroWinLabel = getPeriodLabel(this.macrosWindow);
    const microWinLabel = getPeriodLabel(this.microWindow);
    const weightWinLabel = getPeriodLabel(this.weightWindow);

    const macroMeta = NUTRIENT_MAP[this.selectedMacro] || NUTRIENT_MAP.protein;
    const macroAvgVal = macroAvgData.averages[this.selectedMacro];

    const microMeta = NUTRIENT_MAP[this.selectedMicro] || NUTRIENT_MAP.fiber;
    const microAvgVal = microAvgData.averages[this.selectedMicro];

    const formatWeightChange = (deltaKg) => {
      if (deltaKg === null || deltaKg === undefined) return '—';
      const val = unitSystem === 'imperial' ? roundTo(kgToLbs(deltaKg), 1) : roundTo(deltaKg, 1);
      const unit = unitSystem === 'imperial' ? 'lbs' : 'kg';
      const sign = val > 0 ? '+' : '';
      return `${sign}${val} ${unit}`;
    };

    this.container.innerHTML = `
      <!-- Time (x-axis) Units Toggle -->
      <div class="card" style="padding: 10px 12px;">
        <div class="field-label" style="margin-bottom: 6px;">Time (x-axis) Units</div>
        <div class="segmented" role="tablist" aria-label="Time (x-axis) Units">
          <button type="button" class="seg-btn ${this.granularity === 'daily' ? 'active' : ''}" data-gran="daily">Days</button>
          <button type="button" class="seg-btn ${this.granularity === 'weekly' ? 'active' : ''}" data-gran="weekly">Weeks</button>
          <button type="button" class="seg-btn ${this.granularity === 'monthly' ? 'active' : ''}" data-gran="monthly">Months</button>
        </div>
      </div>

      <!-- Calories vs Total Daily Energy Expenditure (TDEE) Chart -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Calories vs. Total Daily Energy Expenditure (TDEE)</h3>
            <p class="card-subtitle">${renderAvgSubtitle(calAvg.calories, 'kcal', targets.calories, calAvg.loggedDays, calWinLabel, 'goal')}</p>
          </div>
        </div>
        ${renderPeriodChips('data-cal-win', this.caloriesWindow)}
        ${calSeries.length === 0
          ? renderEmptySeriesMsg(this.granularity, calWinLabel)
          : chartLibReady
            ? `<div class="chart-box"><canvas id="chart-calories"></canvas></div>`
            : `<div class="card-muted small">Chart.js is unavailable offline right now. Connect once to cache charts.</div>`}
      </div>

      <!-- Macronutrient Split Chart -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Macronutrient Split</h3>
            <p class="card-subtitle">${renderAvgSubtitle(macroAvgVal, macroMeta.unit, targets[this.selectedMacro], macroAvgData.loggedDays, macroWinLabel)}</p>
          </div>
        </div>
        <div class="chip-row" style="margin-bottom: 8px;">
          ${MACRO_OPTIONS.map((mk) => {
            const m = NUTRIENT_MAP[mk];
            return `<button type="button" class="chip ${this.selectedMacro === mk ? 'active' : ''}" data-macro-key="${mk}">${m.label}</button>`;
          }).join('')}
        </div>
        ${renderPeriodChips('data-macro-win', this.macrosWindow)}
        ${macroSeries.length === 0
          ? renderEmptySeriesMsg(this.granularity, macroWinLabel)
          : chartLibReady ? `<div class="chart-box"><canvas id="chart-macros"></canvas></div>` : ''}
      </div>

      <!-- Micronutrients, Fiber & Sodium Chart -->
      <div class="card">
        <div class="card-header">
          <div>
            <h3 class="card-title">Micronutrients, Fiber &amp; Sodium</h3>
            <p class="card-subtitle">${renderAvgSubtitle(microAvgVal, microMeta.unit, targets[this.selectedMicro], microAvgData.loggedDays, microWinLabel)}</p>
          </div>
        </div>
        <div class="chip-row" style="margin-bottom: 8px;">
          ${MICRO_OPTIONS.map((mk) => {
            const m = NUTRIENT_MAP[mk];
            return `<button type="button" class="chip ${this.selectedMicro === mk ? 'active' : ''}" data-micro-key="${mk}">${m.label}</button>`;
          }).join('')}
        </div>
        ${renderPeriodChips('data-micro-win', this.microWindow)}
        ${microSeries.length === 0
          ? renderEmptySeriesMsg(this.granularity, microWinLabel)
          : chartLibReady ? `<div class="chart-box"><canvas id="chart-micro"></canvas></div>` : ''}
      </div>

      <!-- Logged Scale Weight (bottom of page) -->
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
    `;

    this.bindEvents();

    if (chartLibReady) {
      if (calSeries.length > 0) {
        this.charts.renderCaloriesChart(
          this.container.querySelector('#chart-calories'),
          calSeries,
          targets,
          tdee
        );
      } else {
        this.charts.destroy('calories');
      }
      if (macroSeries.length > 0) {
        this.charts.renderMacroSplitChart(
          this.container.querySelector('#chart-macros'),
          macroSeries,
          targets,
          this.selectedMacro
        );
      } else {
        this.charts.destroy('macros');
      }
      if (microSeries.length > 0) {
        this.charts.renderMicroChart(
          this.container.querySelector('#chart-micro'),
          microSeries,
          targets,
          this.selectedMicro
        );
      } else {
        this.charts.destroy('micro');
      }
      if (weightSeries.count > 0) {
        this.charts.renderWeightChart(this.container.querySelector('#chart-weight'), weightSeries, unitSystem);
      } else {
        this.charts.destroy('weight');
      }
    }
  }

  bindEvents() {
    this.container.querySelectorAll('[data-gran]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.granularity = btn.getAttribute('data-gran');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-cal-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.caloriesWindow = btn.getAttribute('data-cal-win');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-macro-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedMacro = btn.getAttribute('data-macro-key');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-macro-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.macrosWindow = btn.getAttribute('data-macro-win');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-micro-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedMicro = btn.getAttribute('data-micro-key');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-micro-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.microWindow = btn.getAttribute('data-micro-win');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-weight-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.weightWindow = btn.getAttribute('data-weight-win');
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
