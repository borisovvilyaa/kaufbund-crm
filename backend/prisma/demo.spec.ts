import { OrderStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { buildDemoOrders, DEMO_CLIENTS, DEMO_CURRENCY, DEMO_PRODUCTS } from './demo-data.js';
import { assertSafeDemoDatabase } from './demo-safety.js';

describe('Kaufbund demo data', () => {
  const anchor = new Date('2026-12-22T12:00:00.000Z');

  it('creates a deterministic 12-customer, 12-product, 165-order dataset across three periods', () => {
    const first = buildDemoOrders(anchor);
    const second = buildDemoOrders(anchor);
    expect(DEMO_CLIENTS).toHaveLength(12);
    expect(DEMO_PRODUCTS).toHaveLength(12);
    expect(first).toHaveLength(165);
    expect(first).toEqual(second);
    expect(first.filter(({ status }) => status === OrderStatus.COMPLETED)).toHaveLength(105);
    expect(first.filter(({ status }) => status === OrderStatus.CONFIRMED)).toHaveLength(25);
    expect(first.filter(({ status }) => status === OrderStatus.DRAFT)).toHaveLength(24);
    expect(first.filter(({ status }) => status === OrderStatus.CANCELLED)).toHaveLength(11);
    expect(first.some(({ createdAt }) => createdAt > new Date('2026-11-22T00:00:00.000Z'))).toBe(true);
    expect(first.some(({ createdAt }) => createdAt < new Date('2026-10-23T00:00:00.000Z'))).toBe(true);
  });

  it('keeps the README example and low-stock products in the catalog', () => {
    expect(DEMO_CLIENTS.find(({ companyName }) => companyName === 'Studio Alba')).toBeDefined();
    expect(DEMO_CURRENCY).toBe('USD');
    expect(DEMO_PRODUCTS.find(({ name }) => name === 'Espresso Roma')).toMatchObject({
      businessPrice: '18.00', finalStock: 86, unit: 'bag',
    });
    expect(DEMO_PRODUCTS.filter(({ finalStock, minimum }) => finalStock <= minimum)).toHaveLength(5);
    expect(buildDemoOrders(anchor)[0]).toMatchObject({
      status: OrderStatus.COMPLETED,
      clientKey: 'studio-alba',
      items: [{ productKey: 'espresso-roma', quantity: 60 }],
    });
  });
});

describe('demo database safety', () => {
  it('allows only local databases unless the Docker service host is explicitly enabled', () => {
    expect(() => assertSafeDemoDatabase({
      databaseUrl: 'postgresql://user:pass@127.0.0.1:5432/kaufbund',
      nodeEnv: 'development',
      allowDockerDatabaseHost: undefined,
    })).not.toThrow();
    expect(() => assertSafeDemoDatabase({
      databaseUrl: 'postgresql://user:pass@postgres:5432/kaufbund',
      nodeEnv: 'development',
      allowDockerDatabaseHost: undefined,
    })).toThrow(/localhost/);
    expect(() => assertSafeDemoDatabase({
      databaseUrl: 'postgresql://user:pass@postgres:5432/kaufbund',
      nodeEnv: 'development',
      allowDockerDatabaseHost: 'true',
    })).not.toThrow();
    expect(() => assertSafeDemoDatabase({
      databaseUrl: 'postgresql://user:pass@db.example.com:5432/kaufbund',
      nodeEnv: 'development',
      allowDockerDatabaseHost: 'true',
    })).toThrow(/localhost/);
  });

  it('refuses production and invalid database targets', () => {
    expect(() => assertSafeDemoDatabase({
      databaseUrl: 'postgresql://localhost/kaufbund',
      nodeEnv: 'production',
      allowDockerDatabaseHost: undefined,
    })).toThrow(/production/);
    expect(() => assertSafeDemoDatabase({
      databaseUrl: undefined,
      nodeEnv: 'development',
      allowDockerDatabaseHost: undefined,
    })).toThrow(/DATABASE_URL/);
    expect(() => assertSafeDemoDatabase({
      databaseUrl: 'mysql://localhost/kaufbund',
      nodeEnv: 'development',
      allowDockerDatabaseHost: undefined,
    })).toThrow(/PostgreSQL/);
  });
});
