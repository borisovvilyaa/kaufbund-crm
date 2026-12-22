import { Prisma } from '@prisma/client';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AiFinancialControlService } from './ai-financial-control.service.js';

describe('AiFinancialControlService', () => {
  it.each([[8, 40], [10, 39]])('rejects underfunded Astra rates %s/%s', async (input, output) => {
    await expect(new AiFinancialControlService({} as never).upsertModel('owner', {
      modelAlias: 'gpt-6.3-astra', pricingConfirmed: true, enabled: true,
      inputCostPerMillionUsd: input, outputCostPerMillionUsd: output,
    })).rejects.toThrow('Astra reservation rates');
  });

  it('accepts high technical ceilings independently of the money budget', async () => {
    const policy = {
      enabled: true, selectedModel: 'test-model', perRunLimitUsd: 0.5,
      globalTotalLimitUsd: 5, globalDailyLimitUsd: 5, globalMonthlyLimitUsd: 5,
      perUserDailyLimitUsd: null, maxInputTokens: 64000, maxOutputTokens: 8192, maxToolCalls: 40,
      model: { enabled: true, pricingVerifiedAt: new Date(), inputCostPerMillionUsd: 2.5, outputCostPerMillionUsd: 10 },
    };
    const service = new AiFinancialControlService({
      aiV2BudgetPolicy: { findUnique: vi.fn().mockResolvedValue(policy) },
    } as never);
    await expect(service.runtimePolicy()).resolves.toMatchObject({
      maxInputTokens: 64000, maxOutputTokens: 8192, maxToolCalls: 40, perRunLimitUsd: 0.5,
    });
  });

  it('counts earlier provider charges and all monthly windows against the total budget', async () => {
    const create = vi.fn();
    const tx = {
      aiV2BudgetPolicy: {
        findUnique: vi.fn().mockResolvedValue({
          enabled: true,
          model: { enabled: true, pricingVerifiedAt: new Date() },
          selectedModel: 'test-model',
          globalTotalLimitUsd: 5,
          priorSpentUsd: 1.5,
          perRunLimitUsd: 1,
          globalDailyLimitUsd: 5,
          globalMonthlyLimitUsd: 5,
        }),
      },
      aiV2BudgetWindow: {
        aggregate: vi.fn().mockResolvedValue({ _sum: { spentUsd: new Prisma.Decimal(2), reservedUsd: new Prisma.Decimal(0.6) } }),
      },
      aiV2BudgetReservation: { create },
    };
    const service = new AiFinancialControlService({
      aiV2BudgetReservation: { findUnique: vi.fn().mockResolvedValue(null) },
      $transaction: (callback: (transaction: typeof tx) => unknown) => callback(tx),
    } as never);

    await expect(service.reserve('test-run', 'test-owner')).rejects.toThrow('AI_BUDGET_LIMIT_REACHED');
    expect(tx.aiV2BudgetWindow.aggregate).toHaveBeenCalledWith({
      where: { scope: 'GLOBAL', period: 'MONTH' },
      _sum: { spentUsd: true, reservedUsd: true },
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('requires an explicit owner attestation before persisting a model and rates', async () => {
    const prisma = { aiV2ProviderModel: { upsert: vi.fn() } };
    const service = new AiFinancialControlService(prisma as never);

    await expect(service.upsertModel('owner-synthetic', {
      modelAlias: 'synthetic-model',
      inputCostPerMillionUsd: 1,
      outputCostPerMillionUsd: 1,
      enabled: true,
      pricingConfirmed: false,
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.aiV2ProviderModel.upsert).not.toHaveBeenCalled();
  });

  it('fails closed until an enabled policy has a priced owner-enabled model', async () => {
    const service = new AiFinancialControlService({
      aiV2BudgetPolicy: { findUnique: vi.fn().mockResolvedValue(null) },
    } as never);
    await expect(service.runtimePolicy()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
