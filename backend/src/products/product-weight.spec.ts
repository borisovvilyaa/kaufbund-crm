import { packageGrams } from './product-weight.js';

test.each([
  ['Уголь, 1 кг', 1000], ['Уголь 0,5 кг', 500], ['Charcoal 100g', 100],
  ['Уголь 500 гр.', 500], ['Charcoal 1.001 kg', 1001],
])('recognizes %s', (name, grams) => expect(packageGrams(name)).toBe(grams));

test.each(['1,5 м', '25 см', '500 г / 1 кг', '2 × 100 г', '0 г', '100-500 g', '0.5 g', '500 gallons'])(
  'skips %s', name => expect(packageGrams(name)).toBeUndefined(),
);
