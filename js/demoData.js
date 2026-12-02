import { addDays, generateId, normalizeNutrients, toLocalDateKey } from './utils.js';

function makeBadgeThumbnail(emoji, bg1, bg2) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 160, 160);
    grad.addColorStop(0, bg1);
    grad.addColorStop(1, bg2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 160, 160);
    ctx.font = '64px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(emoji, 80, 84);
    return canvas.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

export function buildDemoDataset(baseWeightKg = 68) {
  const today = toLocalDateKey();

  const templates = [
    {
      mealType: 'breakfast',
      hour: 8,
      name: 'Greek Yogurt Berry Bowl',
      emoji: '🥣',
      colors: ['#0f766e', '#14b8a6'],
      confidence: 'high',
      transcript: 'Bowl of plain Greek yogurt with blueberries, chia seeds, and sliced almonds.',
      assumptions: ['Assumed 0% plain Greek yogurt (200g)', 'Assumed 1 tbsp chia seeds and 15g almonds'],
      items: [
        {
          name: 'Plain Greek Yogurt',
          portionDescription: '1 cup (200g)',
          estimatedGrams: 200,
          nutrients: { calories: 130, protein: 20, carbs: 8, fat: 1, saturatedFat: 0.5, fiber: 0, sugars: 6, sodium: 75, potassium: 280, calcium: 220, iron: 0.2, vitaminC: 0, vitaminD: 0, vitaminB12: 1.3 }
        },
        {
          name: 'Blueberries & Chia Seeds',
          portionDescription: '1/2 cup berries + 1 tbsp chia',
          estimatedGrams: 85,
          nutrients: { calories: 115, protein: 3, carbs: 16, fat: 4.5, saturatedFat: 0.5, fiber: 7, sugars: 7, sodium: 4, potassium: 120, calcium: 85, iron: 1.2, vitaminC: 7, vitaminD: 0, vitaminB12: 0 }
        },
        {
          name: 'Sliced Almonds',
          portionDescription: '15g handful',
          estimatedGrams: 15,
          nutrients: { calories: 87, protein: 3.2, carbs: 3.2, fat: 7.5, saturatedFat: 0.6, fiber: 1.8, sugars: 0.6, sodium: 0, potassium: 110, calcium: 40, iron: 0.6, vitaminC: 0, vitaminD: 0, vitaminB12: 0 }
        }
      ]
    },
    {
      mealType: 'lunch',
      hour: 13,
      name: 'Grilled Salmon & Quinoa Greens',
      emoji: '🥗',
      colors: ['#0369a1', '#0ea5e9'],
      confidence: 'high',
      transcript: 'Grilled salmon fillet over quinoa, spinach, avocado, and olive oil lemon dressing.',
      assumptions: ['Assumed 150g cooked salmon fillet', 'Included 1 tbsp extra virgin olive oil in dressing'],
      items: [
        {
          name: 'Grilled Atlantic Salmon',
          portionDescription: '150g fillet',
          estimatedGrams: 150,
          nutrients: { calories: 312, protein: 34, carbs: 0, fat: 19, saturatedFat: 4.1, fiber: 0, sugars: 0, sodium: 90, potassium: 620, calcium: 20, iron: 0.8, vitaminC: 0, vitaminD: 11.2, vitaminB12: 4.2 }
        },
        {
          name: 'Cooked Quinoa & Baby Spinach',
          portionDescription: '1 cup quinoa + 2 cups spinach',
          estimatedGrams: 220,
          nutrients: { calories: 235, protein: 9.5, carbs: 41, fat: 3.8, saturatedFat: 0.4, fiber: 6.5, sugars: 1.5, sodium: 58, potassium: 640, calcium: 90, iron: 4.2, vitaminC: 18, vitaminD: 0, vitaminB12: 0 }
        },
        {
          name: 'Avocado & Olive Oil Dressing',
          portionDescription: '1/3 avocado + 1 tbsp olive oil',
          estimatedGrams: 65,
          nutrients: { calories: 200, protein: 1, carbs: 4, fat: 21, saturatedFat: 2.9, fiber: 3.3, sugars: 0.3, sodium: 4, potassium: 240, calcium: 8, iron: 0.3, vitaminC: 5, vitaminD: 0, vitaminB12: 0 }
        }
      ]
    },
    {
      mealType: 'dinner',
      hour: 19,
      name: 'Herb Chicken, Sweet Potato & Broccoli',
      emoji: '🍗',
      colors: ['#7c2d12', '#ea580c'],
      confidence: 'medium',
      transcript: 'Roasted chicken breast with a medium sweet potato and steamed broccoli with light butter.',
      assumptions: ['Assumed 170g boneless skinless chicken breast', 'Assumed 1 tsp olive oil for roasting'],
      items: [
        {
          name: 'Roasted Chicken Breast',
          portionDescription: '170g portion',
          estimatedGrams: 170,
          nutrients: { calories: 280, protein: 52, carbs: 0, fat: 6.2, saturatedFat: 1.7, fiber: 0, sugars: 0, sodium: 380, potassium: 440, calcium: 24, iron: 1.6, vitaminC: 0, vitaminD: 0.2, vitaminB12: 0.6 }
        },
        {
          name: 'Baked Sweet Potato',
          portionDescription: '1 medium (150g)',
          estimatedGrams: 150,
          nutrients: { calories: 135, protein: 3, carbs: 31, fat: 0.2, saturatedFat: 0, fiber: 4.9, sugars: 9.5, sodium: 54, potassium: 540, calcium: 57, iron: 1.0, vitaminC: 29, vitaminD: 0, vitaminB12: 0 }
        },
        {
          name: 'Steamed Broccoli & Olive Oil',
          portionDescription: '1.5 cups + 1 tsp oil',
          estimatedGrams: 140,
          nutrients: { calories: 86, protein: 3.8, carbs: 9.5, fat: 5.0, saturatedFat: 0.7, fiber: 3.8, sugars: 2.2, sodium: 45, potassium: 410, calcium: 62, iron: 1.0, vitaminC: 92, vitaminD: 0, vitaminB12: 0 }
        }
      ]
    },
    {
      mealType: 'snack',
      hour: 15,
      name: 'Apple, Peanut Butter & Dark Chocolate',
      emoji: '🍎',
      colors: ['#9f1239', '#e11d48'],
      confidence: 'high',
      transcript: 'Honeycrisp apple slices with two tablespoons natural peanut butter.',
      assumptions: ['Assumed 2 tbsp unsalted natural peanut butter'],
      items: [
        {
          name: 'Honeycrisp Apple',
          portionDescription: '1 medium (180g)',
          estimatedGrams: 180,
          nutrients: { calories: 95, protein: 0.5, carbs: 25, fat: 0.3, saturatedFat: 0.1, fiber: 4.4, sugars: 19, sodium: 2, potassium: 195, calcium: 11, iron: 0.2, vitaminC: 8, vitaminD: 0, vitaminB12: 0 }
        },
        {
          name: 'Natural Peanut Butter',
          portionDescription: '2 tbsp (32g)',
          estimatedGrams: 32,
          nutrients: { calories: 190, protein: 8, carbs: 6, fat: 16, saturatedFat: 2.5, fiber: 2.8, sugars: 2, sodium: 120, potassium: 210, calcium: 16, iron: 0.6, vitaminC: 0, vitaminD: 0, vitaminB12: 0 }
        }
      ]
    },
    {
      mealType: 'lunch',
      hour: 12,
      name: 'Spicy Ramen & Crispy Dumplings',
      emoji: '🍜',
      colors: ['#b45309', '#f59e0b'],
      confidence: 'medium',
      transcript: 'Restaurant miso ramen with soft egg and 3 pork dumplings.',
      assumptions: ['Restaurant broth typically high in sodium (~1,600mg+)', 'Assumed full broth consumed'],
      items: [
        {
          name: 'Miso Ramen Bowl with Egg',
          portionDescription: '1 large bowl (650g)',
          estimatedGrams: 650,
          nutrients: { calories: 560, protein: 24, carbs: 72, fat: 19, saturatedFat: 6.2, fiber: 4.5, sugars: 7, sodium: 1890, potassium: 420, calcium: 85, iron: 3.1, vitaminC: 4, vitaminD: 1.1, vitaminB12: 1.0 }
        },
        {
          name: 'Pan-Seared Dumplings (3 pcs)',
          portionDescription: '3 pieces (95g)',
          estimatedGrams: 95,
          nutrients: { calories: 210, protein: 9, carbs: 24, fat: 8.5, saturatedFat: 2.4, fiber: 1.2, sugars: 1.8, sodium: 520, potassium: 140, calcium: 20, iron: 1.1, vitaminC: 2, vitaminD: 0, vitaminB12: 0.3 }
        }
      ]
    }
  ];

  const meals = [];
  for (let d = 9; d >= 0; d--) {
    const dk = addDays(today, -d);
    // Pick 3-4 meals per day
    const dayPicks = d % 3 === 1 ? [0, 4, 2] : [0, 1, 3, 2];
    const [yr, mo, dy] = dk.split('-').map(Number);

    for (const idx of dayPicks) {
      const tpl = templates[idx];
      const ts = new Date(yr, mo - 1, dy, tpl.hour, (d * 7) % 50, 0).getTime();
      const thumb = makeBadgeThumbnail(tpl.emoji, tpl.colors[0], tpl.colors[1]);
      meals.push({
        id: generateId('meal'),
        timestamp: ts,
        dateKey: dk,
        mealType: tpl.mealType,
        mealName: tpl.name,
        portionPercent: d % 4 === 0 && idx === 2 ? 90 : 100,
        thumbnailDataUrl: thumb,
        transcript: tpl.transcript,
        confidence: tpl.confidence,
        confidenceReason: 'Demo sample meal with clear portion description.',
        assumptions: [...tpl.assumptions],
        items: tpl.items.map((it) => ({
          id: generateId('item'),
          name: it.name,
          portionDescription: it.portionDescription,
          estimatedGrams: it.estimatedGrams,
          nutrients: normalizeNutrients(it.nutrients)
        }))
      });
    }
  }

  const weighIns = [
    { id: generateId('wt'), dateKey: addDays(today, -9), timestamp: Date.now() - 9 * 86400000, weightKg: Number(baseWeightKg) || 68.0, note: 'Morning baseline' },
    { id: generateId('wt'), dateKey: addDays(today, -6), timestamp: Date.now() - 6 * 86400000, weightKg: Number(((baseWeightKg || 68) - 0.2).toFixed(1)), note: 'Post-run' },
    { id: generateId('wt'), dateKey: addDays(today, -3), timestamp: Date.now() - 3 * 86400000, weightKg: Number(((baseWeightKg || 68) - 0.3).toFixed(1)), note: 'Morning fasted' },
    { id: generateId('wt'), dateKey: today, timestamp: Date.now(), weightKg: Number(((baseWeightKg || 68) - 0.5).toFixed(1)), note: 'Morning fasted' }
  ];

  return { meals, weighIns };
}
