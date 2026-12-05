import { generateId, normalizeNutrients, roundTo } from './utils.js';

export const FOOD_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'saved', label: 'My Saved' },
  { id: 'fruit', label: 'Fruit' },
  { id: 'bread', label: 'Bread & Grains' },
  { id: 'dairy', label: 'Dairy & Eggs' },
  { id: 'snacks', label: 'Snacks & Nuts' },
  { id: 'protein', label: 'Protein' },
  { id: 'spreads', label: 'Spreads & Sides' },
  { id: 'drinks', label: 'Drinks' },
  { id: 'supplements', label: 'Vitamins & Supplements' }
];

export const CATEGORY_DEFAULT_ICONS = {
  fruit: '🍎',
  bread: '🍞',
  dairy: '🧀',
  snacks: '🥜',
  protein: '🍗',
  spreads: '🧈',
  drinks: '☕',
  supplements: '💊',
  saved: '⭐',
  all: '🍽️'
};

export const CUSTOM_FOOD_ICON_CHOICES = [
  '🍎', '🍌', '🍊', '🥗', '🍞', '🍘', '🧀', '🥚',
  '🥣', '🥜', '🍫', '🍗', '🐟', '🧈', '☕', '💊', '🍽️'
];

export function getCategoryDefaultIcon(category) {
  return CATEGORY_DEFAULT_ICONS[category] || '🍽️';
}

const n = (values) => normalizeNutrients(values);

export const COMMON_FOODS = [
  // Fruit
  {
    id: 'food_banana',
    name: 'Banana',
    icon: '🍌',
    category: 'fruit',
    portionDescription: '1 medium',
    estimatedGrams: 118,
    aliases: ['banana', 'fruit', 'yellow banana'],
    nutrients: n({ calories: 105, protein: 1.3, carbs: 27, fat: 0.4, saturatedFat: 0.1, fiber: 3.1, sugars: 14.4, sodium: 1, potassium: 422, calcium: 6, iron: 0.3, vitaminC: 10, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_apple',
    name: 'Apple',
    icon: '🍎',
    category: 'fruit',
    portionDescription: '1 medium',
    estimatedGrams: 182,
    aliases: ['apple', 'red apple', 'green apple', 'fruit'],
    nutrients: n({ calories: 95, protein: 0.5, carbs: 25.1, fat: 0.3, saturatedFat: 0.1, fiber: 4.4, sugars: 18.9, sodium: 2, potassium: 195, calcium: 11, iron: 0.2, vitaminC: 8, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_orange',
    name: 'Orange',
    icon: '🍊',
    category: 'fruit',
    portionDescription: '1 medium',
    estimatedGrams: 131,
    aliases: ['orange', 'navel orange', 'citrus', 'fruit'],
    nutrients: n({ calories: 62, protein: 1.2, carbs: 15.4, fat: 0.2, saturatedFat: 0, fiber: 3.1, sugars: 12.2, sodium: 0, potassium: 237, calcium: 52, iron: 0.1, vitaminC: 70, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_clementine',
    name: 'Clementine / Mandarin',
    icon: '🍊',
    category: 'fruit',
    portionDescription: '1 fruit',
    estimatedGrams: 74,
    aliases: ['clementine', 'mandarin', 'tangerine', 'satsuma', 'easy peeler'],
    nutrients: n({ calories: 35, protein: 0.6, carbs: 8.9, fat: 0.1, saturatedFat: 0, fiber: 1.3, sugars: 6.8, sodium: 1, potassium: 131, calcium: 22, iron: 0.1, vitaminC: 36, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_pear',
    name: 'Pear',
    icon: '🍐',
    category: 'fruit',
    portionDescription: '1 medium',
    estimatedGrams: 178,
    aliases: ['pear', 'fruit'],
    nutrients: n({ calories: 101, protein: 0.6, carbs: 27.1, fat: 0.2, saturatedFat: 0, fiber: 5.5, sugars: 17.4, sodium: 2, potassium: 206, calcium: 16, iron: 0.3, vitaminC: 8, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_blueberries',
    name: 'Blueberries',
    icon: '🫐',
    category: 'fruit',
    portionDescription: '1 cup',
    estimatedGrams: 148,
    aliases: ['blueberries', 'blueberry', 'berries'],
    nutrients: n({ calories: 84, protein: 1.1, carbs: 21.4, fat: 0.5, saturatedFat: 0, fiber: 3.6, sugars: 14.7, sodium: 1, potassium: 114, calcium: 9, iron: 0.4, vitaminC: 14, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_strawberries',
    name: 'Strawberries',
    icon: '🍓',
    category: 'fruit',
    portionDescription: '1 cup halved',
    estimatedGrams: 166,
    aliases: ['strawberries', 'strawberry', 'berries'],
    nutrients: n({ calories: 53, protein: 1.1, carbs: 12.7, fat: 0.5, saturatedFat: 0, fiber: 3.3, sugars: 8.1, sodium: 2, potassium: 254, calcium: 27, iron: 0.7, vitaminC: 98, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_grapes',
    name: 'Grapes',
    icon: '🍇',
    category: 'fruit',
    portionDescription: '1 cup',
    estimatedGrams: 151,
    aliases: ['grapes', 'grape', 'red grapes', 'green grapes'],
    nutrients: n({ calories: 104, protein: 1.1, carbs: 27.3, fat: 0.2, saturatedFat: 0.1, fiber: 1.4, sugars: 23.4, sodium: 3, potassium: 288, calcium: 15, iron: 0.5, vitaminC: 5, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_avocado',
    name: 'Avocado',
    icon: '🥑',
    category: 'fruit',
    portionDescription: '½ medium',
    estimatedGrams: 75,
    aliases: ['avocado', 'half avocado'],
    nutrients: n({ calories: 120, protein: 1.5, carbs: 6.4, fat: 11, saturatedFat: 1.6, fiber: 5, sugars: 0.5, sodium: 5, potassium: 364, calcium: 9, iron: 0.4, vitaminC: 8, vitaminD: 0, vitaminB12: 0 })
  },

  // Bread & Grains
  {
    id: 'food_whole_wheat_toast',
    name: 'Whole Wheat Toast',
    icon: '🍞',
    category: 'bread',
    portionDescription: '1 slice',
    estimatedGrams: 32,
    aliases: ['toast', 'bread', 'slice of toast', 'wholemeal toast', 'brown bread', 'whole wheat bread'],
    nutrients: n({ calories: 81, protein: 4, carbs: 13.7, fat: 1.1, saturatedFat: 0.2, fiber: 1.9, sugars: 1.4, sodium: 146, potassium: 81, calcium: 51, iron: 0.8, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_white_toast',
    name: 'White Toast',
    icon: '🍞',
    category: 'bread',
    portionDescription: '1 slice',
    estimatedGrams: 28,
    aliases: ['toast', 'white bread', 'slice of toast', 'bread'],
    nutrients: n({ calories: 75, protein: 2.5, carbs: 13.8, fat: 0.9, saturatedFat: 0.2, fiber: 0.8, sugars: 1.6, sodium: 137, potassium: 35, calcium: 40, iron: 1, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_sourdough_toast',
    name: 'Sourdough Toast',
    icon: '🥖',
    category: 'bread',
    portionDescription: '1 slice',
    estimatedGrams: 40,
    aliases: ['sourdough', 'toast', 'slice of toast', 'bread'],
    nutrients: n({ calories: 110, protein: 4.3, carbs: 21.6, fat: 0.6, saturatedFat: 0.1, fiber: 1.1, sugars: 1.1, sodium: 236, potassium: 54, calcium: 18, iron: 1.4, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_crackers_saltine',
    name: 'Crackers — Saltine / Water',
    icon: '🍘',
    category: 'bread',
    portionDescription: '5 crackers',
    estimatedGrams: 15,
    aliases: ['cracker', 'crackers', 'water biscuit', 'water crackers', 'saltines'],
    nutrients: n({ calories: 63, protein: 1.4, carbs: 11.1, fat: 1.3, saturatedFat: 0.3, fiber: 0.4, sugars: 0.2, sodium: 141, potassium: 18, calcium: 4, iron: 0.8, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_crackers_whole_grain',
    name: 'Whole Grain Crackers',
    icon: '🍘',
    category: 'bread',
    portionDescription: '6 crackers',
    estimatedGrams: 30,
    aliases: ['cracker', 'crackers', 'wheat crackers', 'oatcakes', 'ryvita'],
    nutrients: n({ calories: 130, protein: 3, carbs: 20, fat: 4.5, saturatedFat: 0.5, fiber: 3, sugars: 0.5, sodium: 170, potassium: 95, calcium: 12, iron: 0.9, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_english_muffin',
    name: 'English Muffin',
    icon: '🫓',
    category: 'bread',
    portionDescription: '1 whole',
    estimatedGrams: 57,
    aliases: ['english muffin', 'muffin', 'toast'],
    nutrients: n({ calories: 134, protein: 4.4, carbs: 26.2, fat: 1, saturatedFat: 0.2, fiber: 1.6, sugars: 2.3, sodium: 243, potassium: 75, calcium: 100, iron: 1.4, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_bagel',
    name: 'Bagel (Plain)',
    icon: '🥯',
    category: 'bread',
    portionDescription: '1 medium',
    estimatedGrams: 98,
    aliases: ['bagel', 'plain bagel', 'bread'],
    nutrients: n({ calories: 252, protein: 9.8, carbs: 49.5, fat: 1.4, saturatedFat: 0.3, fiber: 2.1, sugars: 5.5, sodium: 430, potassium: 94, calcium: 20, iron: 3.5, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_rice_cake',
    name: 'Rice Cake (Plain)',
    icon: '🍘',
    category: 'bread',
    portionDescription: '1 cake',
    estimatedGrams: 9,
    aliases: ['rice cake', 'cracker', 'puffed rice'],
    nutrients: n({ calories: 35, protein: 0.7, carbs: 7.3, fat: 0.3, saturatedFat: 0.1, fiber: 0.4, sugars: 0.1, sodium: 26, potassium: 26, calcium: 1, iron: 0.1, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_oatmeal',
    name: 'Oatmeal, cooked',
    icon: '🥣',
    category: 'bread',
    portionDescription: '1 cup',
    estimatedGrams: 234,
    aliases: ['oatmeal', 'porridge', 'oats', 'rolled oats'],
    nutrients: n({ calories: 166, protein: 5.9, carbs: 28.1, fat: 3.6, saturatedFat: 0.7, fiber: 4, sugars: 0.6, sodium: 9, potassium: 164, calcium: 21, iron: 2.1, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_white_rice',
    name: 'Cooked White Rice',
    icon: '🍚',
    category: 'bread',
    portionDescription: '1 cup',
    estimatedGrams: 158,
    aliases: ['white rice', 'rice', 'steamed rice', 'jasmine rice', 'basmati'],
    nutrients: n({ calories: 205, protein: 4.3, carbs: 44.5, fat: 0.4, saturatedFat: 0.1, fiber: 0.6, sugars: 0.1, sodium: 2, potassium: 55, calcium: 16, iron: 1.9, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_brown_rice',
    name: 'Cooked Brown Rice',
    icon: '🍚',
    category: 'bread',
    portionDescription: '1 cup',
    estimatedGrams: 195,
    aliases: ['brown rice', 'rice', 'whole grain rice'],
    nutrients: n({ calories: 218, protein: 4.5, carbs: 45.8, fat: 1.6, saturatedFat: 0.3, fiber: 3.5, sugars: 0.5, sodium: 2, potassium: 154, calcium: 20, iron: 1, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },

  // Dairy & Eggs
  {
    id: 'food_cheddar_slice',
    name: 'Cheddar Cheese',
    icon: '🧀',
    category: 'dairy',
    portionDescription: '1 slice',
    estimatedGrams: 28,
    aliases: ['cheese', 'slice of cheese', 'cheddar', 'cheddar slice'],
    nutrients: n({ calories: 113, protein: 6.4, carbs: 0.9, fat: 9.3, saturatedFat: 5.3, fiber: 0, sugars: 0.1, sodium: 183, potassium: 21, calcium: 199, iron: 0.1, vitaminC: 0, vitaminD: 0.2, vitaminB12: 0.3 })
  },
  {
    id: 'food_swiss_mozzarella_slice',
    name: 'Swiss / Mozzarella Cheese',
    icon: '🧀',
    category: 'dairy',
    portionDescription: '1 slice',
    estimatedGrams: 28,
    aliases: ['cheese', 'slice of cheese', 'swiss cheese', 'mozzarella'],
    nutrients: n({ calories: 95, protein: 7, carbs: 0.8, fat: 7.2, saturatedFat: 4.5, fiber: 0, sugars: 0.3, sodium: 115, potassium: 22, calcium: 215, iron: 0.1, vitaminC: 0, vitaminD: 0.1, vitaminB12: 0.7 })
  },
  {
    id: 'food_boiled_egg',
    name: 'Boiled Egg',
    icon: '🥚',
    category: 'dairy',
    portionDescription: '1 large egg',
    estimatedGrams: 50,
    aliases: ['egg', 'hard boiled egg', 'boiled egg', 'poached egg'],
    nutrients: n({ calories: 78, protein: 6.3, carbs: 0.6, fat: 5.3, saturatedFat: 1.6, fiber: 0, sugars: 0.6, sodium: 62, potassium: 63, calcium: 25, iron: 0.6, vitaminC: 0, vitaminD: 1.1, vitaminB12: 0.6 })
  },
  {
    id: 'food_scrambled_eggs',
    name: 'Scrambled Eggs',
    icon: '🍳',
    category: 'dairy',
    portionDescription: '2 large eggs',
    estimatedGrams: 122,
    aliases: ['eggs', 'scrambled eggs', 'omelette', 'fried eggs'],
    nutrients: n({ calories: 182, protein: 12.2, carbs: 2, fat: 13.4, saturatedFat: 4.1, fiber: 0, sugars: 1.7, sodium: 185, potassium: 161, calcium: 80, iron: 1.6, vitaminC: 0, vitaminD: 2.2, vitaminB12: 0.9 })
  },
  {
    id: 'food_greek_yogurt',
    name: 'Greek Yogurt, Plain 2%',
    icon: '🥣',
    category: 'dairy',
    portionDescription: '¾ cup',
    estimatedGrams: 170,
    aliases: ['yogurt', 'greek yogurt', 'yoghurt', 'plain yogurt'],
    nutrients: n({ calories: 125, protein: 17, carbs: 6.7, fat: 3.3, saturatedFat: 2.1, fiber: 0, sugars: 6.1, sodium: 58, potassium: 240, calcium: 196, iron: 0.1, vitaminC: 0, vitaminD: 0, vitaminB12: 1.3 })
  },
  {
    id: 'food_cottage_cheese',
    name: 'Cottage Cheese 2%',
    icon: '🧀',
    category: 'dairy',
    portionDescription: '½ cup',
    estimatedGrams: 113,
    aliases: ['cottage cheese', 'cheese'],
    nutrients: n({ calories: 92, protein: 11.8, carbs: 5.4, fat: 2.6, saturatedFat: 1.4, fiber: 0, sugars: 4.6, sodium: 348, potassium: 141, calcium: 125, iron: 0.1, vitaminC: 0, vitaminD: 0, vitaminB12: 0.6 })
  },
  {
    id: 'food_milk_2pct',
    name: 'Milk 2% (Semi-Skimmed)',
    icon: '🥛',
    category: 'dairy',
    portionDescription: '1 cup (240 ml)',
    estimatedGrams: 244,
    aliases: ['milk', 'semi skimmed milk', 'cows milk'],
    nutrients: n({ calories: 122, protein: 8.1, carbs: 11.7, fat: 4.8, saturatedFat: 3.1, fiber: 0, sugars: 12.3, sodium: 115, potassium: 342, calcium: 293, iron: 0.1, vitaminC: 0, vitaminD: 2.9, vitaminB12: 1.3 })
  },
  {
    id: 'food_oat_milk',
    name: 'Oat Milk (Fortified)',
    icon: '🥛',
    category: 'dairy',
    portionDescription: '1 cup (240 ml)',
    estimatedGrams: 240,
    aliases: ['oat milk', 'plant milk', 'milk'],
    nutrients: n({ calories: 120, protein: 3, carbs: 16, fat: 5, saturatedFat: 0.5, fiber: 2, sugars: 7, sodium: 100, potassium: 389, calcium: 350, iron: 0.3, vitaminC: 0, vitaminD: 3.6, vitaminB12: 1.2 })
  },
  {
    id: 'food_soy_milk',
    name: 'Soy Milk, Unsweetened Fortified',
    icon: '🥛',
    category: 'dairy',
    portionDescription: '1 cup (240 ml)',
    estimatedGrams: 240,
    aliases: ['soy milk', 'soya milk', 'plant milk'],
    nutrients: n({ calories: 80, protein: 7, carbs: 4, fat: 4, saturatedFat: 0.5, fiber: 2, sugars: 1, sodium: 75, potassium: 300, calcium: 300, iron: 1.1, vitaminC: 0, vitaminD: 3, vitaminB12: 2.4 })
  },

  // Snacks & Nuts
  {
    id: 'food_almonds',
    name: 'Almonds',
    icon: '🥜',
    category: 'snacks',
    portionDescription: '1 oz (~23 nuts)',
    estimatedGrams: 28,
    aliases: ['almonds', 'nuts', 'almond'],
    nutrients: n({ calories: 164, protein: 6, carbs: 6.1, fat: 14.2, saturatedFat: 1.1, fiber: 3.5, sugars: 1.2, sodium: 0, potassium: 208, calcium: 76, iron: 1.1, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_walnuts',
    name: 'Walnuts',
    icon: '🥜',
    category: 'snacks',
    portionDescription: '1 oz (~14 halves)',
    estimatedGrams: 28,
    aliases: ['walnuts', 'nuts', 'walnut'],
    nutrients: n({ calories: 185, protein: 4.3, carbs: 3.9, fat: 18.5, saturatedFat: 1.7, fiber: 1.9, sugars: 0.7, sodium: 1, potassium: 125, calcium: 28, iron: 0.8, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_peanuts',
    name: 'Peanuts, dry roasted',
    icon: '🥜',
    category: 'snacks',
    portionDescription: '1 oz (~28 nuts)',
    estimatedGrams: 28,
    aliases: ['peanuts', 'nuts', 'roasted peanuts'],
    nutrients: n({ calories: 166, protein: 6.7, carbs: 6.1, fat: 14.1, saturatedFat: 2.2, fiber: 2.4, sugars: 1.4, sodium: 6, potassium: 180, calcium: 16, iron: 0.4, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_mixed_nuts',
    name: 'Mixed Nuts',
    icon: '🥜',
    category: 'snacks',
    portionDescription: '1 oz handful',
    estimatedGrams: 28,
    aliases: ['mixed nuts', 'nuts', 'cashews', 'handful of nuts'],
    nutrients: n({ calories: 173, protein: 5.2, carbs: 6.4, fat: 15.2, saturatedFat: 2.1, fiber: 2.4, sugars: 1.3, sodium: 90, potassium: 179, calcium: 27, iron: 0.9, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_dark_chocolate',
    name: 'Dark Chocolate (70%)',
    icon: '🍫',
    category: 'snacks',
    portionDescription: '2 squares',
    estimatedGrams: 20,
    aliases: ['chocolate', 'dark chocolate', 'cocoa'],
    nutrients: n({ calories: 120, protein: 1.6, carbs: 9.2, fat: 8.5, saturatedFat: 4.9, fiber: 2.2, sugars: 4.8, sodium: 4, potassium: 143, calcium: 15, iron: 2.4, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_popcorn',
    name: 'Popcorn (Air-Popped)',
    icon: '🍿',
    category: 'snacks',
    portionDescription: '3 cups',
    estimatedGrams: 24,
    aliases: ['popcorn', 'snack'],
    nutrients: n({ calories: 93, protein: 3.1, carbs: 18.6, fat: 1.1, saturatedFat: 0.2, fiber: 3.5, sugars: 0.2, sodium: 2, potassium: 79, calcium: 2, iron: 0.8, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_protein_bar',
    name: 'Protein Bar',
    icon: '🍫',
    category: 'snacks',
    portionDescription: '1 bar',
    estimatedGrams: 60,
    aliases: ['protein bar', 'bar', 'quest bar'],
    nutrients: n({ calories: 210, protein: 20, carbs: 22, fat: 7, saturatedFat: 2.5, fiber: 5, sugars: 3, sodium: 210, potassium: 150, calcium: 120, iron: 1.5, vitaminC: 0, vitaminD: 0, vitaminB12: 0.4 })
  },
  {
    id: 'food_granola_bar',
    name: 'Granola / Oat Bar',
    icon: '🌾',
    category: 'snacks',
    portionDescription: '1 bar',
    estimatedGrams: 35,
    aliases: ['granola bar', 'cereal bar', 'oat bar'],
    nutrients: n({ calories: 148, protein: 2.6, carbs: 24, fat: 4.9, saturatedFat: 0.7, fiber: 2, sugars: 9.5, sodium: 105, potassium: 85, calcium: 20, iron: 0.8, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_hummus',
    name: 'Hummus',
    icon: '🫘',
    category: 'snacks',
    portionDescription: '2 tbsp',
    estimatedGrams: 30,
    aliases: ['hummus', 'houmous', 'dip', 'chickpea dip'],
    nutrients: n({ calories: 70, protein: 2.4, carbs: 4.3, fat: 5.1, saturatedFat: 0.7, fiber: 1.8, sugars: 0.2, sodium: 130, potassium: 68, calcium: 12, iron: 0.7, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_baby_carrots',
    name: 'Baby Carrots',
    icon: '🥕',
    category: 'snacks',
    portionDescription: '10 carrots',
    estimatedGrams: 100,
    aliases: ['carrots', 'baby carrots', 'carrot', 'veg'],
    nutrients: n({ calories: 35, protein: 0.6, carbs: 8.2, fat: 0.1, saturatedFat: 0, fiber: 2.9, sugars: 4.8, sodium: 78, potassium: 237, calcium: 32, iron: 0.9, vitaminC: 3, vitaminD: 0, vitaminB12: 0 })
  },

  // Protein
  {
    id: 'food_chicken_breast',
    name: 'Grilled Chicken Breast',
    icon: '🍗',
    category: 'protein',
    portionDescription: '100g cooked',
    estimatedGrams: 100,
    aliases: ['chicken', 'chicken breast', 'grilled chicken'],
    nutrients: n({ calories: 165, protein: 31, carbs: 0, fat: 3.6, saturatedFat: 1, fiber: 0, sugars: 0, sodium: 74, potassium: 256, calcium: 15, iron: 1, vitaminC: 0, vitaminD: 0.1, vitaminB12: 0.3 })
  },
  {
    id: 'food_canned_tuna',
    name: 'Canned Tuna in Water',
    icon: '🐟',
    category: 'protein',
    portionDescription: '½ can drained',
    estimatedGrams: 75,
    aliases: ['tuna', 'canned tuna', 'fish'],
    nutrients: n({ calories: 87, protein: 19.1, carbs: 0, fat: 0.7, saturatedFat: 0.2, fiber: 0, sugars: 0, sodium: 205, potassium: 178, calcium: 8, iron: 1.1, vitaminC: 0, vitaminD: 1.5, vitaminB12: 2.2 })
  },
  {
    id: 'food_smoked_salmon',
    name: 'Smoked Salmon',
    icon: '🍣',
    category: 'protein',
    portionDescription: '2 oz (56g)',
    estimatedGrams: 56,
    aliases: ['salmon', 'smoked salmon', 'lox', 'fish'],
    nutrients: n({ calories: 66, protein: 10.2, carbs: 0, fat: 2.4, saturatedFat: 0.5, fiber: 0, sugars: 0, sodium: 376, potassium: 98, calcium: 6, iron: 0.5, vitaminC: 0, vitaminD: 9.6, vitaminB12: 1.8 })
  },
  {
    id: 'food_turkey_slices',
    name: 'Sliced Turkey Breast',
    icon: '🥩',
    category: 'protein',
    portionDescription: '2 deli slices',
    estimatedGrams: 56,
    aliases: ['turkey', 'deli turkey', 'turkey slices'],
    nutrients: n({ calories: 58, protein: 11.5, carbs: 0.8, fat: 0.7, saturatedFat: 0.2, fiber: 0, sugars: 0.5, sodium: 420, potassium: 145, calcium: 6, iron: 0.4, vitaminC: 0, vitaminD: 0, vitaminB12: 0.4 })
  },
  {
    id: 'food_tofu_firm',
    name: 'Firm Tofu',
    icon: '🍱',
    category: 'protein',
    portionDescription: '100g serving',
    estimatedGrams: 100,
    aliases: ['tofu', 'firm tofu', 'soya'],
    nutrients: n({ calories: 144, protein: 15.8, carbs: 2.8, fat: 8.7, saturatedFat: 1.3, fiber: 2.3, sugars: 0.7, sodium: 14, potassium: 237, calcium: 683, iron: 2.7, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },

  // Spreads & Sides
  {
    id: 'food_butter',
    name: 'Butter',
    icon: '🧈',
    category: 'spreads',
    portionDescription: '1 pat / 1 tsp',
    estimatedGrams: 5,
    aliases: ['butter', 'salted butter', 'spread'],
    nutrients: n({ calories: 36, protein: 0, carbs: 0, fat: 4.1, saturatedFat: 2.6, fiber: 0, sugars: 0, sodium: 32, potassium: 1, calcium: 1, iron: 0, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_peanut_butter',
    name: 'Peanut Butter',
    icon: '🥜',
    category: 'spreads',
    portionDescription: '1 tbsp',
    estimatedGrams: 16,
    aliases: ['peanut butter', 'pb', 'nut butter'],
    nutrients: n({ calories: 94, protein: 3.6, carbs: 3.6, fat: 8.2, saturatedFat: 1.6, fiber: 0.9, sugars: 1.7, sodium: 73, potassium: 90, calcium: 8, iron: 0.3, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_almond_butter',
    name: 'Almond Butter',
    icon: '🥜',
    category: 'spreads',
    portionDescription: '1 tbsp',
    estimatedGrams: 16,
    aliases: ['almond butter', 'nut butter'],
    nutrients: n({ calories: 98, protein: 3.4, carbs: 3, fat: 8.9, saturatedFat: 0.7, fiber: 1.6, sugars: 0.7, sodium: 1, potassium: 120, calcium: 56, iron: 0.6, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_cream_cheese',
    name: 'Cream Cheese',
    icon: '🧀',
    category: 'spreads',
    portionDescription: '1 tbsp',
    estimatedGrams: 15,
    aliases: ['cream cheese', 'philadelphia', 'spread'],
    nutrients: n({ calories: 51, protein: 0.9, carbs: 0.8, fat: 5.1, saturatedFat: 3, fiber: 0, sugars: 0.5, sodium: 47, potassium: 20, calcium: 14, iron: 0, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_jam',
    name: 'Jam / Marmalade',
    icon: '🍓',
    category: 'spreads',
    portionDescription: '1 tbsp',
    estimatedGrams: 20,
    aliases: ['jam', 'jelly', 'marmalade', 'preserve'],
    nutrients: n({ calories: 56, protein: 0.1, carbs: 13.8, fat: 0, saturatedFat: 0, fiber: 0.2, sugars: 9.7, sodium: 6, potassium: 15, calcium: 4, iron: 0.1, vitaminC: 2, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_honey',
    name: 'Honey',
    icon: '🍯',
    category: 'spreads',
    portionDescription: '1 tbsp',
    estimatedGrams: 21,
    aliases: ['honey', 'syrup'],
    nutrients: n({ calories: 64, protein: 0.1, carbs: 17.3, fat: 0, saturatedFat: 0, fiber: 0, sugars: 17.2, sodium: 1, potassium: 11, calcium: 1, iron: 0.1, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_olive_oil',
    name: 'Olive Oil',
    icon: '🫒',
    category: 'spreads',
    portionDescription: '1 tbsp',
    estimatedGrams: 14,
    aliases: ['olive oil', 'oil', 'evoo'],
    nutrients: n({ calories: 119, protein: 0, carbs: 0, fat: 13.5, saturatedFat: 1.9, fiber: 0, sugars: 0, sodium: 0, potassium: 0, calcium: 0, iron: 0.1, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },

  // Drinks
  {
    id: 'food_black_coffee',
    name: 'Black Coffee / Americano',
    icon: '☕',
    category: 'drinks',
    portionDescription: '1 cup (240 ml)',
    estimatedGrams: 240,
    aliases: ['coffee', 'black coffee', 'americano', 'espresso', 'tea'],
    nutrients: n({ calories: 2, protein: 0.3, carbs: 0, fat: 0, saturatedFat: 0, fiber: 0, sugars: 0, sodium: 5, potassium: 116, calcium: 5, iron: 0, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_coffee_splash_milk',
    name: 'Coffee / Tea with Splash of Milk',
    icon: '☕',
    category: 'drinks',
    portionDescription: '1 cup (2 tbsp milk)',
    estimatedGrams: 250,
    aliases: ['coffee with milk', 'tea with milk', 'white coffee', 'builders tea'],
    nutrients: n({ calories: 18, protein: 1.3, carbs: 1.5, fat: 0.6, saturatedFat: 0.4, fiber: 0, sugars: 1.5, sodium: 18, potassium: 158, calcium: 42, iron: 0, vitaminC: 0, vitaminD: 0.4, vitaminB12: 0.2 })
  },
  {
    id: 'food_latte_2pct',
    name: 'Latte / Flat White (2% Milk)',
    icon: '☕',
    category: 'drinks',
    portionDescription: '12 oz cup',
    estimatedGrams: 355,
    aliases: ['latte', 'cappuccino', 'flat white', 'coffee', 'milk coffee'],
    nutrients: n({ calories: 150, protein: 9.8, carbs: 14.5, fat: 5.8, saturatedFat: 3.6, fiber: 0, sugars: 14, sodium: 140, potassium: 440, calcium: 350, iron: 0.1, vitaminC: 0, vitaminD: 3.4, vitaminB12: 1.5 })
  },
  {
    id: 'food_latte_oat',
    name: 'Latte (Oat Milk)',
    icon: '☕',
    category: 'drinks',
    portionDescription: '12 oz cup',
    estimatedGrams: 355,
    aliases: ['oat latte', 'latte', 'oat flat white', 'oat milk coffee'],
    nutrients: n({ calories: 145, protein: 3.6, carbs: 19, fat: 6, saturatedFat: 0.6, fiber: 2.2, sugars: 8.5, sodium: 120, potassium: 460, calcium: 410, iron: 0.4, vitaminC: 0, vitaminD: 4, vitaminB12: 1.4 })
  },
  {
    id: 'food_orange_juice',
    name: 'Orange Juice (100%)',
    icon: '🧃',
    category: 'drinks',
    portionDescription: '1 glass (240 ml)',
    estimatedGrams: 248,
    aliases: ['orange juice', 'oj', 'juice'],
    nutrients: n({ calories: 112, protein: 1.7, carbs: 25.8, fat: 0.5, saturatedFat: 0.1, fiber: 0.5, sugars: 20.8, sodium: 2, potassium: 496, calcium: 27, iron: 0.5, vitaminC: 124, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_wine',
    name: 'Glass of Wine (Red/White)',
    icon: '🍷',
    category: 'drinks',
    portionDescription: '5 oz (150 ml)',
    estimatedGrams: 150,
    aliases: ['wine', 'red wine', 'white wine', 'prosecco'],
    nutrients: n({ calories: 125, protein: 0.1, carbs: 3.8, fat: 0, saturatedFat: 0, fiber: 0, sugars: 1.2, sodium: 6, potassium: 187, calcium: 12, iron: 0.7, vitaminC: 0, vitaminD: 0, vitaminB12: 0 })
  },
  {
    id: 'food_beer',
    name: 'Regular Beer / Lager',
    icon: '🍺',
    category: 'drinks',
    portionDescription: '12 oz / 355 ml',
    estimatedGrams: 355,
    aliases: ['beer', 'lager', 'pint', 'ale'],
    nutrients: n({ calories: 153, protein: 1.6, carbs: 12.6, fat: 0, saturatedFat: 0, fiber: 0, sugars: 0, sodium: 14, potassium: 96, calcium: 14, iron: 0.1, vitaminC: 0, vitaminD: 0, vitaminB12: 0.1 })
  }
];

export const SUPPLEMENT_PRESETS = [
  {
    id: 'supp_multivitamin',
    name: 'Daily Multivitamin',
    icon: '💊',
    category: 'supplements',
    portionDescription: '1 tablet/capsule',
    estimatedGrams: 1,
    aliases: ['multivitamin', 'multi', 'vitamin', 'vitamins', 'supplement', 'pill'],
    nutrients: n({ calories: 0, vitaminC: 90, vitaminD: 20, vitaminB12: 6, iron: 9, calcium: 150, potassium: 80 })
  },
  {
    id: 'supp_multivitamin_iron_free',
    name: 'Daily Multivitamin (Iron-Free)',
    icon: '💊',
    category: 'supplements',
    portionDescription: '1 tablet/capsule',
    estimatedGrams: 1,
    aliases: ['multivitamin', 'iron free', 'vitamin', 'supplement'],
    nutrients: n({ calories: 0, vitaminC: 90, vitaminD: 20, vitaminB12: 6, iron: 0, calcium: 150, potassium: 80 })
  },
  {
    id: 'supp_multivitamin_high_potency',
    name: 'High-Potency Multivitamin',
    icon: '💊',
    category: 'supplements',
    portionDescription: '2 capsules (full daily dose)',
    estimatedGrams: 2,
    aliases: ['multivitamin', 'high potency', 'two per day', '2 a day', 'vitamin'],
    nutrients: n({ calories: 0, vitaminC: 180, vitaminD: 25, vitaminB12: 24, iron: 18, calcium: 200, potassium: 99 })
  },
  {
    id: 'supp_vit_d_1000',
    name: 'Vitamin D3 (1000 IU)',
    icon: '☀️',
    category: 'supplements',
    portionDescription: '1 softgel (25 mcg)',
    estimatedGrams: 1,
    aliases: ['vitamin d', 'vitamin d3', 'd3', '1000 iu'],
    nutrients: n({ calories: 0, vitaminD: 25 })
  },
  {
    id: 'supp_vit_d_2000',
    name: 'Vitamin D3 (2000 IU)',
    icon: '☀️',
    category: 'supplements',
    portionDescription: '1 softgel (50 mcg)',
    estimatedGrams: 1,
    aliases: ['vitamin d', 'vitamin d3', 'd3', '2000 iu'],
    nutrients: n({ calories: 0, vitaminD: 50 })
  },
  {
    id: 'supp_vit_b12',
    name: 'Vitamin B12',
    icon: '💊',
    category: 'supplements',
    portionDescription: '1 tablet (500 mcg)',
    estimatedGrams: 1,
    aliases: ['vitamin b12', 'b12', 'methylcobalamin'],
    nutrients: n({ calories: 0, vitaminB12: 500 })
  },
  {
    id: 'supp_vit_c',
    name: 'Vitamin C (500 mg)',
    icon: '🍊',
    category: 'supplements',
    portionDescription: '1 tablet',
    estimatedGrams: 1,
    aliases: ['vitamin c', 'ascorbic acid'],
    nutrients: n({ calories: 0, vitaminC: 500 })
  },
  {
    id: 'supp_calcium_d',
    name: 'Calcium + Vitamin D',
    icon: '🦴',
    category: 'supplements',
    portionDescription: '1 tablet',
    estimatedGrams: 2,
    aliases: ['calcium', 'calcium d', 'bone'],
    nutrients: n({ calories: 0, calcium: 500, vitaminD: 10 })
  },
  {
    id: 'supp_iron',
    name: 'Iron Supplement (18 mg)',
    icon: '💊',
    category: 'supplements',
    portionDescription: '1 tablet',
    estimatedGrams: 1,
    aliases: ['iron', 'ferrous'],
    nutrients: n({ calories: 0, iron: 18 })
  },
  {
    id: 'supp_omega3',
    name: 'Omega-3 Fish Oil',
    icon: '🐟',
    category: 'supplements',
    portionDescription: '1 softgel (1000 mg)',
    estimatedGrams: 1,
    aliases: ['omega 3', 'fish oil', 'epa', 'dha'],
    nutrients: n({ calories: 10, fat: 1, saturatedFat: 0.2 })
  }
];

COMMON_FOODS.push(...SUPPLEMENT_PRESETS);

const BUILT_IN_FOOD_MAP = new Map(COMMON_FOODS.map((f) => [f.id, f]));

export function isBuiltInFoodId(id) {
  return BUILT_IN_FOOD_MAP.has(id);
}

export function scaleFoodToMealItem(food, quantity = 1) {
  const qty = Math.max(0.1, Number(quantity) || 1);
  const raw = food?.nutrients || {};
  const scaledRaw = {};
  for (const [key, val] of Object.entries(raw)) {
    scaledRaw[key] = (Number(val) || 0) * qty;
  }
  const basePortion = String(food?.portionDescription || '1 serving').trim();
  const portionDescription = qty === 1 ? basePortion : `${roundTo(qty, 2)} × ${basePortion}`;
  return {
    id: generateId('item'),
    name: String(food?.name || 'Food').trim(),
    icon: food?.icon || getCategoryDefaultIcon(food?.category),
    portionDescription,
    estimatedGrams: Math.round((Number(food?.estimatedGrams) || 0) * qty),
    nutrients: normalizeNutrients(scaledRaw)
  };
}

export function getAllAvailableFoods(customFoods = []) {
  const overrideMap = new Map();
  const pureCustom = [];

  for (const raw of Array.isArray(customFoods) ? customFoods : []) {
    if (!raw || !raw.id) continue;
    const builtIn = BUILT_IN_FOOD_MAP.get(raw.id);
    if (builtIn) {
      overrideMap.set(raw.id, {
        ...builtIn,
        ...raw,
        custom: false,
        isOverride: true,
        icon: raw.icon || builtIn.icon || getCategoryDefaultIcon(raw.category || builtIn.category),
        aliases: Array.from(new Set([...(builtIn.aliases || []), ...(Array.isArray(raw.aliases) ? raw.aliases : [])])),
        nutrients: normalizeNutrients(raw.nutrients)
      });
    } else {
      pureCustom.push({
        ...raw,
        custom: true,
        isOverride: false,
        icon: raw.icon || getCategoryDefaultIcon(raw.category),
        aliases: Array.isArray(raw.aliases) ? raw.aliases : [],
        nutrients: normalizeNutrients(raw.nutrients)
      });
    }
  }

  return [
    ...pureCustom,
    ...COMMON_FOODS.map((f) => overrideMap.get(f.id) || f)
  ];
}

export function resolveFoodIcon(name, customFoods = []) {
  const q = String(name || '').trim().toLowerCase();
  if (!q) return null;
  const all = getAllAvailableFoods(customFoods);

  const exact = all.find(
    (f) => f.name.toLowerCase() === q || (f.aliases || []).some((a) => a.toLowerCase() === q)
  );
  if (exact?.icon) return exact.icon;

  const partial = all.find((f) => {
    const fn = f.name.toLowerCase();
    return fn.startsWith(q) || q.startsWith(fn) || (f.aliases || []).some((a) => {
      const al = a.toLowerCase();
      return al.length >= 3 && (q === al || q.includes(al));
    });
  });
  return partial?.icon || null;
}

export function resolveMealIcons(meal, customFoods = []) {
  if (!meal) return [];
  const icons = [];
  const seen = new Set();
  const pushIcon = (ic) => {
    if (ic && !seen.has(ic) && icons.length < 4) {
      seen.add(ic);
      icons.push(ic);
    }
  };

  for (const it of meal.items || []) {
    pushIcon(it.icon || resolveFoodIcon(it.name, customFoods));
  }
  if (icons.length === 0) {
    pushIcon(meal.icon || resolveFoodIcon(meal.mealName, customFoods));
  }
  return icons;
}

export function searchFoods(allFoods = [], query = '', category = 'all') {
  const q = String(query || '').trim().toLowerCase();
  const filtered = allFoods.filter((food) => {
    if (category === 'saved') return Boolean(food.custom || food.isOverride);
    if (category && category !== 'all') return food.category === category;
    return true;
  });

  if (!q) return filtered;

  const scored = [];
  for (const food of filtered) {
    const name = String(food.name || '').toLowerCase();
    const portion = String(food.portionDescription || '').toLowerCase();
    const aliases = (food.aliases || []).map((a) => String(a).toLowerCase());

    let score = 0;
    if (name.startsWith(q)) {
      score = 3;
    } else if (
      name.split(/[\s/\-(),]+/).some((word) => word.startsWith(q)) ||
      aliases.some((alias) => alias.startsWith(q) || alias.split(/\s+/).some((w) => w.startsWith(q)))
    ) {
      score = 2;
    } else if (
      name.includes(q) ||
      portion.includes(q) ||
      aliases.some((alias) => alias.includes(q))
    ) {
      score = 1;
    }

    if (score > 0) {
      scored.push({ food, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aSaved = Boolean(a.food.custom || a.food.isOverride);
    const bSaved = Boolean(b.food.custom || b.food.isOverride);
    if (bSaved !== aSaved) {
      return bSaved ? 1 : -1;
    }
    return a.food.name.localeCompare(b.food.name);
  });

  return scored.map((entry) => entry.food);
}
