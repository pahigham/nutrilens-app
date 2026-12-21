import { NUTRIENT_MAP } from './constants.js';
import { kgToLbs, roundTo } from './utils.js';

function getThemeTokens() {
  const cs = getComputedStyle(document.documentElement);
  const get = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    text: get('--text', '#0f172a'),
    muted: get('--text-muted', '#52606d'),
    border: get('--border', '#dce4e2'),
    primary: get('--primary', '#0f766e'),
    protein: get('--accent-protein', '#4f46e5'),
    carbs: get('--accent-carbs', '#d97706'),
    fat: get('--accent-fat', '#e11d48'),
    fiber: get('--accent-fiber', '#059669'),
    warning: get('--warning', '#d97706'),
    danger: get('--danger', '#dc2626'),
    info: get('--info', '#0284c7')
  };
}

export class TrendsChartsManager {
  constructor() {
    this.instances = new Map();
  }

  destroyAll() {
    for (const chart of this.instances.values()) {
      try {
        chart.destroy();
      } catch {
        // Ignore
      }
    }
    this.instances.clear();
  }

  destroy(key) {
    if (this.instances.has(key)) {
      try {
        this.instances.get(key).destroy();
      } catch {
        // Ignore
      }
      this.instances.delete(key);
    }
  }

  renderChart(key, canvas, config) {
    if (!canvas || typeof window.Chart === 'undefined') return false;
    if (this.instances.has(key)) {
      try {
        this.instances.get(key).destroy();
      } catch {
        // Ignore
      }
      this.instances.delete(key);
    }
    const ctx = canvas.getContext('2d');
    const chart = new window.Chart(ctx, config);
    this.instances.set(key, chart);
    return true;
  }

  renderCaloriesChart(canvas, series, targets, tdee) {
    const c = getThemeTokens();
    const labels = series.map((p) => p.label);
    const values = series.map((p) => Math.round(p.totals.calories || 0));
    const ptRadius = labels.length === 1 ? 5 : (labels.length > 35 ? 1.5 : 3);

    return this.renderChart('calories', canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'Calories (kcal)',
            data: values,
            borderColor: c.primary,
            backgroundColor: 'rgba(15, 118, 110, 0.14)',
            fill: true,
            tension: 0.25,
            pointRadius: ptRadius
          },
          {
            label: `Goal (${targets.calories} kcal)`,
            data: labels.map(() => targets.calories),
            borderColor: c.muted,
            borderDash: [5, 5],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false
          },
          {
            label: `TDEE (${tdee} kcal)`,
            data: labels.map(() => tdee),
            borderColor: c.warning,
            borderDash: [6, 4],
            borderWidth: 1.8,
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.muted, boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          x: { ticks: { color: c.muted, maxRotation: 0, autoSkip: true }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.muted }, grid: { color: c.border } }
        }
      }
    });
  }

  renderMacroSplitChart(canvas, series, targets, metricKey = 'protein') {
    const c = getThemeTokens();
    const meta = NUTRIENT_MAP[metricKey] || NUTRIENT_MAP.protein;
    const targetVal = targets[metricKey] || 0;
    const labels = series.map((p) => p.label);
    const values = series.map((p) => roundTo(p.totals[metricKey] || 0, meta.decimals));
    const ptRadius = labels.length === 1 ? 5 : (labels.length > 35 ? 1.5 : 3);

    const palettes = {
      protein: { stroke: c.protein, fill: 'rgba(79, 70, 229, 0.14)' },
      carbs: { stroke: c.carbs, fill: 'rgba(217, 119, 6, 0.14)' },
      fat: { stroke: c.fat, fill: 'rgba(225, 29, 72, 0.14)' }
    };
    const palette = palettes[metricKey] || palettes.protein;

    return this.renderChart('macros', canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `${meta.label} (${meta.unit})`,
            data: values,
            borderColor: palette.stroke,
            backgroundColor: palette.fill,
            fill: true,
            tension: 0.25,
            pointRadius: ptRadius
          },
          {
            label: `Target (${targetVal} ${meta.unit})`,
            data: labels.map(() => targetVal),
            borderColor: c.muted,
            borderDash: [5, 5],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.muted, boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          x: { ticks: { color: c.muted, maxRotation: 0, autoSkip: true }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.muted }, grid: { color: c.border } }
        }
      }
    });
  }

  renderMicroChart(canvas, series, targets, metricKey = 'fiber') {
    const c = getThemeTokens();
    const meta = NUTRIENT_MAP[metricKey] || NUTRIENT_MAP.fiber;
    const targetVal = targets[metricKey] || 0;
    const labels = series.map((p) => p.label);
    const values = series.map((p) => roundTo(p.totals[metricKey] || 0, meta.decimals));
    const ptRadius = labels.length === 1 ? 5 : (labels.length > 35 ? 1.5 : 3);

    return this.renderChart('micro', canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `${meta.label} (${meta.unit})`,
            data: values,
            borderColor: meta.isLimit ? c.danger : c.fiber,
            backgroundColor: meta.isLimit ? 'rgba(220,38,38,0.12)' : 'rgba(5,150,105,0.14)',
            fill: true,
            tension: 0.25,
            pointRadius: ptRadius
          },
          {
            label: `${meta.isLimit ? 'Limit' : 'Target'} (${targetVal} ${meta.unit})`,
            data: labels.map(() => targetVal),
            borderColor: c.muted,
            borderDash: [5, 5],
            borderWidth: 1.5,
            pointRadius: 0,
            fill: false
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.muted, boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          x: { ticks: { color: c.muted, maxRotation: 0, autoSkip: true }, grid: { display: false } },
          y: { beginAtZero: true, ticks: { color: c.muted }, grid: { color: c.border } }
        }
      }
    });
  }

  renderWeightChart(canvas, weightSeries, unitSystem = 'metric') {
    const c = getThemeTokens();
    const points = weightSeries?.points || [];
    const labels = points.map((p) => p.label);
    const conv = (kg) => (kg === null || kg === undefined ? null : roundTo(unitSystem === 'imperial' ? kgToLbs(kg) : kg, 1));
    const unit = unitSystem === 'imperial' ? 'lbs' : 'kg';

    return this.renderChart('weight', canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: `Logged Weight (${unit})`,
            data: points.map((p) => conv(p.weightKg)),
            borderColor: c.primary,
            backgroundColor: 'rgba(15, 118, 110, 0.12)',
            borderWidth: 2.5,
            tension: 0.2,
            pointRadius: 5,
            pointHoverRadius: 7,
            pointBackgroundColor: c.primary,
            fill: true
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.muted, boxWidth: 12, font: { size: 11 } } }
        },
        scales: {
          x: { ticks: { color: c.muted, maxRotation: 0, autoSkip: true }, grid: { display: false } },
          y: { beginAtZero: false, ticks: { color: c.muted }, grid: { color: c.border } }
        }
      }
    });
  }
}
