export const SCHEMA_VERSION = 1;

export const NUTRIENTS = [
  { key: 'calories', label: 'Calories', unit: 'kcal', category: 'energy', decimals: 0, isLimit: false },
  { key: 'protein', label: 'Protein', unit: 'g', category: 'macro', decimals: 1, isLimit: false },
  { key: 'carbs', label: 'Carbohydrates', unit: 'g', category: 'macro', decimals: 1, isLimit: false },
  { key: 'fat', label: 'Total Fat', unit: 'g', category: 'macro', decimals: 1, isLimit: false },
  { key: 'saturatedFat', label: 'Saturated Fat', unit: 'g', category: 'macro', decimals: 1, isLimit: true },
  { key: 'fiber', label: 'Dietary Fiber', unit: 'g', category: 'macro', decimals: 1, isLimit: false },
  { key: 'sugars', label: 'Total Sugars', unit: 'g', category: 'macro', decimals: 1, isLimit: true },
  { key: 'sodium', label: 'Sodium', unit: 'mg', category: 'micro', decimals: 0, isLimit: true },
  { key: 'potassium', label: 'Potassium', unit: 'mg', category: 'micro', decimals: 0, isLimit: false },
  { key: 'calcium', label: 'Calcium', unit: 'mg', category: 'micro', decimals: 0, isLimit: false },
  { key: 'iron', label: 'Iron', unit: 'mg', category: 'micro', decimals: 1, isLimit: false },
  { key: 'vitaminC', label: 'Vitamin C', unit: 'mg', category: 'micro', decimals: 0, isLimit: false },
  { key: 'vitaminD', label: 'Vitamin D', unit: 'mcg', category: 'micro', decimals: 1, isLimit: false },
  { key: 'vitaminB12', label: 'Vitamin B12', unit: 'mcg', category: 'micro', decimals: 1, isLimit: false }
];

export const NUTRIENT_MAP = Object.fromEntries(NUTRIENTS.map((n) => [n.key, n]));

export const MEAL_TYPES = [
  { id: 'breakfast', label: 'Breakfast' },
  { id: 'lunch', label: 'Lunch' },
  { id: 'dinner', label: 'Dinner' },
  { id: 'snack', label: 'Snack' },
  { id: 'supplement', label: 'Supplement' }
];

export const ACTIVITY_LEVELS = [
  { id: 'sedentary', label: 'Sedentary (desk job, little exercise)', multiplier: 1.2 },
  { id: 'light', label: 'Lightly Active (1–3 days/week)', multiplier: 1.375 },
  { id: 'moderate', label: 'Moderately Active (3–5 days/week)', multiplier: 1.55 },
  { id: 'very', label: 'Very Active (6–7 days/week)', multiplier: 1.725 },
  { id: 'extra', label: 'Extra Active (athlete / physical job)', multiplier: 1.9 }
];

export const WEIGHT_GOALS = [
  { id: 'lose', label: 'Lose Weight' },
  { id: 'maintain', label: 'Maintain Weight' },
  { id: 'gain', label: 'Gain Weight' }
];

export const DIETARY_PATTERNS = {
  standard: {
    id: 'standard',
    label: 'Standard Balanced',
    proteinRatio: 0.22,
    carbsRatio: 0.48,
    fatRatio: 0.30,
    fiberBonus: 0,
    ironMultiplier: 1.0,
    suggestions: {
      protein: ['Greek yogurt', 'grilled chicken breast', 'eggs', 'cottage cheese', 'tuna'],
      fiber: ['oatmeal with berries', 'black beans', 'broccoli', 'chia seeds', 'pears'],
      iron: ['lean beef', 'spinach with lemon', 'fortified cereal', 'lentils', 'turkey'],
      vitaminB12: ['salmon', 'eggs', 'milk or yogurt', 'fortified cereal', 'lean beef'],
      calcium: ['plain yogurt', 'milk', 'fortified soy milk', 'cheddar cheese', 'bok choy'],
      potassium: ['baked potato with skin', 'banana', 'avocado', 'white beans', 'salmon'],
      vitaminC: ['bell peppers', 'oranges or kiwi', 'strawberries', 'broccoli', 'Brussels sprouts'],
      vitaminD: ['wild salmon', 'fortified milk', 'UV-exposed mushrooms', 'egg yolks', 'sardines']
    }
  },
  mediterranean: {
    id: 'mediterranean',
    label: 'Mediterranean',
    proteinRatio: 0.20,
    carbsRatio: 0.45,
    fatRatio: 0.35,
    fiberBonus: 4,
    ironMultiplier: 1.0,
    suggestions: {
      protein: ['grilled sardines or salmon', 'Greek yogurt', 'chickpeas & hummus', 'feta & eggs', 'chicken souvlaki'],
      fiber: ['lentil soup', 'artichokes', 'farro or barley', 'figs', 'chickpeas'],
      iron: ['mussels or clams', 'lentils with tomatoes', 'spinach', 'pistachios', 'white beans'],
      vitaminB12: ['mackerel or sardines', 'mussels', 'Greek yogurt', 'feta cheese', 'eggs'],
      calcium: ['Greek yogurt', 'feta cheese', 'sardines with bones', 'almonds', 'broccoli rabe'],
      potassium: ['tomatoes', 'white beans', 'avocado', 'roasted sweet potato', 'oranges'],
      vitaminC: ['red bell peppers', 'oranges', 'tomatoes', 'strawberries', 'broccoli'],
      vitaminD: ['sardines', 'salmon', 'mackerel', 'egg yolks', 'fortified dairy']
    }
  },
  plant_based: {
    id: 'plant_based',
    label: 'Plant-Based / Vegetarian',
    proteinRatio: 0.20,
    carbsRatio: 0.52,
    fatRatio: 0.28,
    fiberBonus: 6,
    ironMultiplier: 1.4,
    suggestions: {
      protein: ['extra-firm tofu or tempeh', 'edamame', 'red lentils', 'seitan', 'pea/soy protein shake'],
      fiber: ['chia pudding', 'black bean bowl', 'split peas', 'raspberries', 'roasted Brussels sprouts'],
      iron: ['lentils + bell pepper (Vit C)', 'firm tofu', 'pumpkin seeds', 'fortified oats', 'spinach + citrus'],
      vitaminB12: ['nutritional yeast (fortified)', 'fortified soy/oat milk', 'B12 supplement', 'fortified plant yogurt', 'eggs/dairy if ovo-lacto'],
      calcium: ['calcium-set tofu', 'fortified soy or almond milk', 'kale', 'tahini', 'chia seeds'],
      potassium: ['edamame', 'sweet potato', 'avocado', 'black beans', 'coconut water'],
      vitaminC: ['red bell peppers', 'kiwi or oranges', 'strawberries', 'broccoli', 'kale'],
      vitaminD: ['UV-treated maitake/portobello mushrooms', 'fortified plant milk', 'fortified orange juice', 'vegan D3 supplement']
    }
  },
  high_protein: {
    id: 'high_protein',
    label: 'High-Protein',
    proteinRatio: 0.32,
    carbsRatio: 0.38,
    fatRatio: 0.30,
    fiberBonus: 2,
    ironMultiplier: 1.0,
    suggestions: {
      protein: ['whey or casein shake', 'chicken breast', 'egg whites + whole eggs', '0% Greek yogurt', 'lean sirloin or tofu'],
      fiber: ['psyllium or chia in yogurt', 'edamame', 'blackberries', 'broccoli', 'high-fiber wrap'],
      iron: ['lean steak', 'turkey breast', 'hemp seeds', 'spinach', 'oysters'],
      vitaminB12: ['tuna', 'salmon', 'lean beef', 'Greek yogurt', 'eggs'],
      calcium: ['cottage cheese', 'whey protein + milk', 'Greek yogurt', 'fortified soy milk', 'sardines'],
      potassium: ['salmon', 'chicken + sweet potato', 'avocado', 'spinach', 'banana'],
      vitaminC: ['bell peppers', 'strawberries', 'broccoli', 'kiwi', 'citrus fruit'],
      vitaminD: ['sockeye salmon', 'trout', 'fortified milk', 'egg yolks', 'vitamin D3 supplement']
    }
  }
};

export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const MODEL_CATALOG_TTL_MS = 24 * 60 * 60 * 1000;
export const DEPRECATED_GEMINI_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-3.5-flash'
];

export const GEMINI_MODELS = [
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (gemini-3.8-flash) — Default' },
  { id: 'gemini-4-argon', label: 'Gemini 4 Argon (gemini-4-argon)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (gemini-4-carbon)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (gemini-4-neon)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (gemini-4-hydrogen)' },
  { id: 'gemini-3.6-flash', label: 'Gemini 3.6 Flash (gemini-3.6-flash)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (gemini-3.5-flash-lite)' },
  { id: 'custom', label: 'Custom model ID…' }
];

export const DEFAULT_PROFILE = {
  unitSystem: 'metric',
  sex: 'female',
  age: 32,
  heightCm: 168,
  startingWeightKg: 68,
  activityLevel: 'moderate',
  weightGoal: 'maintain',
  goalPaceKcal: 400,
  dietaryPattern: 'standard',
  targetOverrides: {},
  dailySupplements: [],
  updatedAt: 0
};

export const DEFAULT_SETTINGS = {
  theme: 'system',
  geminiModel: DEFAULT_GEMINI_MODEL,
  customGeminiModel: '',
  aiMemoryEnabled: true,
  includeSecretsInBackups: false,
  github: {
    enabled: false,
    ownerRepo: '',
    branch: 'main'
  },
  localFolderSync: {
    enabled: false,
    folderName: ''
  }
};

export const RETENTION_MAX_SNAPSHOTS = 60;
export const AUTO_SNAPSHOT_DEBOUNCE_MS = 30 * 1000;
export const CLOUD_SYNC_DEBOUNCE_MS = 5 * 1000;
export const CLOUD_PULL_POLL_MS = 2 * 60 * 1000;
export const CLOUD_PULL_THROTTLE_MS = 4 * 1000;
export const TOMBSTONE_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;
export const ALERT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
export const KCAL_PER_KG = 7700;
export const KCAL_PER_LB = 3500;
