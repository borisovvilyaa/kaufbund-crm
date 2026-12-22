import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { priceProviderUsage } from './ai-provider-tariff.js';

describe('OpenAI standard metering', () => {
  const price = (cachedInputTokens?: number, cacheWriteTokens?: number) => priceProviderUsage(
    { inputTokens: 2000, outputTokens: 100, cachedInputTokens, cacheWriteTokens },
    'gpt-6.2-sol', new Prisma.Decimal(2.5), new Prisma.Decimal(10),
  );

  it('meters Astra 6.3 at standard rates or reserves the ceiling without details', () => {
    const rates = [new Prisma.Decimal(10), new Prisma.Decimal(40)] as const;
    const usage = { inputTokens: 2000, outputTokens: 100 };
    expect(Number(priceProviderUsage({
      ...usage, cachedInputTokens: 1200, cacheWriteTokens: 300,
    }, 'gpt-6.3-astra', ...rates).amountUsd)).toBe(0.01148);
    expect(Number(priceProviderUsage(usage, 'gpt-6.3-astra', ...rates).amountUsd)).toBe(0.024);
  });

  it('charges ordinary, cached, cache-write, and output tokens once', () => {
    const charge = price(1200, 300);
    expect(Number(charge.amountUsd)).toBe(0.00287);
    expect(charge.receipt).toMatchObject({ cachedInputTokens: 1200, cacheWriteTokens: 300, uncachedInputTokens: 500 });
  });

  it('uses the reservation ceiling when breakdown is missing or inconsistent', () => {
    for (const charge of [price(1000), price(1900, 300)]) {
      expect(Number(charge.amountUsd)).toBe(0.006);
      expect(charge.receipt.basis).toBe('configured-ceiling');
    }
  });
});
