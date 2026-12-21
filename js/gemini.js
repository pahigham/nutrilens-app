import { DEFAULT_GEMINI_MODEL, DEPRECATED_GEMINI_MODELS, DIETARY_PATTERNS } from './constants.js';
import { generateId, normalizeNutrients } from './utils.js';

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

export function buildMealHistoryContext({ meals = [], aiMemory = [], transcript = '', correctiveNote = '' } = {}) {
  const keywords = extractKeywords(`${transcript || ''} ${correctiveNote || ''}`);
  const sections = [];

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
    const itemMap = new Map();

    for (let mIdx = 0; mIdx < sortedMeals.length; mIdx++) {
      const meal = sortedMeals[mIdx];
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
            mealNote
          });
        }
      }
    }

    const candidates = [...itemMap.values()]
      .map((entry) => {
        const hay = `${entry.item.name || ''} ${entry.mealNote || ''}`.toLowerCase();
        const kwMatch = keywords.some((kw) => hay.includes(kw)) ? 100 : 0;
        const freqScore = Math.min(entry.count, 10) * 3;
        const recencyScore = Math.max(0, 20 - entry.recencyIdx);
        return { ...entry, score: kwMatch + freqScore + recencyScore };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 40);

    if (candidates.length > 0) {
      sections.push([
        'RECENT & MATCHING LOGGED FOODS (reference values from user history — scale proportionally if portion differs):',
        ...candidates.map(({ item, mealNote }) => {
          const n = normalizeNutrients(item.nutrients);
          const portion = item.portionDescription ? `${item.portionDescription}, ` : '';
          const grams = Number(item.estimatedGrams) ? `${Math.round(item.estimatedGrams)}g` : 'portion';
          const noteHint = mealNote && /\d|label|carton|box|pack|brand|per\s*100/i.test(mealNote) ? ` [note: "${mealNote}"]` : '';
          return `- ${item.name} (${portion}${grams}): ${Math.round(n.calories)} kcal | P ${n.protein}g, C ${n.carbs}g, F ${n.fat}g, Fib ${n.fiber}g, Na ${Math.round(n.sodium)}mg${noteHint}`;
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

  const memoryBlock = useMemory
    ? buildMealHistoryContext({ meals, aiMemory, transcript })
    : '';

  const promptText = [
    'You are an expert registered dietitian and computer-vision nutrition analyzer.',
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
      '3. If any food or beverage matches an entry in SAVED PRODUCT & LABEL MEMORY or RECENT & MATCHING LOGGED FOODS above, reuse those exact per-100g / per-100ml / per-serving nutritional values and scale proportionally to the user\'s current portion (e.g., 300ml vs 100ml). Explicitly state in "assumptions" when a remembered label or previous meal value was reused.',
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

  const memoryBlock = useMemory
    ? buildMealHistoryContext({ meals, aiMemory, transcript, correctiveNote })
    : '';

  const promptText = [
    'You are revising a previous meal nutrition analysis based on the user\'s corrective note.',
    `User dietary pattern: ${patternLabel}.`,
    transcript ? `Original transcript: "${transcript}"` : '',
    memoryBlock ? `\n${memoryBlock}\n` : '',
    `Previous JSON analysis:\n${JSON.stringify(previousAnalysis)}`,
    `User corrective note: "${correctiveNote}"`,
    '',
    'Update the itemized foods, gram weights, all 14 nutrients, confidence, and explicit assumptions to reflect the user\'s correction accurately.',
    'If the user matches a remembered food/label above, reuse its values and scale proportionally.',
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
