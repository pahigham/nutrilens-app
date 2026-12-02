import { DIETARY_PATTERNS } from './constants.js';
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
    items
  };
}

async function callGeminiGenerateContent({ apiKey, model, parts }) {
  if (!apiKey) {
    throw new Error('Gemini API key is not set. Add your key in Settings first.');
  }
  const cleanModel = String(model || 'gemini-2.5-flash').trim();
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
  model = 'gemini-2.5-flash',
  frames = [],
  audio = null,
  transcript = '',
  mealTypeHint = 'lunch',
  dietaryPattern = 'standard'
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

  const promptText = [
    'You are an expert registered dietitian and computer-vision nutrition analyzer.',
    `Analyze the meal shown in the ${frames.length ? `${frames.length} captured frame(s) (taken sequentially from the same meal scan — DO NOT double-count foods across multiple angles)` : 'user description'} and any attached spoken audio / text transcript.`,
    `Suggested meal slot hint: ${mealTypeHint}. User dietary pattern: ${patternLabel}.`,
    transcript ? `User text / speech transcript: "${transcript}"` : 'No text transcript provided; rely on attached audio and/or images.',
    '',
    'Instructions:',
    '1. Identify each distinct food and beverage item with realistic gram weights and USDA/standard nutritional values for all 14 nutrients: calories (kcal), protein (g), carbs (g), fat (g), saturatedFat (g), fiber (g), sugars (g), sodium (mg), potassium (mg), calcium (mg), iron (mg), vitaminC (mg), vitaminD (mcg), vitaminB12 (mcg).',
    '2. If spoken audio is attached, transcribe key details into "transcribedAudio" and incorporate hidden ingredients mentioned by the user (cooking oils, butter, dressings, sauces, milk type, sweeteners).',
    '3. List all explicit portion size, preparation, and cooking-oil/sauce assumptions clearly in "assumptions".',
    '4. Set "confidence" ("high", "medium", or "low") and briefly explain why in "confidenceReason".'
  ].join('\n');

  parts.push({ text: promptText });

  const parsed = await callGeminiGenerateContent({ apiKey, model, parts });
  return normalizeParsedAnalysis(parsed);
}

export async function reanalyzeMealWithGemini({
  apiKey,
  model = 'gemini-2.5-flash',
  frames = [],
  audio = null,
  transcript = '',
  previousAnalysis,
  correctiveNote,
  dietaryPattern = 'standard'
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

  const promptText = [
    'You are revising a previous meal nutrition analysis based on the user\'s corrective note.',
    `User dietary pattern: ${patternLabel}.`,
    transcript ? `Original transcript: "${transcript}"` : '',
    `Previous JSON analysis:\n${JSON.stringify(previousAnalysis)}`,
    `User corrective note: "${correctiveNote}"`,
    '',
    'Update the itemized foods, gram weights, all 14 nutrients, confidence, and explicit assumptions to reflect the user\'s correction accurately.'
  ]
    .filter(Boolean)
    .join('\n');

  parts.push({ text: promptText });

  const parsed = await callGeminiGenerateContent({ apiKey, model, parts });
  return normalizeParsedAnalysis(parsed);
}

export async function testGeminiConnection({ apiKey, model = 'gemini-2.5-flash' }) {
  if (!apiKey) throw new Error('Enter a Gemini API key first.');
  const cleanModel = String(model || 'gemini-2.5-flash').trim();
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
