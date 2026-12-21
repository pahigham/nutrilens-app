import { DEFAULT_GEMINI_MODEL, DEPRECATED_GEMINI_MODELS, DIETARY_PATTERNS } from './constants.js';
import { addDays, formatDateFull, generateId, normalizeNutrients, parseLocalDateKey, toLocalDateKey } from './utils.js';

export const MEAL_ANALYSIS_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['mealName', 'suggestedMealType', 'confidence', 'confidenceReason', 'transcribedAudio', 'assumptions', 'items'],
  properties: {
    mealName: { type: 'STRING' },
    suggestedMealType: { type: 'STRING', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
    confidenceReason: { type: 'STRING' },
    transcribedAudio: { type: 'STRING' },
    assumptions: {
      type: 'ARRAY',
      items: { type: 'STRING' }
    },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: [
          'name', 'portionDescription', 'estimatedGrams',
          'calories', 'protein', 'carbs', 'fat', 'saturatedFat', 'fiber', 'sugars',
          'sodium', 'potassium', 'calcium', 'iron', 'vitaminC', 'vitaminD', 'vitaminB12'
        ],
        properties: {
          name: { type: 'STRING' },
          portionDescription: { type: 'STRING' },
          estimatedGrams: { type: 'NUMBER' },
          calories: { type: 'NUMBER' },
          protein: { type: 'NUMBER' },
          carbs: { type: 'NUMBER' },
          fat: { type: 'NUMBER' },
          saturatedFat: { type: 'NUMBER' },
          fiber: { type: 'NUMBER' },
          sugars: { type: 'NUMBER' },
          sodium: { type: 'NUMBER' },
          potassium: { type: 'NUMBER' },
          calcium: { type: 'NUMBER' },
          iron: { type: 'NUMBER' },
          vitaminC: { type: 'NUMBER' },
          vitaminD: { type: 'NUMBER' },
          vitaminB12: { type: 'NUMBER' }
        }
      }
    },
    learnedNotes: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['foodName', 'referencePortion', 'note'],
        properties: {
          foodName: { type: 'STRING' },
          referencePortion: { type: 'STRING' },
          note: { type: 'STRING' }
        }
      }
    }
  }
};

function extractResponseJson(apiResponse) {
  const candidate = apiResponse?.candidates?.[0];
  if (!candidate) {
    throw new Error('Gemini returned no candidates. Please check your API key and inputs.');
  }
  const parts = candidate.content?.parts || [];
  // Filter out thought parts if a thinking model returns them
  const rawText = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join('')
    .trim();

  if (!rawText) {
    throw new Error('Gemini returned an empty response.');
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  return JSON.parse(cleaned);
}

function normalizeParsedAnalysis(parsed) {
  const items = (Array.isArray(parsed.items) ? parsed.items : []).map((it) => ({
    id: generateId('item'),
    name: String(it.name || 'Food Item').trim(),
    portionDescription: String(it.portionDescription || '1 serving').trim(),
    estimatedGrams: Math.max(0, Math.round(Number(it.estimatedGrams) || 0)),
    nutrients: normalizeNutrients(it)
  }));

  const learnedNotes = (Array.isArray(parsed.learnedNotes) ? parsed.learnedNotes : [])
    .map((ln) => ({
      foodName: String(ln?.foodName || '').trim(),
      referencePortion: String(ln?.referencePortion || '100g').trim(),
      note: String(ln?.note || '').trim()
    }))
    .filter((ln) => ln.foodName && ln.note)
    .slice(0, 6);

  return {
    mealName: String(parsed.mealName || 'Logged Meal').trim(),
    suggestedMealType: ['breakfast', 'lunch', 'dinner', 'snack'].includes(parsed.suggestedMealType)
      ? parsed.suggestedMealType
      : 'snack',
    confidence: ['high', 'medium', 'low'].includes(parsed.confidence) ? parsed.confidence : 'medium',
    confidenceReason: String(parsed.confidenceReason || '').trim(),
    transcribedAudio: String(parsed.transcribedAudio || '').trim(),
    assumptions: Array.isArray(parsed.assumptions)
      ? parsed.assumptions.map((a) => String(a).trim()).filter(Boolean)
      : [],
    items,
    learnedNotes
  };
}

const MEMORY_STOP_WORDS = new Set([
  'the', 'and', 'with', 'for', 'had', 'ate', 'some', 'cup', 'cups', 'bowl', 'plate',
  'glass', 'slice', 'slices', 'piece', 'pieces', 'meal', 'breakfast', 'lunch', 'dinner',
  'snack', 'food', 'have', 'having', 'just', 'very', 'about', 'from', 'that', 'this',
  'also', 'plus', 'one', 'two', 'three', 'half', 'quarter', 'small', 'medium', 'large',
  'oz', 'ml', 'g', 'gram', 'grams', 'tbsp', 'tsp'
]);

function extractKeywords(text = '') {
  const words = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !MEMORY_STOP_WORDS.has(w));
  return [...new Set(words)];
}

const MONTH_NAME_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

const WEEKDAY_NAME_MAP = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thur: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6
};

const NUMBER_WORD_MAP = {
  a: 1, an: 1, one: 1,
  two: 2, three: 3, four: 4, five: 5,
  six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fourteen: 14
};

function buildValidDateKey(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return toLocalDateKey(d);
}

function resolveMonthDayWithoutYear(month, day, todayKey) {
  const todayDate = parseLocalDateKey(todayKey);
  const currentYear = todayDate.getFullYear();
  const candidate = buildValidDateKey(currentYear, month, day);
  if (candidate && candidate <= todayKey) return candidate;
  const prevYearCandidate = buildValidDateKey(currentYear - 1, month, day);
  if (prevYearCandidate) return prevYearCandidate;
  if (month === 2 && day === 29) {
    for (let offset = 2; offset <= 4; offset++) {
      const leapCandidate = buildValidDateKey(currentYear - offset, 2, 29);
      if (leapCandidate) return leapCandidate;
    }
  }
  return null;
}

export function extractMentionedDateKeys(text = '', todayKey = toLocalDateKey(), availableDateKeys = null) {
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return [];

  const seen = new Set();
  const results = [];
  const addKey = (k) => {
    if (k && !seen.has(k) && results.length < 6) {
      seen.add(k);
      results.push(k);
    }
  };

  // 1. Relative keywords
  let relText = raw;
  if (/\bday before yesterday\b/.test(relText)) {
    addKey(addDays(todayKey, -2));
    relText = relText.replace(/\bday before yesterday\b/g, ' ');
  }
  if (/\byesterday\b/.test(relText)) {
    addKey(addDays(todayKey, -1));
  }
  if (/\b(?:today|this morning|earlier today)\b/.test(relText)) {
    addKey(todayKey);
  }

  const daysAgoRe = /\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|fourteen)\s+days?\s+ago\b/g;
  let m;
  while ((m = daysAgoRe.exec(raw)) !== null) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORD_MAP[m[1]];
    if (n >= 1 && n <= 365) addKey(addDays(todayKey, -n));
  }

  const weeksAgoRe = /\b(\d{1,2}|a|an|one|two|three|four)\s+weeks?\s+ago\b/g;
  while ((m = weeksAgoRe.exec(raw)) !== null) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORD_MAP[m[1]];
    if (n >= 1 && n <= 52) addKey(addDays(todayKey, -n * 7));
  }

  // 2. Weekdays (avoid false positives like "sun-dried" or "sat fat")
  const todayDate = parseLocalDateKey(todayKey);
  const todayDow = todayDate.getDay();

  const fullWeekdayRe = /\b(?:(last|this|on)\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/g;
  while ((m = fullWeekdayRe.exec(raw)) !== null) {
    const qualifier = m[1] || '';
    const targetDow = WEEKDAY_NAME_MAP[m[2]];
    let diff = (todayDow - targetDow + 7) % 7;
    if (diff === 0 && qualifier !== 'this') diff = 7;
    addKey(addDays(todayKey, -diff));
  }

  const abbrWeekdayRe = /\b(last|this|on)\s+(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\b/g;
  while ((m = abbrWeekdayRe.exec(raw)) !== null) {
    const qualifier = m[1];
    const targetDow = WEEKDAY_NAME_MAP[m[2]];
    let diff = (todayDow - targetDow + 7) % 7;
    if (diff === 0 && qualifier !== 'this') diff = 7;
    addKey(addDays(todayKey, -diff));
  }

  // 3. Month-name dates
  const dayMonthRe = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:[\s,]+(\d{2,4}))?\b/g;
  while ((m = dayMonthRe.exec(raw)) !== null) {
    const day = Number(m[1]);
    const month = MONTH_NAME_MAP[m[2]];
    const yearStr = m[3];
    if (yearStr) {
      let yr = Number(yearStr);
      if (yr < 100) yr += 2000;
      addKey(buildValidDateKey(yr, month, day));
    } else {
      addKey(resolveMonthDayWithoutYear(month, day, todayKey));
    }
  }

  const monthDayRe = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:[\s,]+(\d{2,4}))?\b/g;
  while ((m = monthDayRe.exec(raw)) !== null) {
    const month = MONTH_NAME_MAP[m[1]];
    const day = Number(m[2]);
    const yearStr = m[3];
    if (yearStr) {
      let yr = Number(yearStr);
      if (yr < 100) yr += 2000;
      addKey(buildValidDateKey(yr, month, day));
    } else {
      addKey(resolveMonthDayWithoutYear(month, day, todayKey));
    }
  }

  // 4. Ordinal day-of-month without month name (skip when followed by a month name)
  const ordinalDayRe = /\b(?:on|from|of)\s+the\s+(\d{1,2})(?:st|nd|rd|th)\b(?!\s+(?:of\s+)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/g;
  while ((m = ordinalDayRe.exec(raw)) !== null) {
    const day = Number(m[1]);
    let yr = todayDate.getFullYear();
    let mo = todayDate.getMonth() + 1;
    if (day > todayDate.getDate()) {
      mo -= 1;
      if (mo < 1) {
        mo = 12;
        yr -= 1;
      }
    }
    addKey(buildValidDateKey(yr, mo, day));
  }

  // 5. ISO numeric dates (YYYY-MM-DD)
  const isoDateRe = /\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/g;
  while ((m = isoDateRe.exec(raw)) !== null) {
    addKey(buildValidDateKey(Number(m[1]), Number(m[2]), Number(m[3])));
  }

  // 6. Slash/dash numeric dates (smart UK DD/MM + US MM/DD, ignoring fractions like 1/2 cup)
  const slashDateRe = /(?:^|[\s,(])((?:on|from|date|dated)\s+)?(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?(?=$|[\s,.)!?])/g;
  while ((m = slashDateRe.exec(raw)) !== null) {
    const hasPrep = Boolean(m[1]);
    const a = Number(m[2]);
    const b = Number(m[3]);
    const yearStr = m[4];
    if (!yearStr && !hasPrep && a <= 12 && b <= 12) continue;

    let yr = null;
    if (yearStr) {
      yr = Number(yearStr);
      if (yr < 100) yr += 2000;
    }

    if (a > 12) {
      addKey(yr !== null ? buildValidDateKey(yr, b, a) : resolveMonthDayWithoutYear(b, a, todayKey));
    } else if (b > 12) {
      addKey(yr !== null ? buildValidDateKey(yr, a, b) : resolveMonthDayWithoutYear(a, b, todayKey));
    } else {
      const ukKey = yr !== null ? buildValidDateKey(yr, b, a) : resolveMonthDayWithoutYear(b, a, todayKey);
      const usKey = yr !== null ? buildValidDateKey(yr, a, b) : resolveMonthDayWithoutYear(a, b, todayKey);
      if (availableDateKeys instanceof Set) {
        let matchedAny = false;
        if (ukKey && availableDateKeys.has(ukKey)) {
          addKey(ukKey);
          matchedAny = true;
        }
        if (usKey && usKey !== ukKey && availableDateKeys.has(usKey)) {
          addKey(usKey);
          matchedAny = true;
        }
        if (!matchedAny) addKey(ukKey);
      } else {
        addKey(ukKey);
        if (usKey && usKey !== ukKey && usKey <= todayKey) addKey(usKey);
      }
    }
  }

  return results;
}

function getMealDateKey(meal) {
  return meal?.dateKey || (meal?.timestamp ? toLocalDateKey(meal.timestamp) : '');
}

function formatItemNutrientsCompact(nutrients) {
  const n = normalizeNutrients(nutrients);
  let out = `${Math.round(n.calories)} kcal | P ${n.protein}g, C ${n.carbs}g, F ${n.fat}g, SatF ${n.saturatedFat}g, Fib ${n.fiber}g, Sug ${n.sugars}g, Na ${Math.round(n.sodium)}mg`;
  const micros = [];
  if (n.potassium > 0) micros.push(`K ${Math.round(n.potassium)}mg`);
  if (n.calcium > 0) micros.push(`Ca ${Math.round(n.calcium)}mg`);
  if (n.iron > 0) micros.push(`Fe ${n.iron}mg`);
  if (n.vitaminC > 0) micros.push(`VitC ${Math.round(n.vitaminC)}mg`);
  if (n.vitaminD > 0) micros.push(`VitD ${n.vitaminD}mcg`);
  if (n.vitaminB12 > 0) micros.push(`B12 ${n.vitaminB12}mcg`);
  if (micros.length > 0) out += ` | ${micros.join(', ')}`;
  return out;
}

function formatMealLineForContext(meal) {
  const dateKey = getMealDateKey(meal);
  const weekdayShort = dateKey
    ? parseLocalDateKey(dateKey).toLocaleDateString('en-US', { weekday: 'short' })
    : '';
  const mealTypeRaw = String(meal.mealType || 'snack');
  const mealTypeLabel = mealTypeRaw.charAt(0).toUpperCase() + mealTypeRaw.slice(1);
  const portionNote = meal.portionPercent != null && Number(meal.portionPercent) !== 100
    ? ` (eaten: ${meal.portionPercent}%)`
    : '';
  const mealNote = String(meal.transcript || '').trim().slice(0, 90);
  const noteHint = mealNote && /\d|label|carton|box|pack|brand|per\s*100/i.test(mealNote)
    ? ` [note: "${mealNote}"]`
    : '';

  const lines = [`- [${dateKey}${weekdayShort ? ` (${weekdayShort})` : ''} • ${mealTypeLabel}] ${meal.mealName || 'Meal'}${portionNote}${noteHint}`];
  for (const item of (meal.items || [])) {
    const portion = item.portionDescription ? `${item.portionDescription}, ` : '';
    const grams = Number(item.estimatedGrams) ? `${Math.round(item.estimatedGrams)}g` : 'portion';
    lines.push(`  • ${item.name || 'Food Item'} (${portion}${grams}): ${formatItemNutrientsCompact(item.nutrients)}`);
  }
  return lines.join('\n');
}

export function buildMealHistoryContext({ meals = [], aiMemory = [], transcript = '', correctiveNote = '', now = new Date() } = {}) {
  const combinedQuery = `${transcript || ''} ${correctiveNote || ''}`;
  const keywords = extractKeywords(combinedQuery);
  const todayKey = toLocalDateKey(now);
  const sevenDaysAgoKey = addDays(todayKey, -7);
  const sections = [];

  // Section 1: Saved product & label memory
  if (Array.isArray(aiMemory) && aiMemory.length > 0) {
    const scoredNotes = aiMemory
      .filter((m) => m && m.foodName && m.note)
      .map((m) => {
        const hay = `${m.foodName} ${m.referencePortion || ''} ${m.note}`.toLowerCase();
        const matchScore = keywords.some((kw) => hay.includes(kw)) ? 100 : 0;
        return { m, score: matchScore, updatedAt: Number(m.updatedAt) || 0 };
      })
      .sort((a, b) => (b.score - a.score) || (b.updatedAt - a.updatedAt))
      .slice(0, 50);

    if (scoredNotes.length > 0) {
      sections.push([
        'SAVED PRODUCT & LABEL MEMORY (highest priority — reuse exact numbers and scale proportionally):',
        ...scoredNotes.map(({ m }) => `- ${m.foodName} (per ${m.referencePortion || '1 serving'}): ${m.note}`)
      ].join('\n'));
    }
  }

  if (Array.isArray(meals) && meals.length > 0) {
    const sortedMeals = [...meals].sort((a, b) => (Number(b.timestamp) || 0) - (Number(a.timestamp) || 0));
    const mealsByDate = new Map();
    for (const meal of sortedMeals) {
      const dk = getMealDateKey(meal);
      if (!dk) continue;
      if (!mealsByDate.has(dk)) mealsByDate.set(dk, []);
      mealsByDate.get(dk).push(meal);
    }
    for (const dayMeals of mealsByDate.values()) {
      dayMeals.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
    }
    const availableDateKeys = new Set(mealsByDate.keys());

    // Section 2: Meals from explicitly referenced date(s)
    const mentionedDateKeys = extractMentionedDateKeys(combinedQuery, todayKey, availableDateKeys);
    const includedDateKeys = new Set();
    const recentItemNames = new Set();

    if (mentionedDateKeys.length > 0) {
      const refLines = ['MEALS FROM REFERENCED DATE(S) (user mentioned these date(s) — match & reuse exact values):'];
      for (const dk of mentionedDateKeys) {
        includedDateKeys.add(dk);
        const dayMeals = mealsByDate.get(dk);
        if (dayMeals && dayMeals.length > 0) {
          for (const meal of dayMeals) {
            refLines.push(formatMealLineForContext(meal));
            for (const it of (meal.items || [])) {
              const normName = String(it?.name || '').trim().toLowerCase();
              if (normName) recentItemNames.add(normName);
            }
          }
        } else {
          refLines.push(`- [${dk} (${formatDateFull(dk)})]: No meals logged on this date.`);
        }
      }
      sections.push(refLines.join('\n'));
    }

    // Section 3: Recent logged meals from last 7 days (excluding already-included referenced dates)
    const recentMeals = sortedMeals
      .filter((meal) => {
        const dk = getMealDateKey(meal);
        return dk && dk >= sevenDaysAgoKey && !includedDateKeys.has(dk);
      })
      .slice(0, 18);

    if (recentMeals.length > 0) {
      const recentLines = ['RECENT LOGGED MEALS (LAST 7 DAYS):'];
      for (const meal of recentMeals) {
        recentLines.push(formatMealLineForContext(meal));
        for (const it of (meal.items || [])) {
          const normName = String(it?.name || '').trim().toLowerCase();
          if (normName) recentItemNames.add(normName);
        }
      }
      sections.push(recentLines.join('\n'));
    }

    // Section 4: Older matching & frequent logged foods
    const itemMap = new Map();
    for (let mIdx = 0; mIdx < sortedMeals.length; mIdx++) {
      const meal = sortedMeals[mIdx];
      const dk = getMealDateKey(meal);
      const mealNote = String(meal.transcript || '').trim().slice(0, 90);
      for (const it of (meal.items || [])) {
        const normName = String(it?.name || '').trim().toLowerCase();
        if (!normName) continue;
        const existing = itemMap.get(normName);
        if (existing) {
          existing.count += 1;
          if (!existing.mealNote && mealNote) existing.mealNote = mealNote;
        } else {
          itemMap.set(normName, {
            item: it,
            count: 1,
            recencyIdx: mIdx,
            lastDateKey: dk,
            mealNote
          });
        }
      }
    }

    const candidates = [...itemMap.entries()]
      .map(([normName, entry]) => {
        const hay = `${entry.item.name || ''} ${entry.mealNote || ''}`.toLowerCase();
        const kwMatch = keywords.some((kw) => hay.includes(kw));
        if (recentItemNames.has(normName) && !kwMatch) return null;
        const freqScore = Math.min(entry.count, 10) * 3;
        const recencyScore = Math.max(0, 20 - entry.recencyIdx);
        return { ...entry, score: (kwMatch ? 100 : 0) + freqScore + recencyScore };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, 25);

    if (candidates.length > 0) {
      sections.push([
        'OLDER MATCHING & FREQUENT LOGGED FOODS (reference values from user history — scale proportionally if portion differs):',
        ...candidates.map(({ item, lastDateKey, mealNote }) => {
          const portion = item.portionDescription ? `${item.portionDescription}, ` : '';
          const grams = Number(item.estimatedGrams) ? `${Math.round(item.estimatedGrams)}g` : 'portion';
          const dateHint = lastDateKey ? ` [last: ${lastDateKey}]` : '';
          const noteHint = mealNote && /\d|label|carton|box|pack|brand|per\s*100/i.test(mealNote) ? ` [note: "${mealNote}"]` : '';
          return `- ${item.name} (${portion}${grams}): ${formatItemNutrientsCompact(item.nutrients)}${dateHint}${noteHint}`;
        })
      ].join('\n'));
    }
  }

  return sections.join('\n\n');
}

async function callGeminiGenerateContent({ apiKey, model, parts }) {
  if (!apiKey) {
    throw new Error('Gemini API key is not set. Add your key in Settings first.');
  }
  const cleanModel = String(model || DEFAULT_GEMINI_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: MEAL_ANALYSIS_RESPONSE_SCHEMA
    }
  };

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify(body)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Gemini API error (${res.status})`;
    throw new Error(msg);
  }
  return extractResponseJson(data);
}

export async function analyzeMealWithGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  frames = [],
  audio = null,
  transcript = '',
  mealTypeHint = 'lunch',
  dietaryPattern = 'standard',
  meals = [],
  aiMemory = [],
  useMemory = true
}) {
  const patternLabel = DIETARY_PATTERNS[dietaryPattern]?.label || 'Standard Balanced';
  const parts = [];

  for (const frame of frames.slice(0, 3)) {
    if (frame?.base64) {
      parts.push({
        inlineData: {
          mimeType: frame.mimeType || 'image/jpeg',
          data: frame.base64
        }
      });
    }
  }

  if (audio?.base64) {
    parts.push({
      inlineData: {
        mimeType: audio.mimeType || 'audio/mp4',
        data: audio.base64
      }
    });
  }

  const todayKey = toLocalDateKey();
  const memoryBlock = useMemory
    ? buildMealHistoryContext({ meals, aiMemory, transcript })
    : '';

  const promptText = [
    'You are an expert registered dietitian and computer-vision nutrition analyzer.',
    `Current local date: ${formatDateFull(todayKey)} (${todayKey}).`,
    `Analyze the meal shown in the ${frames.length ? `${frames.length} captured frame(s) (taken sequentially from the same meal scan — DO NOT double-count foods across multiple angles)` : 'user description'} and any attached spoken audio / text transcript.`,
    `Suggested meal slot hint: ${mealTypeHint}. User dietary pattern: ${patternLabel}.`,
    transcript ? `User text / speech transcript: "${transcript}"` : 'No text transcript provided; rely on attached audio and/or images.',
    '',
    ...(memoryBlock ? [
      memoryBlock,
      ''
    ] : []),
    'Instructions:',
    '1. Identify each distinct food and beverage item with realistic gram weights and USDA/standard nutritional values for all 14 nutrients: calories (kcal), protein (g), carbs (g), fat (g), saturatedFat (g), fiber (g), sugars (g), sodium (mg), potassium (mg), calcium (mg), iron (mg), vitaminC (mg), vitaminD (mcg), vitaminB12 (mcg).',
    '2. If spoken audio is attached, transcribe key details into "transcribedAudio" and incorporate hidden ingredients mentioned by the user (cooking oils, butter, dressings, sauces, milk type, sweeteners).',
    ...(memoryBlock ? [
      '3. If the user references a previous meal or date (e.g., "yesterday", "18th December", "last Friday"), check MEALS FROM REFERENCED DATE(S) and RECENT LOGGED MEALS (LAST 7 DAYS) first; otherwise check SAVED PRODUCT & LABEL MEMORY and OLDER MATCHING & FREQUENT LOGGED FOODS. Reuse those exact nutritional values (all 14 nutrients) and scale proportionally if the portion differs. Explicitly state in "assumptions" when a past meal (including its date) or saved label was reused, or note clearly if no meal was found on a referenced date.',
      '4. List all explicit portion size, preparation, and cooking-oil/sauce assumptions clearly in "assumptions".',
      '5. Set "confidence" ("high", "medium", or "low") and briefly explain why in "confidenceReason".',
      '6. Only populate "learnedNotes" when the user shows a packaged nutrition label photo OR explicitly states brand/product nutrition values or personal standard portion weights/volumes (e.g., carton juice calories per 100ml). Normalize referencePortion cleanly (e.g., "100 ml", "100 g", or "1 slice (35g)"). Leave "learnedNotes" as [] for ordinary generic meals.'
    ] : [
      '3. List all explicit portion size, preparation, and cooking-oil/sauce assumptions clearly in "assumptions".',
      '4. Set "confidence" ("high", "medium", or "low") and briefly explain why in "confidenceReason".',
      '5. Only populate "learnedNotes" when the user shows a packaged nutrition label photo OR explicitly states brand/product nutrition values or personal standard portion weights/volumes (e.g., carton juice calories per 100ml). Normalize referencePortion cleanly (e.g., "100 ml", "100 g", or "1 slice (35g)"). Leave "learnedNotes" as [] for ordinary generic meals.'
    ])
  ].join('\n');

  parts.push({ text: promptText });

  const parsed = await callGeminiGenerateContent({ apiKey, model, parts });
  return normalizeParsedAnalysis(parsed);
}

export async function reanalyzeMealWithGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  frames = [],
  audio = null,
  transcript = '',
  previousAnalysis,
  correctiveNote,
  dietaryPattern = 'standard',
  meals = [],
  aiMemory = [],
  useMemory = true
}) {
  const patternLabel = DIETARY_PATTERNS[dietaryPattern]?.label || 'Standard Balanced';
  const parts = [];

  for (const frame of frames.slice(0, 3)) {
    if (frame?.base64) {
      parts.push({
        inlineData: {
          mimeType: frame.mimeType || 'image/jpeg',
          data: frame.base64
        }
      });
    }
  }

  if (audio?.base64) {
    parts.push({
      inlineData: {
        mimeType: audio.mimeType || 'audio/mp4',
        data: audio.base64
      }
    });
  }

  const todayKey = toLocalDateKey();
  const memoryBlock = useMemory
    ? buildMealHistoryContext({ meals, aiMemory, transcript, correctiveNote })
    : '';

  const promptText = [
    'You are revising a previous meal nutrition analysis based on the user\'s corrective note.',
    `Current local date: ${formatDateFull(todayKey)} (${todayKey}).`,
    `User dietary pattern: ${patternLabel}.`,
    transcript ? `Original transcript: "${transcript}"` : '',
    memoryBlock ? `\n${memoryBlock}\n` : '',
    `Previous JSON analysis:\n${JSON.stringify(previousAnalysis)}`,
    `User corrective note: "${correctiveNote}"`,
    '',
    'Update the itemized foods, gram weights, all 14 nutrients, confidence, and explicit assumptions to reflect the user\'s correction accurately.',
    'If the user references a previous meal or date (e.g., "yesterday", "18th December", "last Friday"), check MEALS FROM REFERENCED DATE(S) and RECENT LOGGED MEALS (LAST 7 DAYS) first; otherwise check SAVED PRODUCT & LABEL MEMORY and OLDER MATCHING & FREQUENT LOGGED FOODS. Reuse those exact values (all 14 nutrients) and scale proportionally, noting the date/source in "assumptions" (or stating clearly if no meal was found on a referenced date).',
    'Only populate "learnedNotes" when the corrective note or attached label gives reusable brand/product nutrition info or personal standard portion weights/volumes; otherwise return [].'
  ]
    .filter(Boolean)
    .join('\n');

  parts.push({ text: promptText });

  const parsed = await callGeminiGenerateContent({ apiKey, model, parts });
  return normalizeParsedAnalysis(parsed);
}

export async function testGeminiConnection({ apiKey, model = DEFAULT_GEMINI_MODEL }) {
  if (!apiKey) throw new Error('Enter a Gemini API key first.');
  const cleanModel = String(model || DEFAULT_GEMINI_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'Reply with JSON {"status":"ok"}' }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        maxOutputTokens: 32
      }
    })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Connection failed (${res.status})`);
  }
  return { ok: true, model: cleanModel };
}

function modelSortScore(id = '') {
  const lower = id.toLowerCase();
  let score = 0;
  if (lower === DEFAULT_GEMINI_MODEL) score += 10000;
  const verMatch = lower.match(/^gemini-(\d+)(?:\.(\d+))?/);
  if (verMatch) {
    score += Number(verMatch[1]) * 1000 + Number(verMatch[2] || 0) * 100;
  }
  if (!lower.includes('preview') && !lower.includes('exp')) score += 50;
  if (lower.includes('flash') && !lower.includes('lite')) score += 30;
  else if (lower.includes('argon')) score += 25;
  else if (lower.includes('carbon')) score += 22;
  else if (lower.includes('neon')) score += 20;
  else if (lower.includes('hydrogen')) score += 18;
  else if (lower.includes('flash-lite')) score += 15;
  else if (lower.includes('pro')) score += 12;
  return score;
}

export async function fetchAvailableGeminiModels(apiKey) {
  if (!apiKey) throw new Error('Enter a Gemini API key first.');
  const rawModels = [];
  let pageToken = '';

  for (let page = 0; page < 3; page++) {
    const qs = new URLSearchParams({ pageSize: '200' });
    if (pageToken) qs.set('pageToken', pageToken);
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?${qs.toString()}`, {
      method: 'GET',
      headers: {
        'x-goog-api-key': apiKey
      },
      cache: 'no-store'
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `Failed to list Gemini models (${res.status})`);
    }
    if (Array.isArray(data.models)) rawModels.push(...data.models);
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  const excludedRe = /embedding|imagen|veo|tts|transcribe|live|native-audio|image|robotics|computer-use|aqa|customtools|exp-\d/i;
  const deprecatedPrefixRe = /^gemini-(1\.|2\.0|2\.5)/i;
  const snapshotSuffixRe = /-\d{3}$|-\d{2}-\d{4}$/;

  const seen = new Map();
  for (const m of rawModels) {
    const methods = Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
    if (!methods.includes('generateContent')) continue;
    const id = String(m?.name || '').replace(/^models\//, '').trim();
    if (!id.startsWith('gemini-')) continue;
    if (excludedRe.test(id) || deprecatedPrefixRe.test(id)) continue;
    if (DEPRECATED_GEMINI_MODELS.includes(id)) continue;
    if (snapshotSuffixRe.test(id)) continue;
    if (seen.has(id)) continue;

    const displayName = String(m?.displayName || '').trim();
    const label = displayName && displayName.toLowerCase() !== id.toLowerCase()
      ? `${displayName} (${id})`
      : id;
    seen.set(id, { id, displayName, label });
  }

  const models = [...seen.values()].sort((a, b) => {
    const diff = modelSortScore(b.id) - modelSortScore(a.id);
    return diff !== 0 ? diff : a.id.localeCompare(b.id);
  });

  return {
    models,
    fetchedAt: Date.now()
  };
}
