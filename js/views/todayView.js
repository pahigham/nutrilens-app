import { MEAL_TYPES, NUTRIENTS } from '../constants.js';
import { resolveFoodIcon, resolveMealIcons } from '../foods.js';
import { computeDailySupplementTotals, computeMealTotals, getEffectiveTargets } from '../nutrition.js';
import {
  addDays,
  escapeHtml,
  formatDateFull,
  formatDateShort,
  formatTimeShort,
  roundTo,
  sumNutrientList,
  toLocalDateKey
} from '../utils.js';

function renderRing({ size = 104, stroke = 10, value = 0, target = 100, color = 'var(--primary)', centerTop = '', centerSub = '' }) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const pct = target > 0 ? Math.min(1, Math.max(0, value / target)) : 0;
  const offset = circ * (1 - pct);

  return `
    <div class="ring-wrap" style="width:${size}px;height:${size}px;">
      <svg class="ring-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}" />
        <circle class="ring-progress" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"
          stroke="${color}" stroke-dasharray="${circ.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" />
      </svg>
      <div class="ring-center">
        <div class="ring-value num">${centerTop}</div>
        ${centerSub ? `<div class="ring-caption">${centerSub}</div>` : ''}
      </div>
    </div>
  `;
}

export class TodayView {
  constructor(container, ctx) {
    this.container = container;
    this.ctx = ctx;
    this.selectedDate = toLocalDateKey();
    this.expandedMeals = new Set();
    this.showAllMicros = false;
  }

  render() {
    const state = this.ctx.getState();
    const targets = getEffectiveTargets(state.profile);
    const dayMeals = (state.meals || [])
      .filter((m) => (m.dateKey || toLocalDateKey(m.timestamp)) === this.selectedDate)
      .sort((a, b) => a.timestamp - b.timestamp);

    const mealTotalsList = dayMeals.map((m) => ({
      meal: m,
      totals: computeMealTotals(m)
    }));

    const activeSupps = (state.profile?.dailySupplements || []).filter((s) => s && s.enabled !== false);
    const includeSupps = activeSupps.length > 0 && (dayMeals.length > 0 || this.selectedDate === toLocalDateKey());
    const totals = sumNutrientList([
      ...mealTotalsList.map((x) => x.totals),
      ...(includeSupps ? [computeDailySupplementTotals(state.profile)] : [])
    ]);
    const remainingKcal = Math.round(targets.calories - totals.calories);
    const calPct = targets.calories > 0 ? Math.round((totals.calories / targets.calories) * 100) : 0;

    const macroRingSpecs = [
      { key: 'protein', label: 'Protein', color: 'var(--accent-protein)' },
      { key: 'carbs', label: 'Carbs', color: 'var(--accent-carbs)' },
      { key: 'fat', label: 'Fat', color: 'var(--accent-fat)' }
    ];

    const keyBarSpecs = [
      { key: 'fiber', label: 'Dietary Fiber', color: 'var(--accent-fiber)', isLimit: false },
      { key: 'sodium', label: 'Sodium (limit)', color: 'var(--accent-sodium)', isLimit: true }
    ];

    const extraMicros = NUTRIENTS.filter(
      (n) => !['calories', 'protein', 'carbs', 'fat', 'fiber', 'sodium'].includes(n.key)
    );

    this.container.innerHTML = `
      <!-- Date Stepper -->
      <div class="card" style="padding: 10px 12px;">
        <div class="date-bar">
          <button type="button" id="btn-prev-day" class="btn btn-xs btn-secondary" aria-label="Previous day">◀</button>
          <div class="date-picker-wrap">
            <strong>${escapeHtml(formatDateShort(this.selectedDate))}</strong>
            <input id="input-today-date" type="date" class="input input-sm" style="width: auto; min-height: 32px;" value="${this.selectedDate}">
          </div>
          <button type="button" id="btn-next-day" class="btn btn-xs btn-secondary" aria-label="Next day">▶</button>
        </div>
      </div>

      <!-- Energy & Macro Rings -->
      <div class="card rings-hero">
        <div class="calories-ring-row">
          ${renderRing({
            size: 118,
            stroke: 11,
            value: totals.calories,
            target: targets.calories,
            color: remainingKcal < 0 ? 'var(--danger)' : 'var(--primary)',
            centerTop: `${Math.round(totals.calories)}`,
            centerSub: `of ${targets.calories} kcal`
          })}
          <div class="cal-stats-col">
            <div class="stat-mini">
              <div class="stat-mini-label">Goal</div>
              <div class="stat-mini-val num">${targets.calories}</div>
            </div>
            <div class="stat-mini">
              <div class="stat-mini-label">Eaten</div>
              <div class="stat-mini-val num">${Math.round(totals.calories)}</div>
            </div>
            <div class="stat-mini">
              <div class="stat-mini-label">${remainingKcal >= 0 ? 'Remaining' : 'Over'}</div>
              <div class="stat-mini-val num" style="color: ${remainingKcal >= 0 ? 'var(--success)' : 'var(--danger)'};">
                ${Math.abs(remainingKcal)}
              </div>
            </div>
            <div class="small muted" style="grid-column: 1 / -1;">
              ${escapeHtml(formatDateFull(this.selectedDate))} • ${calPct}% of daily goal
            </div>
          </div>
        </div>

        <div class="macro-rings-grid">
          ${macroRingSpecs.map((sp) => {
            const val = totals[sp.key] || 0;
            const tgt = targets[sp.key] || 1;
            const rem = roundTo(tgt - val, 1);
            return `
              <div class="macro-ring-card">
                ${renderRing({
                  size: 68,
                  stroke: 7,
                  value: val,
                  target: tgt,
                  color: sp.color,
                  centerTop: `<span style="font-size:0.9rem;">${roundTo(val, 0)}g</span>`
                })}
                <div class="macro-ring-name">${sp.label}</div>
                <div class="macro-ring-sub num">${rem >= 0 ? `${rem}g left` : `${Math.abs(rem)}g over`}</div>
              </div>
            `;
          }).join('')}
        </div>

        <div class="bar-list">
          ${keyBarSpecs.map((sp) => {
            const val = totals[sp.key] || 0;
            const tgt = targets[sp.key] || 1;
            const pct = Math.min(100, Math.round((val / tgt) * 100));
            const over = sp.isLimit && val > tgt;
            const unit = sp.key === 'sodium' ? 'mg' : 'g';
            return `
              <div>
                <div class="bar-row-head">
                  <strong>${sp.label}</strong>
                  <span class="num ${over ? '' : 'muted'}" style="${over ? 'color: var(--danger); font-weight:700;' : ''}">
                    ${roundTo(val, sp.key === 'sodium' ? 0 : 1)} / ${tgt} ${unit}
                  </span>
                </div>
                <div class="bar-track">
                  <div class="bar-fill" style="width:${pct}%; background:${over ? 'var(--danger)' : sp.color};"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>

        <div>
          <button type="button" id="btn-toggle-today-micros" class="btn btn-xs btn-ghost">
            ${this.showAllMicros ? 'Hide Micronutrients & Limits' : 'Show All Micronutrients & Limits'}
          </button>
          <div class="micro-grid ${this.showAllMicros ? '' : 'hidden'}">
            ${extraMicros.map((n) => {
              const val = totals[n.key] || 0;
              const tgt = targets[n.key] || 1;
              const pct = Math.round((val / tgt) * 100);
              const over = n.isLimit && val > tgt;
              return `
                <div>
                  <div class="bar-row-head">
                    <span>${n.label}${n.isLimit ? ' (limit)' : ''}</span>
                    <span class="num muted">${roundTo(val, n.decimals)} / ${tgt} ${n.unit} (${pct}%)</span>
                  </div>
                  <div class="bar-track">
                    <div class="bar-fill" style="width:${Math.min(100, pct)}%; background:${over ? 'var(--danger)' : 'var(--primary)'};"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        ${activeSupps.length > 0 ? `
          <div class="card-muted date-bar small">
            <span>
              <strong>💊 Daily Supplements (${includeSupps ? 'included' : 'applied when meals logged'}):</strong>
              ${escapeHtml(activeSupps.map((s) => `${s.quantity || 1}× ${s.name}`).join(', '))}
            </span>
            <button type="button" id="btn-today-manage-supps" class="btn btn-xs btn-secondary">Manage</button>
          </div>
        ` : ''}

        <div class="btn-row">
          <button type="button" id="btn-today-log-meal" class="btn btn-primary" style="flex:1;">+ Log Meal</button>
          <button type="button" id="btn-today-weigh-in" class="btn btn-secondary">⚖️ Log Weigh-In</button>
          <button type="button" id="btn-today-supplements" class="btn btn-secondary">💊 Supplements</button>
        </div>
      </div>

      <!-- Meal Cards -->
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Meals (${dayMeals.length})</h2>
          <span class="small muted">${dayMeals.length ? `${Math.round(totals.calories)} kcal total` : 'No meals logged'}</span>
        </div>

        ${dayMeals.length === 0 ? `
          <div class="card-muted" style="text-align:center; padding: 20px;">
            <div class="muted">No meals logged for ${escapeHtml(formatDateShort(this.selectedDate))}.</div>
            <div class="btn-row" style="justify-content:center; margin-top: 10px;">
              <button type="button" id="btn-empty-log" class="btn btn-sm btn-primary">Log Your First Meal</button>
            </div>
          </div>
        ` : `
          <div class="meal-list">
            ${mealTotalsList.map(({ meal, totals: mt }) => {
              const expanded = this.expandedMeals.has(meal.id);
              const mealSlotLabel = MEAL_TYPES.find((t) => t.id === meal.mealType)?.label || meal.mealType;
              const confBadge =
                meal.confidence === 'high' ? 'badge-success' : meal.confidence === 'low' ? 'badge-danger' : 'badge-neutral';
              return `
                <article class="meal-card" data-meal-id="${escapeHtml(meal.id)}">
                  <div class="meal-card-top">
                    ${meal.thumbnailDataUrl
                      ? `<img src="${meal.thumbnailDataUrl}" alt="${escapeHtml(meal.mealName)}" class="meal-thumb">`
                      : (() => {
                          const icons = resolveMealIcons(meal, state.customFoods);
                          if (icons.length === 0) return `<div class="meal-thumb-placeholder">🍽️</div>`;
                          if (icons.length === 1) {
                            return `<div class="meal-thumb-placeholder meal-thumb-emoji" aria-hidden="true">${escapeHtml(icons[0])}</div>`;
                          }
                          return `<div class="meal-thumb-placeholder meal-thumb-grid" aria-hidden="true">${icons.slice(0, 4).map((ic) => `<span>${escapeHtml(ic)}</span>`).join('')}</div>`;
                        })()
                    }
                    <div class="meal-meta">
                      <div class="meal-title-row">
                        <h3 class="meal-name">${escapeHtml(meal.mealName)}</h3>
                        <span class="meal-kcal num">${mt.calories} kcal</span>
                      </div>
                      <div class="meal-subline">
                        <span class="badge badge-neutral">${escapeHtml(mealSlotLabel)}</span>
                        <span>${escapeHtml(formatTimeShort(meal.timestamp))}</span>
                        ${meal.portionPercent && meal.portionPercent !== 100
                          ? `<span class="badge badge-info">${meal.portionPercent}% portion</span>`
                          : ''}
                        <span class="badge ${confBadge}">${escapeHtml(meal.confidence || 'medium')}</span>
                      </div>
                      <div class="macro-pills">
                        <span class="macro-pill num">P ${mt.protein}g</span>
                        <span class="macro-pill num">C ${mt.carbs}g</span>
                        <span class="macro-pill num">F ${mt.fat}g</span>
                        <span class="macro-pill num">Fib ${mt.fiber}g</span>
                        <span class="macro-pill num">Na ${mt.sodium}mg</span>
                      </div>
                    </div>
                  </div>

                  <div class="btn-row" style="justify-content: space-between;">
                    <button type="button" class="btn btn-xs btn-ghost" data-toggle-meal="${escapeHtml(meal.id)}">
                      ${expanded ? 'Hide Details ▲' : `Details (${meal.items?.length || 0} items) ▼`}
                    </button>
                    <div class="btn-row">
                      <button type="button" class="btn btn-xs btn-secondary" data-edit-meal="${escapeHtml(meal.id)}">Edit</button>
                      <button type="button" class="btn btn-xs btn-danger" data-delete-meal="${escapeHtml(meal.id)}">Delete</button>
                    </div>
                  </div>

                  ${expanded ? `
                    <div class="meal-details">
                      ${meal.transcript ? `<div><strong>Note / Transcript:</strong> ${escapeHtml(meal.transcript)}</div>` : ''}
                      ${meal.assumptions?.length ? `
                        <div>
                          <strong>Assumptions:</strong>
                          <ul style="margin:4px 0 0; padding-left:18px;">
                            ${meal.assumptions.map((a) => `<li>${escapeHtml(a)}</li>`).join('')}
                          </ul>
                        </div>
                      ` : ''}
                      <div>
                        <strong>Items:</strong>
                        <div class="bar-list" style="margin-top:6px; gap:6px;">
                          ${(meal.items || []).map((it) => {
                            const itIcon = it.icon || resolveFoodIcon(it.name, state.customFoods);
                            return `
                              <div class="date-bar small">
                                <span>${itIcon ? `${escapeHtml(itIcon)} ` : ''}${escapeHtml(it.name)} <span class="muted">(${escapeHtml(it.portionDescription || `${it.estimatedGrams}g`)})</span></span>
                                <span class="num"><strong>${Math.round((it.nutrients?.calories || 0) * ((meal.portionPercent ?? 100) / 100))} kcal</strong></span>
                              </div>
                            `;
                          }).join('')}
                        </div>
                      </div>
                    </div>
                  ` : ''}
                </article>
              `;
            }).join('')}
          </div>
        `}
      </div>
    `;

    this.bindEvents(dayMeals);
  }

  bindEvents(dayMeals) {
    this.container.querySelector('#btn-prev-day')?.addEventListener('click', () => {
      this.selectedDate = addDays(this.selectedDate, -1);
      this.render();
    });
    this.container.querySelector('#btn-next-day')?.addEventListener('click', () => {
      this.selectedDate = addDays(this.selectedDate, 1);
      this.render();
    });
    this.container.querySelector('#input-today-date')?.addEventListener('change', (e) => {
      if (e.target.value) {
        this.selectedDate = e.target.value;
        this.render();
      }
    });

    this.container.querySelector('#btn-toggle-today-micros')?.addEventListener('click', () => {
      this.showAllMicros = !this.showAllMicros;
      this.render();
    });

    this.container.querySelector('#btn-today-log-meal')?.addEventListener('click', () => this.ctx.navigate('log'));
    this.container.querySelector('#btn-empty-log')?.addEventListener('click', () => this.ctx.navigate('log'));
    this.container.querySelector('#btn-today-weigh-in')?.addEventListener('click', () => this.ctx.openWeighInModal());
    this.container.querySelector('#btn-today-supplements')?.addEventListener('click', () => this.ctx.openSupplementsModal());
    this.container.querySelector('#btn-today-manage-supps')?.addEventListener('click', () => this.ctx.openSupplementsModal());

    this.container.querySelectorAll('[data-toggle-meal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-toggle-meal');
        if (this.expandedMeals.has(id)) this.expandedMeals.delete(id);
        else this.expandedMeals.add(id);
        this.render();
      });
    });

    this.container.querySelectorAll('[data-edit-meal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-edit-meal');
        const meal = dayMeals.find((m) => m.id === id);
        if (meal) this.ctx.editMeal(meal);
      });
    });

    this.container.querySelectorAll('[data-delete-meal]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-delete-meal');
        if (confirm('Delete this meal?')) {
          await this.ctx.removeMeal(id);
        }
      });
    });
  }
}
