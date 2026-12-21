import {
  ACTIVITY_LEVELS,
  ALERT_SNOOZE_MS,
  DIETARY_PATTERNS,
  KCAL_PER_KG,
  KCAL_PER_LB,
  NUTRIENTS
} from './constants.js';
import {
  addDays,
  createEmptyNutrients,
  formatWeight,
  getMonthKey,
  getWeekStartKey,
  normalizeNutrients,
  parseLocalDateKey,
  roundTo,
  scaleNutrients,
  sumNutrientList,
  toLocalDateKey
} from './utils.js';

export function calculateBMR(profile) {
  const w = Number(profile.startingWeightKg) || 68;
  const h = Number(profile.heightCm) || 168;
  const age = Number(profile.age) || 32;
  let sexOffset = -78;
  if (profile.sex === 'male') sexOffset = 5;
  else if (profile.sex === 'female') sexOffset = -161;
  return Math.round(10 * w + 6.25 * h - 5 * age + sexOffset);
}

export function calculateTDEE(profile) {
  const bmr = calculateBMR(profile);
  const act = ACTIVITY_LEVELS.find((a) => a.id === profile.activityLevel) || ACTIVITY_LEVELS[2];
  return Math.round(bmr * act.multiplier);
}

export function calculateRecommendedTargets(profile) {
  const tdee = calculateTDEE(profile);
  const pace = Math.max(100, Math.min(1000, Number(profile.goalPaceKcal) || 400));
  const minSafe = profile.sex === 'male' ? 1500 : 1200;

  let calories = tdee;
  if (profile.weightGoal === 'lose') {
    calories = Math.max(minSafe, tdee - pace);
  } else if (profile.weightGoal === 'gain') {
    calories = tdee + pace;
  }

  const pattern = DIETARY_PATTERNS[profile.dietaryPattern] || DIETARY_PATTERNS.standard;
  const protein = Math.round((calories * pattern.proteinRatio) / 4);
  const carbs = Math.round((calories * pattern.carbsRatio) / 4);
  const fat = Math.round((calories * pattern.fatRatio) / 9);
  const saturatedFat = Math.round((calories * 0.10) / 9);

  const baseFiber = profile.sex === 'male' ? 34 : 26;
  const fiber = baseFiber + (pattern.fiberBonus || 0);
  const sugars = Math.round((calories * 0.10) / 4);

  const age = Number(profile.age) || 32;
  const ironBase = profile.sex === 'female' && age < 51 ? 18 : 8;
  const iron = roundTo(ironBase * (pattern.ironMultiplier || 1), 1);
  const calcium = age > 50 ? 1200 : 1000;
  const potassium = profile.sex === 'male' ? 3400 : 2600;
  const vitaminC = profile.sex === 'male' ? 90 : 75;
  const vitaminD = age > 70 ? 20 : 15;
  const vitaminB12 = 2.4;
  const sodium = 2300;

  return {
    calories,
    protein,
    carbs,
    fat,
    saturatedFat,
    fiber,
    sugars,
    sodium,
    potassium,
    calcium,
    iron,
    vitaminC,
    vitaminD,
    vitaminB12
  };
}

export function getEffectiveTargets(profile) {
  const recommended = calculateRecommendedTargets(profile);
  const overrides = profile?.targetOverrides || {};
  const effective = { ...recommended };
  for (const n of NUTRIENTS) {
    const val = overrides[n.key];
    if (val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val)) && Number(val) > 0) {
      effective[n.key] = roundTo(Number(val), n.decimals);
    }
  }
  return effective;
}

export function computeMealTotals(meal) {
  const itemSum = sumNutrientList((meal?.items || []).map((it) => it.nutrients || it));
  const portionFactor = (Number(meal?.portionPercent ?? 100) || 100) / 100;
  return scaleNutrients(itemSum, portionFactor);
}

export function computeDailySupplementTotals(profile) {
  const active = (profile?.dailySupplements || []).filter((s) => s && s.enabled !== false);
  if (!active.length) return createEmptyNutrients();
  return sumNutrientList(
    active.map((s) => {
      const qty = Math.max(0.25, Number(s.quantity) || 1);
      return scaleNutrients(normalizeNutrients(s.nutrients), qty);
    })
  );
}

export function aggregateByDay(meals = [], profile = null) {
  const map = new Map();
  for (const meal of meals) {
    const key = meal.dateKey || toLocalDateKey(meal.timestamp);
    if (!map.has(key)) {
      map.set(key, {
        dateKey: key,
        meals: [],
        totals: createEmptyNutrients()
      });
    }
    const bucket = map.get(key);
    bucket.meals.push(meal);
  }
  const suppTotals = profile ? computeDailySupplementTotals(profile) : null;
  const hasSupps = Boolean(suppTotals && Object.values(suppTotals).some((v) => v > 0));
  for (const bucket of map.values()) {
    bucket.meals.sort((a, b) => a.timestamp - b.timestamp);
    bucket.totals = sumNutrientList([
      ...bucket.meals.map((m) => computeMealTotals(m)),
      ...(hasSupps ? [suppTotals] : [])
    ]);
  }
  return map;
}

export function buildTimeSeries(meals = [], profile, granularity = 'daily', windowKey = 'all') {
  const dayMap = aggregateByDay(meals, profile);
  const todayKey = toLocalDateKey();
  const yesterdayKey = addDays(todayKey, -1);
  const loggedDates = Array.from(dayMap.entries())
    .filter(([, entry]) => entry.meals.length > 0)
    .map(([dk]) => dk)
    .sort();
  if (loggedDates.length === 0) return [];
  const earliestKey = loggedDates[0];

  if (granularity === 'daily') {
    const daysBackMap = { '7d': 7, '30d': 30, '90d': 90 };
    const daysBack = daysBackMap[windowKey] || null;
    const windowStart = daysBack ? addDays(todayKey, -daysBack) : earliestKey;
    const startKey = windowStart > earliestKey ? windowStart : earliestKey;

    return loggedDates
      .filter((dk) => dk >= startKey && dk <= yesterdayKey)
      .slice(-365)
      .map((dk) => ({
        key: dk,
        label: dk.slice(5),
        loggedDays: 1,
        totals: dayMap.get(dk).totals
      }));
  }

  if (granularity === 'weekly') {
    const thisWeekStart = getWeekStartKey(todayKey);
    const lastCompleteWeekStart = addDays(thisWeekStart, -7);
    const earliestWeekStart = getWeekStartKey(earliestKey);
    const firstCompleteWeekStart =
      earliestKey === earliestWeekStart ? earliestWeekStart : addDays(earliestWeekStart, 7);

    const weeksBackMap = { '7d': 7, '30d': 28, '90d': 91 };
    const weeksBack = weeksBackMap[windowKey] || null;
    const windowStart = weeksBack ? addDays(thisWeekStart, -weeksBack) : firstCompleteWeekStart;
    let startWeek = windowStart > firstCompleteWeekStart ? windowStart : firstCompleteWeekStart;
    const minStart = addDays(lastCompleteWeekStart, -51 * 7);
    if (startWeek < minStart) startWeek = minStart;
    if (startWeek > lastCompleteWeekStart) return [];

    const points = [];
    let cursor = startWeek;
    let guard = 0;
    while (cursor <= lastCompleteWeekStart && guard < 60) {
      const dayTotals = [];
      for (let d = 0; d < 7; d++) {
        const dk = addDays(cursor, d);
        const entry = dayMap.get(dk);
        if (entry && entry.meals.length > 0) dayTotals.push(entry.totals);
      }
      if (dayTotals.length > 0) {
        const sum = sumNutrientList(dayTotals);
        points.push({
          key: cursor,
          label: cursor.slice(5),
          loggedDays: dayTotals.length,
          totals: scaleNutrients(sum, 1 / dayTotals.length)
        });
      }
      cursor = addDays(cursor, 7);
      guard++;
    }
    return points;
  }

  // Monthly — strict full calendar months (1st to month-end)
  const [ty, tm] = todayKey.split('-').map(Number);
  const [ey, em, ed] = earliestKey.split('-').map(Number);
  const currentMonthIdx = ty * 12 + (tm - 1);
  const lastCompleteMonthIdx = currentMonthIdx - 1;
  const earliestMonthIdx = ey * 12 + (em - 1);
  const firstCompleteMonthIdx = ed === 1 ? earliestMonthIdx : earliestMonthIdx + 1;

  let windowStartIdx = firstCompleteMonthIdx;
  if (windowKey === '7d' || windowKey === '30d') windowStartIdx = lastCompleteMonthIdx;
  else if (windowKey === '90d') windowStartIdx = lastCompleteMonthIdx - 2;

  const startIdx = Math.max(firstCompleteMonthIdx, windowStartIdx, lastCompleteMonthIdx - 23);
  if (startIdx > lastCompleteMonthIdx) return [];

  const byMonth = new Map();
  for (const dk of loggedDates) {
    const mk = getMonthKey(dk);
    if (!byMonth.has(mk)) byMonth.set(mk, []);
    byMonth.get(mk).push(dayMap.get(dk).totals);
  }

  const points = [];
  for (let idx = startIdx; idx <= lastCompleteMonthIdx; idx++) {
    const y = Math.floor(idx / 12);
    const m0 = idx % 12;
    const mKey = `${y}-${String(m0 + 1).padStart(2, '0')}`;
    const dayTotals = byMonth.get(mKey);
    if (!dayTotals || dayTotals.length === 0) continue;
    const label = new Date(y, m0, 1, 12, 0, 0).toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
    const sum = sumNutrientList(dayTotals);
    points.push({
      key: mKey,
      label,
      loggedDays: dayTotals.length,
      totals: scaleNutrients(sum, 1 / dayTotals.length)
    });
  }
  return points;
}

export function computeWeightEstimates(meals = [], weighIns = [], profile) {
  const tdee = calculateTDEE(profile);
  const dayMap = aggregateByDay(meals, profile);
  const todayKey = toLocalDateKey();

  const sortedLoggedDays = Array.from(dayMap.values())
    .filter((d) => d.meals.length > 0)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const sortedWeighIns = [...weighIns].sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  const calcWindow = (daysBack) => {
    const cutoff = daysBack ? addDays(todayKey, -(daysBack - 1)) : null;
    const filtered = cutoff
      ? sortedLoggedDays.filter((d) => d.dateKey >= cutoff && d.dateKey <= todayKey)
      : sortedLoggedDays;
    let balanceKcal = 0;
    for (const d of filtered) {
      balanceKcal += (d.totals.calories || 0) - tdee;
    }
    const loggedDays = filtered.length;
    return {
      loggedDays,
      windowDays: daysBack || sortedLoggedDays.length,
      cumulativeBalanceKcal: Math.round(balanceKcal),
      avgDailyBalanceKcal: loggedDays > 0 ? Math.round(balanceKcal / loggedDays) : 0,
      estimatedDeltaKg: roundTo(balanceKcal / KCAL_PER_KG, 2),
      estimatedDeltaLbs: roundTo(balanceKcal / KCAL_PER_LB, 2)
    };
  };

  // Build day-by-day predicted vs actual weight series
  const allDates = [
    ...sortedLoggedDays.map((d) => d.dateKey),
    ...sortedWeighIns.map((w) => w.dateKey)
  ].sort();

  const startDate = allDates.length > 0 ? allDates[0] : addDays(todayKey, -13);
  const baselineKg =
    sortedWeighIns.length > 0
      ? Number(sortedWeighIns[0].weightKg)
      : Number(profile.startingWeightKg) || 68;

  const weighInByDate = new Map();
  for (const w of sortedWeighIns) {
    weighInByDate.set(w.dateKey, Number(w.weightKg));
  }

  const series = [];
  let runningKg = baselineKg;
  let cursor = startDate;
  let guard = 0;
  while (cursor <= todayKey && guard < 730) {
    const dayEntry = dayMap.get(cursor);
    if (dayEntry && dayEntry.meals.length > 0) {
      runningKg += (dayEntry.totals.calories - tdee) / KCAL_PER_KG;
    }
    series.push({
      dateKey: cursor,
      label: cursor.slice(5),
      predictedKg: roundTo(runningKg, 2),
      actualKg: weighInByDate.has(cursor) ? roundTo(weighInByDate.get(cursor), 2) : null
    });
    cursor = addDays(cursor, 1);
    guard++;
  }

  return {
    tdee,
    baselineKg,
    latestActualKg: sortedWeighIns.length > 0 ? sortedWeighIns[sortedWeighIns.length - 1].weightKg : null,
    latestPredictedKg: series.length > 0 ? series[series.length - 1].predictedKg : baselineKg,
    windows: {
      '7d': calcWindow(7),
      '30d': calcWindow(30),
      all: calcWindow(null)
    },
    series
  };
}

export function computeLoggedDayAverages(meals = [], profile, windowKey = 'all', { excludeToday = true } = {}) {
  const dayMap = aggregateByDay(meals, profile);
  const todayKey = toLocalDateKey();

  const daysBackMap = { '7d': 7, '30d': 30, '90d': 90 };
  const daysBack = daysBackMap[windowKey] || null;
  const cutoff = daysBack ? addDays(todayKey, excludeToday ? -daysBack : -(daysBack - 1)) : null;

  const filtered = Array.from(dayMap.values()).filter((d) => {
    if (!d.meals || d.meals.length === 0) return false;
    if (excludeToday ? d.dateKey >= todayKey : d.dateKey > todayKey) return false;
    if (cutoff && d.dateKey < cutoff) return false;
    return true;
  });

  if (filtered.length === 0) {
    const emptyAverages = {};
    for (const n of NUTRIENTS) emptyAverages[n.key] = null;
    return {
      loggedDays: 0,
      calories: null,
      protein: null,
      carbs: null,
      fat: null,
      proteinPct: null,
      carbsPct: null,
      fatPct: null,
      averages: emptyAverages
    };
  }

  const count = filtered.length;
  const averages = {};
  for (const n of NUTRIENTS) {
    const sum = filtered.reduce((acc, d) => acc + (d.totals[n.key] || 0), 0);
    averages[n.key] = roundTo(sum / count, n.decimals);
  }

  const protein = averages.protein;
  const carbs = averages.carbs;
  const fat = averages.fat;
  const macroKcal = protein * 4 + carbs * 4 + fat * 9;

  return {
    loggedDays: count,
    calories: Math.round(averages.calories),
    protein,
    carbs,
    fat,
    proteinPct: macroKcal > 0 ? Math.round(((protein * 4) / macroKcal) * 100) : 0,
    carbsPct: macroKcal > 0 ? Math.round(((carbs * 4) / macroKcal) * 100) : 0,
    fatPct: macroKcal > 0 ? Math.round(((fat * 9) / macroKcal) * 100) : 0,
    averages
  };
}

export function buildActualWeightSeries(weighIns = [], windowKey = 'all') {
  const todayKey = toLocalDateKey();
  const daysBackMap = { '7d': 6, '30d': 29, '90d': 89 };
  const daysBack = daysBackMap[windowKey] ?? null;
  const cutoff = daysBack !== null ? addDays(todayKey, -daysBack) : null;

  // Deduplicate by dateKey, keeping the latest entry by timestamp
  const byDate = new Map();
  for (const w of weighIns || []) {
    if (!w || !w.dateKey) continue;
    const kg = Number(w.weightKg);
    if (!Number.isFinite(kg) || kg <= 0) continue;
    const prev = byDate.get(w.dateKey);
    if (!prev || (Number(w.timestamp) || 0) >= (Number(prev.timestamp) || 0)) {
      byDate.set(w.dateKey, w);
    }
  }

  const points = Array.from(byDate.values())
    .filter((w) => (!cutoff || w.dateKey >= cutoff) && w.dateKey <= todayKey)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey))
    .map((w) => ({
      dateKey: w.dateKey,
      label: w.dateKey.slice(5),
      weightKg: roundTo(Number(w.weightKg), 2),
      note: w.note || ''
    }));

  const count = points.length;
  const firstKg = count > 0 ? points[0].weightKg : null;
  const latestKg = count > 0 ? points[count - 1].weightKg : null;
  const deltaKg = count >= 2 ? roundTo(latestKg - firstKg, 2) : null;

  return { points, count, firstKg, latestKg, deltaKg };
}

export function getAlertId(kind, key) {
  return `${kind}:${key}`;
}

export function isAlertSnoozed(dismissedMap = {}, id, now = Date.now()) {
  const ts = Number(dismissedMap?.[id]);
  return Number.isFinite(ts) && ts > 0 && (now - ts) < ALERT_SNOOZE_MS;
}

export function getSnoozeRemainingDays(dismissedMap = {}, id, now = Date.now()) {
  const ts = Number(dismissedMap?.[id]);
  if (!Number.isFinite(ts) || ts <= 0) return 0;
  const remMs = ALERT_SNOOZE_MS - (now - ts);
  if (remMs <= 0) return 0;
  return Math.max(1, Math.ceil(remMs / 86400000));
}

export function evaluateNutritionalFlags(meals = [], profile, weighIns = []) {
  const dayMap = aggregateByDay(meals, profile);
  const todayKey = toLocalDateKey();
  const yesterdayKey = addDays(todayKey, -1);
  const targets = getEffectiveTargets(profile);
  const tdee = calculateTDEE(profile);
  const pattern = DIETARY_PATTERNS[profile.dietaryPattern] || DIETARY_PATTERNS.standard;

  const getCompletedWindowDays = (n) => {
    const out = [];
    for (let i = n; i >= 1; i--) {
      const dk = addDays(todayKey, -i);
      const entry = dayMap.get(dk);
      if (entry && entry.meals.length > 0) out.push(entry);
    }
    return out;
  };

  const days3 = getCompletedWindowDays(3);
  const days7 = getCompletedWindowDays(7);

  const avgOf = (entries, key) => {
    if (!entries.length) return null;
    const sum = entries.reduce((acc, e) => acc + (e.totals[key] || 0), 0);
    return sum / entries.length;
  };

  const fmtAvgParts = (a3, a7, unitSuffix = '') => {
    const parts = [];
    if (a3 !== null) parts.push(`3d avg: ${Math.round(a3)}${unitSuffix}`);
    if (a7 !== null) parts.push(`7d avg: ${Math.round(a7)}${unitSuffix}`);
    return parts.join(' • ');
  };

  const deficiencies = [];
  const excesses = [];
  const streaks = [];

  const has3 = days3.length >= 2;
  const has7 = days7.length >= 3;

  // Deficiency checks
  const deficiencySpecs = [
    { key: 'protein', label: 'Protein', unit: 'g', threshold: 0.78 },
    { key: 'fiber', label: 'Dietary Fiber', unit: 'g', threshold: 0.75 },
    { key: 'iron', label: 'Iron', unit: 'mg', threshold: 0.75 },
    { key: 'vitaminB12', label: 'Vitamin B12', unit: 'mcg', threshold: 0.75 },
    { key: 'calcium', label: 'Calcium', unit: 'mg', threshold: 0.75 },
    { key: 'potassium', label: 'Potassium', unit: 'mg', threshold: 0.75 },
    { key: 'vitaminC', label: 'Vitamin C', unit: 'mg', threshold: 0.75 },
    { key: 'vitaminD', label: 'Vitamin D', unit: 'mcg', threshold: 0.70 }
  ];

  for (const spec of deficiencySpecs) {
    const target = targets[spec.key];
    if (!target) continue;
    const avg3 = has3 ? avgOf(days3, spec.key) : null;
    const avg7 = has7 ? avgOf(days7, spec.key) : null;
    const low3 = avg3 !== null && avg3 < target * spec.threshold;
    const low7 = avg7 !== null && avg7 < target * spec.threshold;

    if (low3 || low7) {
      const activeAvg = low7 ? avg7 : avg3;
      const pct = Math.round((activeAvg / target) * 100);
      deficiencies.push({
        key: spec.key,
        label: spec.label,
        unit: spec.unit,
        target,
        avg3: avg3 !== null ? roundTo(avg3, 1) : null,
        avg7: avg7 !== null ? roundTo(avg7, 1) : null,
        pct,
        windowLabel: low3 && low7 ? '3-day & 7-day' : low7 ? '7-day' : '3-day',
        severity: pct < 55 ? 'high' : 'moderate',
        suggestions: pattern.suggestions?.[spec.key] || DIETARY_PATTERNS.standard.suggestions[spec.key]
      });
    }
  }

  // Excess checks
  const excessSpecs = [
    { key: 'sodium', label: 'Sodium', unit: 'mg', ratio: 1.08 },
    { key: 'saturatedFat', label: 'Saturated Fat', unit: 'g', ratio: 1.15 },
    { key: 'sugars', label: 'Total Sugars', unit: 'g', ratio: 1.15 }
  ];

  for (const spec of excessSpecs) {
    const limit = targets[spec.key];
    if (!limit) continue;
    const avg3 = has3 ? avgOf(days3, spec.key) : null;
    const avg7 = has7 ? avgOf(days7, spec.key) : null;
    const high3 = avg3 !== null && avg3 > limit * spec.ratio;
    const high7 = avg7 !== null && avg7 > limit * spec.ratio;

    if (high3 || high7) {
      const activeAvg = high7 ? avg7 : avg3;
      const pct = Math.round((activeAvg / limit) * 100);
      excesses.push({
        key: spec.key,
        label: spec.label,
        unit: spec.unit,
        limit,
        avg3: avg3 !== null ? roundTo(avg3, 1) : null,
        avg7: avg7 !== null ? roundTo(avg7, 1) : null,
        pct,
        windowLabel: high3 && high7 ? '3-day & 7-day' : high7 ? '7-day' : '3-day',
        advice:
          spec.key === 'sodium'
            ? 'Swap packaged sauces/deli meats for fresh herbs, lemon, and potassium-rich whole foods.'
            : spec.key === 'saturatedFat'
              ? 'Shift toward olive oil, nuts, avocado, and leaner protein cuts.'
              : 'Replace sweetened drinks or desserts with whole fruit and unsweetened yogurt.'
      });
    }
  }

  // Extreme deficit / surplus (> 1 kg or ~2 lbs per week => ~1100 kcal/day; flag at > 1000 kcal/day)
  // Plus Calorie Goal Drift when not extreme
  const calAvg3 = has3 ? avgOf(days3, 'calories') : null;
  const calAvg7 = has7 ? avgOf(days7, 'calories') : null;
  const bal3 = calAvg3 !== null ? calAvg3 - tdee : null;
  const bal7 = calAvg7 !== null ? calAvg7 - tdee : null;
  const weightGoal = profile?.weightGoal || 'maintain';

  if ((bal3 !== null && bal3 < -1000) || (bal7 !== null && bal7 < -1000)) {
    const activeBal = bal7 !== null && bal7 < -1000 ? bal7 : bal3;
    excesses.push({
      key: 'extremeDeficit',
      label: 'Extreme Calorie Deficit Rate',
      unit: 'kcal/day',
      limit: tdee,
      avg3: calAvg3 !== null ? Math.round(calAvg3) : null,
      avg7: calAvg7 !== null ? Math.round(calAvg7) : null,
      pct: Math.round((Math.abs(activeBal) / 1100) * 100),
      windowLabel: bal3 !== null && bal3 < -1000 && bal7 !== null && bal7 < -1000 ? '3-day & 7-day' : bal7 !== null && bal7 < -1000 ? '7-day' : '3-day',
      summaryText: `${fmtAvgParts(calAvg3, calAvg7, ' kcal')} (TDEE: ${tdee} kcal)`,
      advice: `Your average deficit (${Math.round(activeBal)} kcal/day vs. ${tdee} kcal TDEE) exceeds a 1 kg / 2 lb per week pace. Consider adding nutrient-dense meals to protect muscle mass and energy.`
    });
  } else if ((bal3 !== null && bal3 > 1000) || (bal7 !== null && bal7 > 1000)) {
    const activeBal = bal7 !== null && bal7 > 1000 ? bal7 : bal3;
    excesses.push({
      key: 'extremeSurplus',
      label: 'Extreme Calorie Surplus Rate',
      unit: 'kcal/day',
      limit: tdee,
      avg3: calAvg3 !== null ? Math.round(calAvg3) : null,
      avg7: calAvg7 !== null ? Math.round(calAvg7) : null,
      pct: Math.round((activeBal / 1100) * 100),
      windowLabel: bal3 !== null && bal3 > 1000 && bal7 !== null && bal7 > 1000 ? '3-day & 7-day' : bal7 !== null && bal7 > 1000 ? '7-day' : '3-day',
      summaryText: `${fmtAvgParts(calAvg3, calAvg7, ' kcal')} (TDEE: ${tdee} kcal)`,
      advice: `Your average surplus (+${Math.round(activeBal)} kcal/day vs. ${tdee} kcal TDEE) exceeds a 1 kg / 2 lb per week gain pace.`
    });
  } else if (targets.calories > 0) {
    const goal = targets.calories;
    const aboveRatio = weightGoal === 'gain' ? 1.15 : 1.10;
    const belowRatio = weightGoal === 'lose' ? 0.80 : 0.90;

    const above3 = calAvg3 !== null && calAvg3 > goal * aboveRatio && (calAvg3 - goal) >= 150;
    const above7 = calAvg7 !== null && calAvg7 > goal * aboveRatio && (calAvg7 - goal) >= 150;
    const below3 = calAvg3 !== null && calAvg3 < goal * belowRatio && (goal - calAvg3) >= 150;
    const below7 = calAvg7 !== null && calAvg7 < goal * belowRatio && (goal - calAvg7) >= 150;

    if (above3 || above7) {
      const activeAvg = above7 ? calAvg7 : calAvg3;
      const diff = Math.round(activeAvg - goal);
      const goalLabel = weightGoal === 'lose' ? 'weight-loss' : weightGoal === 'gain' ? 'weight-gain' : 'maintenance';
      excesses.push({
        key: 'calorieAboveGoal',
        label: 'Above Daily Calorie Goal',
        unit: 'kcal',
        limit: goal,
        avg3: calAvg3 !== null ? Math.round(calAvg3) : null,
        avg7: calAvg7 !== null ? Math.round(calAvg7) : null,
        pct: Math.round((activeAvg / goal) * 100),
        windowLabel: above3 && above7 ? '3-day & 7-day' : above7 ? '7-day' : '3-day',
        summaryText: `${fmtAvgParts(calAvg3, calAvg7, ' kcal')} vs goal ${goal} kcal (${Math.round((activeAvg / goal) * 100)}%)`,
        advice: `Averaging +${diff} kcal/day above your ${goalLabel} goal. Trimming snacks, drinks, or cooking oils slightly can bring your pace back on target.`
      });
    } else if (below3 || below7) {
      const activeAvg = below7 ? calAvg7 : calAvg3;
      const diff = Math.round(goal - activeAvg);
      const goalLabel = weightGoal === 'lose' ? 'weight-loss' : weightGoal === 'gain' ? 'weight-gain' : 'maintenance';
      excesses.push({
        key: 'calorieBelowGoal',
        label: 'Below Daily Calorie Goal',
        unit: 'kcal',
        limit: goal,
        avg3: calAvg3 !== null ? Math.round(calAvg3) : null,
        avg7: calAvg7 !== null ? Math.round(calAvg7) : null,
        pct: Math.round((activeAvg / goal) * 100),
        windowLabel: below3 && below7 ? '3-day & 7-day' : below7 ? '7-day' : '3-day',
        summaryText: `${fmtAvgParts(calAvg3, calAvg7, ' kcal')} vs goal ${goal} kcal (${Math.round((activeAvg / goal) * 100)}%)`,
        advice: `Averaging ${diff} kcal/day below your ${goalLabel} goal. Consider adding a balanced meal or protein-rich snack if you are feeling low on energy or hungry.`
      });
    }
  }

  // Weight Trend vs. Goal (last 21 days)
  const weightCutoff = addDays(todayKey, -21);
  const weightPoints = buildActualWeightSeries(weighIns, '30d').points.filter((p) => p.dateKey >= weightCutoff);
  if (weightPoints.length >= 2) {
    const firstPt = weightPoints[0];
    const lastPt = weightPoints[weightPoints.length - 1];
    const spanDays = Math.round((parseLocalDateKey(lastPt.dateKey) - parseLocalDateKey(firstPt.dateKey)) / 86400000);
    if (spanDays >= 5) {
      const startKg = weightPoints.length >= 4
        ? (weightPoints[0].weightKg + weightPoints[1].weightKg) / 2
        : firstPt.weightKg;
      const endKg = weightPoints.length >= 4
        ? (weightPoints[weightPoints.length - 1].weightKg + weightPoints[weightPoints.length - 2].weightKg) / 2
        : lastPt.weightKg;
      const deltaKg = roundTo(endKg - startKg, 2);
      const weeklyRateKg = roundTo((deltaKg / spanDays) * 7, 2);
      const unitSystem = profile?.unitSystem || 'metric';
      const deltaLabel = formatWeight(deltaKg, unitSystem, true);
      const rateLabel = formatWeight(weeklyRateKg, unitSystem, true);
      const summaryText = `${deltaLabel} over ${spanDays}d (${rateLabel}/wk • ${weightPoints.length} weigh-ins)`;

      if (weightGoal === 'lose' && deltaKg >= 0.4 && weeklyRateKg >= 0.25) {
        excesses.push({
          key: 'weightTrendUp',
          label: 'Weight Trending Up vs. Loss Goal',
          unit: '',
          limit: null,
          avg3: null,
          avg7: null,
          pct: null,
          windowLabel: `${spanDays}-day trend`,
          summaryText,
          advice: 'Your logged weight is rising despite a weight-loss goal. Check Trends to see if average intake, portion sizes, or water retention explain the shift.'
        });
      } else if (weightGoal === 'gain' && deltaKg <= -0.4 && weeklyRateKg <= -0.25) {
        excesses.push({
          key: 'weightTrendDown',
          label: 'Weight Trending Down vs. Gain Goal',
          unit: '',
          limit: null,
          avg3: null,
          avg7: null,
          pct: null,
          windowLabel: `${spanDays}-day trend`,
          summaryText,
          advice: 'Your logged weight is declining despite a weight-gain goal. Consider adding calorie-dense whole foods or adjusting your daily target.'
        });
      } else if (weightGoal === 'maintain' && Math.abs(deltaKg) >= 0.8 && Math.abs(weeklyRateKg) >= 0.4) {
        excesses.push({
          key: 'weightTrendDrift',
          label: deltaKg > 0 ? 'Weight Drifting Up vs. Maintenance' : 'Weight Drifting Down vs. Maintenance',
          unit: '',
          limit: null,
          avg3: null,
          avg7: null,
          pct: null,
          windowLabel: `${spanDays}-day trend`,
          summaryText,
          advice: 'Your recent weight trend has shifted noticeably from maintenance. Review Trends if you would like to recalibrate portions or your TDEE.'
        });
      } else if (weightGoal === 'lose' && deltaKg <= -0.3 && deltaKg >= -2.5) {
        streaks.push({
          title: 'Weight Loss On Track',
          detail: `Down ${formatWeight(Math.abs(deltaKg), unitSystem)} over the last ${spanDays} days (${rateLabel}/wk across ${weightPoints.length} weigh-ins).`
        });
      } else if (weightGoal === 'gain' && deltaKg >= 0.3 && deltaKg <= 2.5) {
        streaks.push({
          title: 'Weight Gain On Track',
          detail: `Up ${formatWeight(Math.abs(deltaKg), unitSystem)} over the last ${spanDays} days (${rateLabel}/wk across ${weightPoints.length} weigh-ins).`
        });
      }
    }
  }

  // Positive Streaks (logging streak includes today if logged; goal streaks use completed days only)
  let loggingStreak = 0;
  let cursor = dayMap.has(todayKey) ? todayKey : yesterdayKey;
  while (dayMap.has(cursor) && dayMap.get(cursor).meals.length > 0 && loggingStreak < 365) {
    loggingStreak++;
    cursor = addDays(cursor, -1);
  }
  if (loggingStreak >= 2) {
    streaks.push({
      title: `${loggingStreak}-Day Logging Streak`,
      detail: 'Consistent meal tracking improves energy balance and micronutrient accuracy.'
    });
  }

  const countStreak = (predicate) => {
    let count = 0;
    let d = yesterdayKey;
    while (dayMap.has(d) && dayMap.get(d).meals.length > 0 && count < 365) {
      if (predicate(dayMap.get(d).totals)) count++;
      else break;
      d = addDays(d, -1);
    }
    return count;
  };

  const proteinStreak = countStreak((t) => t.protein >= targets.protein * 0.9);
  if (proteinStreak >= 2) {
    streaks.push({
      title: `${proteinStreak}-Day Protein Goal Streak`,
      detail: `Reached ≥90% of your ${targets.protein}g daily protein target.`
    });
  }

  const fiberStreak = countStreak((t) => t.fiber >= targets.fiber * 0.85);
  if (fiberStreak >= 2) {
    streaks.push({
      title: `${fiberStreak}-Day Fiber Streak`,
      detail: `Reached ≥85% of your ${targets.fiber}g daily fiber target.`
    });
  }

  const sodiumStreak = countStreak((t) => t.sodium > 0 && t.sodium <= targets.sodium);
  if (sodiumStreak >= 2) {
    streaks.push({
      title: `${sodiumStreak}-Day Heart-Smart Sodium Streak`,
      detail: `Stayed within your ${targets.sodium}mg sodium limit.`
    });
  }

  const calStreak = countStreak(
    (t) => t.calories >= targets.calories * 0.88 && t.calories <= targets.calories * 1.12
  );
  if (calStreak >= 2) {
    streaks.push({
      title: `${calStreak}-Day Calorie Target Streak`,
      detail: `Stayed within ±12% of your ${targets.calories} kcal daily goal.`
    });
  }

  return {
    deficiencies,
    excesses,
    streaks,
    meta: {
      loggedDays3: days3.length,
      loggedDays7: days7.length,
      dietaryPatternLabel: pattern.label,
      enoughData: has3 || has7 || excesses.length > 0,
      activeSupplementsCount: (profile?.dailySupplements || []).filter((s) => s && s.enabled !== false).length
    }
  };
}
