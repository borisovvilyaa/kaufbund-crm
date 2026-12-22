import { Prisma } from '@prisma/client';

export const ASTRA_STANDARD = { ordinary: 8, read: 0.4, write: 10, output: 40 } as const;

export type MeteredTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
};

export function priceProviderUsage(
  usage: MeteredTokenUsage,
  model: string,
  inputCeiling: Prisma.Decimal,
  outputRate: Prisma.Decimal,
) {
  const { inputTokens, outputTokens, cachedInputTokens, cacheWriteTokens } = usage;
  const hasBreakdown = cachedInputTokens !== undefined && cacheWriteTokens !== undefined &&
    [cachedInputTokens, cacheWriteTokens].every(value => Number.isSafeInteger(value) && value >= 0) &&
    cachedInputTokens + cacheWriteTokens <= inputTokens;
  // Standard, short-context pricing with default 30-minute writes.
  const tariff = model === 'gpt-6.3-astra' ? ASTRA_STANDARD
    : model === 'gpt-6.2-sol' ? { ordinary: 2, read: 0.1, write: 2.5, output: 10 }
    : model === 'gpt-6-luna' ? { ordinary: 0.1, read: 0.01, write: 0.125, output: 0.5 }
    : undefined;
  const verifiedTariff = tariff && inputCeiling.eq(tariff.write) && outputRate.eq(tariff.output) &&
    inputTokens <= 272000 && hasBreakdown ? tariff : undefined;
  const input = verifiedTariff
    ? new Prisma.Decimal(verifiedTariff.ordinary).mul(inputTokens - cachedInputTokens! - cacheWriteTokens!)
      .plus(new Prisma.Decimal(verifiedTariff.read).mul(cachedInputTokens!))
      .plus(new Prisma.Decimal(verifiedTariff.write).mul(cacheWriteTokens!))
    : inputCeiling.mul(inputTokens);
  return {
    amountUsd: input.plus(outputRate.mul(outputTokens)).div(1_000_000).toDecimalPlaces(6, Prisma.Decimal.ROUND_UP),
    receipt: {
      basis: verifiedTariff ? 'openai-standard-short-context-30m' : 'configured-ceiling',
      inputRatePerMillionUsd: verifiedTariff?.ordinary ?? Number(inputCeiling),
      outputRatePerMillionUsd: Number(outputRate),
      ...(verifiedTariff ? { cachedRatePerMillionUsd: verifiedTariff.read, cacheWriteRatePerMillionUsd: verifiedTariff.write } : {}),
      ...(hasBreakdown ? { cachedInputTokens, cacheWriteTokens, uncachedInputTokens: inputTokens - cachedInputTokens - cacheWriteTokens } : {}),
    },
  };
}
