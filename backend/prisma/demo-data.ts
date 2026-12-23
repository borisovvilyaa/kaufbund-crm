import { createHash } from 'node:crypto';
import { OrderStatus } from '@prisma/client';

export const DEMO_ORDER_PREFIX = 'KCRM-DEMO-';
export const DEMO_CURRENCY = 'USD';

const CLIENT_SEEDS = [
  { key: 'studio-alba', name: 'Mia Rossi', companyName: 'Studio Alba', email: 'studio-alba@kaufbund-demo.test', city: 'Hannover' },
  { key: 'northstar', name: 'Jonas Meyer', companyName: 'Northstar Coffee', email: 'northstar@kaufbund-demo.test', city: 'Hamburg' },
  { key: 'lindenhof', name: 'Clara Vogt', companyName: 'Lindenhof Café', email: 'lindenhof@kaufbund-demo.test', city: 'Braunschweig' },
  { key: 'bluebird', name: 'Noah Becker', companyName: 'Bluebird Roasters', email: 'bluebird@kaufbund-demo.test', city: 'Berlin' },
  { key: 'morrow', name: 'Emilia Wolf', companyName: 'Morrow Market', email: 'morrow@kaufbund-demo.test', city: 'Leipzig' },
  { key: 'corner-house', name: 'Luca Fischer', companyName: 'Corner House Supply', email: 'corner-house@kaufbund-demo.test', city: 'Bremen' },
  { key: 'harbor', name: 'Amira Klein', companyName: 'Harbor Coffee Bar', email: 'harbor@kaufbund-demo.test', city: 'Kiel' },
  { key: 'juniper', name: 'Paul Neumann', companyName: 'Juniper & Co.', email: 'juniper@kaufbund-demo.test', city: 'Münster' },
  { key: 'copper-lane', name: 'Sofia Richter', companyName: 'Copper Lane Café', email: 'copper-lane@kaufbund-demo.test', city: 'Dresden' },
  { key: 'sunroom', name: 'Theo Brandt', companyName: 'Sunroom Coffee', email: 'sunroom@kaufbund-demo.test', city: 'Kassel' },
  { key: 'elm-oak', name: 'Lea Hartmann', companyName: 'Elm & Oak Market', email: 'elm-oak@kaufbund-demo.test', city: 'Göttingen' },
  { key: 'bloom-bean', name: 'Milan Schuster', companyName: 'Bloom & Bean', email: 'bloom-bean@kaufbund-demo.test', city: 'Osnabrück' },
] as const;

function demoClientId(key: string) {
  const bytes = createHash('sha256').update(`kaufbund-demo-client:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export const DEMO_CLIENTS = CLIENT_SEEDS.map((client) => ({
  ...client,
  id: demoClientId(client.key),
}));

export const DEMO_PRODUCTS = [
  { key: 'espresso-roma', name: 'Espresso Roma', sku: 'KB-DEMO-ESP-001', slug: 'kaufbund-demo-espresso-roma', businessPrice: '18.00', retailPrice: '25.00', unit: 'bag', weightGrams: 1000, finalStock: 86, minimum: 10 },
  { key: 'filter-no-3', name: 'Filter Blend No. 3', sku: 'KB-DEMO-FLT-002', slug: 'kaufbund-demo-filter-blend-3', businessPrice: '14.00', retailPrice: '21.00', unit: 'bag', weightGrams: 1000, finalStock: 3, minimum: 8 },
  { key: 'kenya-aa', name: 'Single Origin Kenya', sku: 'KB-DEMO-KEN-003', slug: 'kaufbund-demo-single-origin-kenya', businessPrice: '22.00', retailPrice: '30.00', unit: 'bag', weightGrams: 1000, finalStock: 5, minimum: 10 },
  { key: 'decaf-house', name: 'Decaf House Blend', sku: 'KB-DEMO-DEC-004', slug: 'kaufbund-demo-decaf-house-blend', businessPrice: '16.00', retailPrice: '24.00', unit: 'bag', weightGrams: 1000, finalStock: 4, minimum: 8 },
  { key: 'cocoa-nibs', name: 'Cocoa Nibs', sku: 'KB-DEMO-COC-005', slug: 'kaufbund-demo-cocoa-nibs', businessPrice: '12.00', retailPrice: '18.00', unit: 'pack', weightGrams: 500, finalStock: 22, minimum: 6 },
  { key: 'paper-cups', name: 'Paper Cups 12 oz', sku: 'KB-DEMO-CUP-006', slug: 'kaufbund-demo-paper-cups-12oz', businessPrice: '9.00', retailPrice: '15.00', unit: 'box', weightGrams: null, finalStock: 4, minimum: 8 },
  { key: 'oat-milk', name: 'Barista Oat Milk', sku: 'KB-DEMO-OAT-007', slug: 'kaufbund-demo-barista-oat-milk', businessPrice: '22.00', retailPrice: '31.00', unit: 'case', weightGrams: null, finalStock: 28, minimum: 10 },
  { key: 'chai', name: 'Chai Concentrate', sku: 'KB-DEMO-CHA-008', slug: 'kaufbund-demo-chai-concentrate', businessPrice: '28.00', retailPrice: '39.00', unit: 'bottle', weightGrams: 1000, finalStock: 18, minimum: 5 },
  { key: 'vanilla', name: 'Vanilla Syrup', sku: 'KB-DEMO-VAN-009', slug: 'kaufbund-demo-vanilla-syrup', businessPrice: '11.00', retailPrice: '17.00', unit: 'bottle', weightGrams: 750, finalStock: 35, minimum: 8 },
  { key: 'ceramic-mugs', name: 'Ceramic Mugs', sku: 'KB-DEMO-MUG-010', slug: 'kaufbund-demo-ceramic-mugs', businessPrice: '7.00', retailPrice: '12.00', unit: 'piece', weightGrams: 350, finalStock: 31, minimum: 8 },
  { key: 'reusable-filters', name: 'Reusable Filters', sku: 'KB-DEMO-REF-011', slug: 'kaufbund-demo-reusable-filters', businessPrice: '6.00', retailPrice: '10.00', unit: 'piece', weightGrams: 100, finalStock: 9, minimum: 10 },
  { key: 'dark-roast', name: 'Dark Roast Blend', sku: 'KB-DEMO-DRK-012', slug: 'kaufbund-demo-dark-roast-blend', businessPrice: '19.00', retailPrice: '27.00', unit: 'bag', weightGrams: 1000, finalStock: 24, minimum: 8 },
] as const;

export type DemoProductKey = (typeof DEMO_PRODUCTS)[number]['key'];
export type DemoOrderPlan = {
  orderNumber: string;
  status: OrderStatus;
  clientKey: (typeof DEMO_CLIENTS)[number]['key'];
  items: Array<{ productKey: DemoProductKey; quantity: number }>;
  createdAt: Date;
};

type DemoBand = {
  minDaysAgo: number;
  maxDaysAgo: number;
  counts: Array<[OrderStatus, number]>;
};

const BANDS: DemoBand[] = [
  {
    minDaysAgo: 0,
    maxDaysAgo: 29,
    counts: [[OrderStatus.COMPLETED, 28], [OrderStatus.CONFIRMED, 5], [OrderStatus.DRAFT, 5], [OrderStatus.CANCELLED, 2]],
  },
  {
    minDaysAgo: 30,
    maxDaysAgo: 89,
    counts: [[OrderStatus.COMPLETED, 44], [OrderStatus.CONFIRMED, 10], [OrderStatus.DRAFT, 7], [OrderStatus.CANCELLED, 4]],
  },
  {
    minDaysAgo: 90,
    maxDaysAgo: 179,
    counts: [[OrderStatus.COMPLETED, 33], [OrderStatus.CONFIRMED, 10], [OrderStatus.DRAFT, 12], [OrderStatus.CANCELLED, 5]],
  },
];

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(values: T[], random: () => number) {
  for (let index = values.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1));
    [values[index], values[swapIndex]] = [values[swapIndex]!, values[index]!];
  }
  return values;
}

export function buildDemoOrders(anchor: Date): DemoOrderPlan[] {
  const random = seededRandom(0x4b415546);
  const firstDay = Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate());
  const orders: DemoOrderPlan[] = [];

  for (const [bandIndex, band] of BANDS.entries()) {
    const statuses = band.counts.flatMap(([status, count]) => Array.from({ length: count }, () => status));
    shuffle(statuses, random);
    if (bandIndex === 0) {
      const completedIndex = statuses.indexOf(OrderStatus.COMPLETED);
      [statuses[0], statuses[completedIndex]] = [statuses[completedIndex]!, statuses[0]!];
    }

    for (const status of statuses) {
      const index = orders.length;
      const daysAgo = index === 0
        ? 7
        : band.minDaysAgo + Math.floor(random() * (band.maxDaysAgo - band.minDaysAgo + 1));
      const createdAt = new Date(firstDay - daysAgo * 24 * 60 * 60 * 1000);
      createdAt.setUTCHours(8 + Math.floor(random() * 10), Math.floor(random() * 60), 0, 0);
      const clientKey = index === 0
        ? 'studio-alba'
        : DEMO_CLIENTS[Math.floor(random() * DEMO_CLIENTS.length)]!.key;
      let items: DemoOrderPlan['items'];
      if (index === 0) {
        items = [{ productKey: 'espresso-roma', quantity: 60 }];
      } else {
        const productKeys = shuffle(DEMO_PRODUCTS.map(({ key }) => key), random);
        const itemCount = 1 + Math.floor(random() * 3);
        items = productKeys.slice(0, itemCount).map((productKey) => ({
          productKey,
          quantity: 1 + Math.floor(random() * 12),
        }));
        if (index % 4 === 0 && !items.some(({ productKey }) => productKey === 'espresso-roma')) {
          items[0] = { productKey: 'espresso-roma', quantity: 1 + Math.floor(random() * 12) };
        }
      }
      orders.push({
        orderNumber: `${DEMO_ORDER_PREFIX}${String(index + 1).padStart(6, '0')}`,
        status,
        clientKey,
        items,
        createdAt,
      });
    }
  }

  return orders;
}
