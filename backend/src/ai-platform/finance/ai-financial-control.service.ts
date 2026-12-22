import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type AiFinancialControlMode, type AiV2BudgetReservation } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

import { ASTRA_STANDARD, priceProviderUsage, type MeteredTokenUsage } from './ai-provider-tariff.js';

const POLICY_ID = 'global';
const MAX_APPLICATION_BUDGET_USD = 5;
const MAX_SERIALIZABLE_RETRIES = 4;
const MICROS = new Prisma.Decimal(1_000_000);

export type DispatchModel = Pick<RuntimePolicy, 'selectedModel' | 'inputCostPerMillionUsd' | 'outputCostPerMillionUsd'>;

type RuntimePolicy = {
  selectedModel: string;
  inputCostPerMillionUsd: number;
  outputCostPerMillionUsd: number;
  perRunLimitUsd: number;
  globalDailyLimitUsd: number;
  globalMonthlyLimitUsd: number;
  perUserDailyLimitUsd: number | null;
  maxInputTokens: number;
  maxOutputTokens: number;
  maxToolCalls: number;
};

@Injectable()
export class AiFinancialControlService {
  constructor(private readonly prisma: PrismaService) {}

  async runtimePolicy(): Promise<RuntimePolicy> {
    const policy = await this.prisma.aiV2BudgetPolicy.findUnique({
      where: { id: POLICY_ID },
      include: { model: true },
    });
    if (
      !policy?.enabled ||
      !policy.selectedModel ||
      !policy.model?.enabled ||
      !policy.model.pricingVerifiedAt ||
      (policy.financialMode !== 'PROVIDER_ONLY' && (
        !policy.perRunLimitUsd || Number(policy.globalTotalLimitUsd) > MAX_APPLICATION_BUDGET_USD ||
        !policy.globalDailyLimitUsd || !policy.globalMonthlyLimitUsd
      ))
    ) {
      throw new ServiceUnavailableException('AI_BUDGET_POLICY_NOT_CONFIGURED');
    }
    const result: RuntimePolicy = {
      selectedModel: policy.selectedModel,
      inputCostPerMillionUsd: Number(policy.model.inputCostPerMillionUsd),
      outputCostPerMillionUsd: Number(policy.model.outputCostPerMillionUsd),
      perRunLimitUsd: Number(policy.perRunLimitUsd),
      globalDailyLimitUsd: Number(policy.globalDailyLimitUsd),
      globalMonthlyLimitUsd: Number(policy.globalMonthlyLimitUsd),
      perUserDailyLimitUsd: policy.perUserDailyLimitUsd
        ? Number(policy.perUserDailyLimitUsd)
        : null,
      maxInputTokens: policy.maxInputTokens,
      maxOutputTokens: policy.maxOutputTokens,
      maxToolCalls: policy.maxToolCalls,
    };
    if (
      Object.values(result).some((value) =>
        typeof value === 'number' && (!Number.isFinite(value) || value < 0),
      ) ||
      (policy.financialMode !== 'PROVIDER_ONLY' && (
        result.perRunLimitUsd <= 0 || result.globalDailyLimitUsd < result.perRunLimitUsd ||
        result.globalMonthlyLimitUsd < result.perRunLimitUsd
      )) ||
      result.maxInputTokens < 1 ||
      result.maxOutputTokens < 1 ||
      result.maxToolCalls < 0
    ) {
      throw new ServiceUnavailableException('AI_BUDGET_POLICY_INVALID');
    }
    return result;
  }

  async isEnabled() {
    const policy = await this.prisma.aiV2BudgetPolicy.findUnique({
      where: { id: POLICY_ID },
      select: { enabled: true },
    });
    return policy?.enabled === true;
  }

  async parallelReadLimit() {
    const policy = await this.prisma.aiV2BudgetPolicy.findUnique({
      where: { id: POLICY_ID },
      select: { parallelReads: true },
    });
    return policy?.parallelReads ?? 1;
  }

  async ownerOverview() {
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const month = now.toISOString().slice(0, 7);
    const [policy, models, daily, monthly, total, statuses, unknown] = await Promise.all([
      this.prisma.aiV2BudgetPolicy.findUnique({
        where: { id: POLICY_ID },
        select: {
          enabled: true,
          financialMode: true,
          selectedModel: true,
          globalDailyLimitUsd: true,
          globalTotalLimitUsd: true,
          priorSpentUsd: true,
          globalMonthlyLimitUsd: true,
          perRunLimitUsd: true,
          perUserDailyLimitUsd: true,
          maxInputTokens: true,
          maxOutputTokens: true,
          maxToolCalls: true,
          parallelReads: true,
          updatedAt: true,
        },
      }),
      this.listModels(),
      this.prisma.aiV2BudgetWindow.findUnique({
        where: { id: `GLOBAL:DAY:${date}` },
        select: { limitUsd: true, spentUsd: true, reservedUsd: true },
      }),
      this.prisma.aiV2BudgetWindow.findUnique({
        where: { id: `GLOBAL:MONTH:${month}` },
        select: { limitUsd: true, spentUsd: true, reservedUsd: true },
      }),
      this.totalBudgetUsage(this.prisma),
      this.prisma.aiV2BudgetReservation.groupBy({
        by: ['status'],
        _count: { _all: true },
      }),
      this.prisma.aiV2BudgetReservation.findMany({
        where: { status: { in: ['UNKNOWN', 'IN_FLIGHT'] } },
        orderBy: { updatedAt: 'asc' },
        take: 100,
        select: {
          id: true,
          modelAlias: true,
          status: true,
          limitUsd: true,
          reservedUsd: true,
          actualUsd: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
    ]);
    return {
      policy,
      models,
      usage: {
        daily: daily
          ? {
              limitUsd: Number(daily.limitUsd),
              spentUsd: Number(daily.spentUsd),
              reservedUsd: Number(daily.reservedUsd),
              remainingUsd: Math.max(0, Number(daily.limitUsd) - Number(daily.spentUsd) - Number(daily.reservedUsd)),
            }
          : null,
        monthly: monthly
          ? {
              limitUsd: Number(monthly.limitUsd),
              spentUsd: Number(monthly.spentUsd),
              reservedUsd: Number(monthly.reservedUsd),
              remainingUsd: Math.max(0, Number(monthly.limitUsd) - Number(monthly.spentUsd) - Number(monthly.reservedUsd)),
            }
          : null,
        total: {
          spentUsd: Number(total.spentUsd),
          reservedUsd: Number(total.reservedUsd),
          priorSpentUsd: policy?.priorSpentUsd == null ? null : Number(policy.priorSpentUsd),
          remainingUsd: policy?.priorSpentUsd == null
            ? null
            : Math.max(0, Number(policy.globalTotalLimitUsd.minus(policy.priorSpentUsd).minus(total.spentUsd).minus(total.reservedUsd))),
        },
        reservationStatuses: Object.fromEntries(statuses.map((item) => [item.status, item._count._all])),
        unknownReservations: unknown.map((item) => ({
          id: item.id,
          modelAlias: item.modelAlias,
          status: item.status,
          limitUsd: Number(item.limitUsd),
          reservedUsd: Number(item.reservedUsd),
          knownActualUsd: Number(item.actualUsd),
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
        })),
      },
      dataScope: 'company-aggregate-no-employee-usage',
    };
  }

  async executionMetrics() {
    return this.prisma.$queryRaw<Array<{
      period: string; model: string; runs: number; completed: number; calls: number;
      input: number; output: number; observedInput: number; cached: number; reasoning: number;
      cost: number; completedCost: number; failedCost: number; delegatedCost: number;
      outputRetryCost: number; durationMs: number | null; termination: Record<string, number>;
    }>>`
      WITH measured AS (
        SELECT "runId", SUM(("safePayload"->>'inputTokens')::float8)
                 FILTER (WHERE "safePayload" ? 'cachedInputTokens') AS observed_input,
               SUM(("safePayload"->>'cachedInputTokens')::float8) AS cached,
               SUM(("safePayload"->>'reasoningTokens')::float8) AS reasoning,
               SUM(("safePayload"->>'amountUsd')::float8)
                 FILTER (WHERE "safePayload"->>'delegated' = 'true') AS delegated_cost,
               SUM(("safePayload"->>'amountUsd')::float8)
                 FILTER (WHERE "safePayload"->>'outputLimitRetry' = 'true') AS retry_cost
        FROM "AiV2RunEvent" WHERE "eventType" = 'agent.model_usage'
          AND "createdAt" >= NOW() - INTERVAL '30 days'
        GROUP BY "runId"
      ), recent AS (
        SELECT TO_CHAR(r."createdAt", 'YYYY-MM-DD') AS period,
               COALESCE(b."modelAlias", r."modelAlias", 'unknown') AS model,
               r.status = 'COMPLETED' AND r."errorCode" IS NULL AS completed,
               COALESCE(r."errorCode", r.status) AS outcome,
               COALESCE((r.usage->>'modelCalls')::float8, 0) AS calls,
               b."inputTokens" AS input, b."outputTokens" AS output,
               b."actualUsd" AS cost, observed_input, cached, reasoning, delegated_cost, retry_cost,
               EXTRACT(EPOCH FROM (r."finishedAt" - r."startedAt")) * 1000 AS duration
        FROM "AiV2Run" r LEFT JOIN "AiV2BudgetReservation" b ON b."runId" = r.id
        LEFT JOIN measured m ON m."runId" = r.id
        WHERE r."createdAt" >= NOW() - INTERVAL '30 days' AND r."finishedAt" IS NOT NULL
      ), outcomes AS (
        SELECT period, model, outcome, COUNT(*) AS quantity FROM recent GROUP BY period, model, outcome
      )
      SELECT r.period, r.model, COUNT(*)::int AS runs,
             COUNT(*) FILTER (WHERE completed)::int AS completed,
             SUM(calls)::float8 AS calls, COALESCE(SUM(input), 0)::float8 AS input,
             COALESCE(SUM(output), 0)::float8 AS output,
             COALESCE(SUM(observed_input), 0)::float8 AS "observedInput",
             COALESCE(SUM(cached), 0)::float8 AS cached, SUM(reasoning)::float8 AS reasoning,
             COALESCE(SUM(cost), 0)::float8 AS cost,
             COALESCE(SUM(cost) FILTER (WHERE completed), 0)::float8 AS "completedCost",
             COALESCE(SUM(cost) FILTER (WHERE NOT completed), 0)::float8 AS "failedCost",
             SUM(delegated_cost)::float8 AS "delegatedCost", SUM(retry_cost)::float8 AS "outputRetryCost",
             AVG(duration)::float8 AS "durationMs",
             (SELECT JSONB_OBJECT_AGG(outcome, quantity) FROM outcomes o
               WHERE o.period = r.period AND o.model = r.model) AS termination
      FROM recent r GROUP BY r.period, r.model ORDER BY r.period DESC, r.model
    `;
  }

  async listModels() {
    return this.prisma.aiV2ProviderModel.findMany({
      orderBy: { modelAlias: 'asc' },
      select: {
        id: true,
        modelAlias: true,
        inputCostPerMillionUsd: true,
        outputCostPerMillionUsd: true,
        pricingVerifiedAt: true,
        enabled: true,
      },
    }).then((items) => items.map((item) => ({
      ...item,
      inputCostPerMillionUsd: Number(item.inputCostPerMillionUsd),
      outputCostPerMillionUsd: Number(item.outputCostPerMillionUsd),
    })));
  }

  async upsertModel(
    actorUserId: string,
    input: { modelAlias: string; inputCostPerMillionUsd: number; outputCostPerMillionUsd: number; enabled: boolean; pricingConfirmed: boolean },
  ) {
    if (input.pricingConfirmed !== true) throw new BadRequestException('Explicit owner confirmation of model and current provider pricing is required');
    const modelAlias = input.modelAlias.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(modelAlias)) {
      throw new BadRequestException('Invalid provider model alias');
    }
    for (const rate of [input.inputCostPerMillionUsd, input.outputCostPerMillionUsd]) {
      if (!Number.isFinite(rate) || rate <= 0 || rate > 100_000) {
        throw new BadRequestException('Model price must be a positive verified USD rate per million tokens');
      }
    }
    if (modelAlias === 'gpt-6.3-astra' && (input.inputCostPerMillionUsd < ASTRA_STANDARD.write || input.outputCostPerMillionUsd < ASTRA_STANDARD.output)) {
      throw new BadRequestException('Astra reservation rates must cover Standard cache writes and output');
    }
    if (modelAlias === 'gpt-6.2-sol' && (input.inputCostPerMillionUsd < 2.5 || input.outputCostPerMillionUsd < 10)) {
      throw new BadRequestException('Sol reservation rates must cover Standard cache writes and output');
    }
    if (modelAlias === 'gpt-6-luna' && (input.inputCostPerMillionUsd < 0.125 || input.outputCostPerMillionUsd < 0.5)) {
      throw new BadRequestException('Luna reservation rates must cover Standard cache writes and output');
    }
    const pricingVerifiedAt = new Date();
    return this.prisma.$transaction(async (tx) => {
      const record = await tx.aiV2ProviderModel.upsert({
        where: { modelAlias },
        create: {
          modelAlias,
          inputCostPerMillionUsd: input.inputCostPerMillionUsd,
          outputCostPerMillionUsd: input.outputCostPerMillionUsd,
          pricingVerifiedAt,
          pricingVerifiedById: actorUserId,
          enabled: input.enabled,
        },
        update: {
          inputCostPerMillionUsd: input.inputCostPerMillionUsd,
          outputCostPerMillionUsd: input.outputCostPerMillionUsd,
          pricingVerifiedAt,
          pricingVerifiedById: actorUserId,
          enabled: input.enabled,
        },
        select: { id: true, modelAlias: true, enabled: true, pricingVerifiedAt: true },
      });
      await tx.aiV2RetentionEvent.create({
        data: {
          action: 'AI_PROVIDER_MODEL_UPDATED',
          counts: { modelsUpdated: 1 },
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: 'ai.provider.model.verify',
          entityType: 'AiV2ProviderModel',
          entityId: record.id,
          metadata: { modelsUpdated: 1, pricingConfirmed: true, enabled: input.enabled },
        },
      });
      return record;
    });
  }

  async updateMode(actorUserId: string, financialMode: AiFinancialControlMode) {
    return this.prisma.$transaction(async tx => {
      const current = await tx.aiV2BudgetPolicy.findUnique({ where: { id: POLICY_ID }, select: { financialMode: true } });
      if (!current) throw new ConflictException('Configure the AI financial policy first');
      if (current.financialMode === financialMode) return current;
      const saved = await tx.aiV2BudgetPolicy.update({
        where: { id: POLICY_ID }, data: { financialMode, updatedById: actorUserId }, select: { financialMode: true },
      });
      await tx.auditLog.create({ data: {
        userId: actorUserId, action: 'ai.budget.mode.update', entityType: 'AiV2BudgetPolicy', entityId: POLICY_ID,
        metadata: { previousMode: current.financialMode, financialMode },
      } });
      return saved;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async updateDefaultModel(actorUserId: string, selectedModel: string | null) {
    return this.prisma.$transaction(async tx => {
      const current = await tx.aiV2BudgetPolicy.findUnique({
        where: { id: POLICY_ID }, select: { selectedModel: true, enabled: true },
      });
      if (!current) throw new ConflictException('Configure the AI financial policy first');
      await this.assertSelectableModel(tx, selectedModel, current.enabled);
      if (current.selectedModel === selectedModel) return { selectedModel };
      const saved = await tx.aiV2BudgetPolicy.update({
        where: { id: POLICY_ID }, data: { selectedModel, updatedById: actorUserId }, select: { selectedModel: true },
      });
      await tx.auditLog.create({ data: {
        userId: actorUserId, action: 'ai.budget.model.update', entityType: 'AiV2BudgetPolicy', entityId: POLICY_ID,
        metadata: { previousModel: current.selectedModel, selectedModel },
      } });
      return saved;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private async assertSelectableModel(tx: Prisma.TransactionClient, selectedModel: string | null, enabled: boolean) {
    if (!selectedModel) {
      if (enabled) throw new BadRequestException('An enabled AI budget policy requires a verified model');
      return;
    }
    const model = await tx.aiV2ProviderModel.findUnique({
      where: { modelAlias: selectedModel }, select: { enabled: true, pricingVerifiedAt: true },
    });
    if (!model?.enabled || !model.pricingVerifiedAt) throw new BadRequestException('Select a model with verified pricing');
  }

  async updatePolicy(
    actorUserId: string,
    input: {
      enabled: boolean;
      selectedModel?: string | null;
      globalDailyLimitUsd: number;
      globalTotalLimitUsd: number;
      priorSpentUsd?: number | null;
      globalMonthlyLimitUsd: number;
      perRunLimitUsd: number;
      perUserDailyLimitUsd: number | null;
      maxInputTokens: number;
      maxOutputTokens: number;
      maxToolCalls: number;
      parallelReads?: number;
    },
  ) {
    if (input.parallelReads !== undefined &&
        (!Number.isInteger(input.parallelReads) || input.parallelReads < 1 || input.parallelReads > 4)) {
      throw new BadRequestException('Parallel reads must be between 1 and 4');
    }
    const requestedPriorSpentUsd = input.priorSpentUsd;
    const finitePositive = [input.globalTotalLimitUsd, input.globalDailyLimitUsd, input.globalMonthlyLimitUsd, input.perRunLimitUsd];
    if (finitePositive.some((value) => !Number.isFinite(value) || value <= 0 || value > 1_000_000)) {
      throw new BadRequestException('Global and per-run budget limits must be positive finite USD amounts');
    }
    if (
      input.globalTotalLimitUsd > MAX_APPLICATION_BUDGET_USD ||
      input.perRunLimitUsd > input.globalTotalLimitUsd ||
      (requestedPriorSpentUsd != null && (!Number.isFinite(requestedPriorSpentUsd) || requestedPriorSpentUsd < 0)) ||
      input.perRunLimitUsd > input.globalDailyLimitUsd ||
      input.perRunLimitUsd > input.globalMonthlyLimitUsd ||
      (input.perUserDailyLimitUsd !== null &&
        (!Number.isFinite(input.perUserDailyLimitUsd) || input.perUserDailyLimitUsd <= 0 || input.perUserDailyLimitUsd > input.globalDailyLimitUsd))
    ) {
      throw new BadRequestException('Budget limits are inconsistent');
    }
    if (
      !Number.isInteger(input.maxInputTokens) || input.maxInputTokens < 1024 || input.maxInputTokens > 64000 ||
      !Number.isInteger(input.maxOutputTokens) || input.maxOutputTokens < 1 || input.maxOutputTokens > 8192 ||
      !Number.isInteger(input.maxToolCalls) || input.maxToolCalls < 0 || input.maxToolCalls > 40
    ) {
      throw new BadRequestException('Token and tool limits are outside supported bounds');
    }
    return this.prisma.$transaction(async (tx) => {
      const previous = await tx.aiV2BudgetPolicy.findUnique({ where: { id: POLICY_ID }, select: { priorSpentUsd: true, financialMode: true, selectedModel: true } });
      const selectedModel = input.selectedModel === undefined ? previous?.selectedModel ?? null : input.selectedModel;
      await this.assertSelectableModel(tx, selectedModel, input.enabled);
      const managed = previous?.financialMode !== 'PROVIDER_ONLY';
      const priorSpentUsd = requestedPriorSpentUsd === undefined ? previous?.priorSpentUsd ?? null : requestedPriorSpentUsd;
      if (managed && input.enabled && priorSpentUsd === null) {
        throw new BadRequestException('Enter the verified provider spend before enabling AI');
      }
      const now = new Date();
      const total = await this.totalBudgetUsage(tx);
      if (managed && input.enabled && total.spentUsd.plus(total.reservedUsd).plus(priorSpentUsd ?? 0).gt(input.globalTotalLimitUsd)) {
        throw new ConflictException('Total budget cannot be lower than already spent plus reserved funds');
      }
      const today = now.toISOString().slice(0, 10);
      const month = now.toISOString().slice(0, 7);
      const windows = await tx.aiV2BudgetWindow.findMany({
        where: {
          OR: [
            { id: `GLOBAL:DAY:${today}` },
            { id: `GLOBAL:MONTH:${month}` },
            ...(input.perUserDailyLimitUsd === null ? [] : [{ scope: 'USER', period: 'DAY', startsAt: { gte: new Date(`${today}T00:00:00.000Z`) } }]),
          ],
        },
      });
      for (const window of windows) {
        const nextLimit = window.scope === 'GLOBAL' && window.period === 'DAY'
          ? input.globalDailyLimitUsd
          : window.scope === 'GLOBAL' && window.period === 'MONTH'
            ? input.globalMonthlyLimitUsd
            : input.perUserDailyLimitUsd;
        if (nextLimit === null) continue;
        if (managed && new Prisma.Decimal(window.spentUsd).plus(window.reservedUsd).gt(nextLimit)) {
          throw new ConflictException('New policy cannot be lower than already spent plus reserved funds');
        }
        await tx.aiV2BudgetWindow.update({ where: { id: window.id }, data: { limitUsd: nextLimit } });
      }
      const saved = await tx.aiV2BudgetPolicy.upsert({
        where: { id: POLICY_ID },
        create: { id: POLICY_ID, ...input, priorSpentUsd, updatedById: actorUserId },
        update: { ...input, priorSpentUsd, updatedById: actorUserId },
        select: {
          enabled: true, financialMode: true, selectedModel: true, globalDailyLimitUsd: true,
          globalMonthlyLimitUsd: true, perRunLimitUsd: true,
          globalTotalLimitUsd: true, priorSpentUsd: true,
          perUserDailyLimitUsd: true, maxInputTokens: true,
          maxOutputTokens: true, maxToolCalls: true, parallelReads: true, updatedAt: true,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: input.enabled ? 'ai.budget.policy.enable' : 'ai.budget.policy.update',
          entityType: 'AiV2BudgetPolicy',
          entityId: POLICY_ID,
          metadata: { policyUpdated: 1, enabled: input.enabled,
            previousBaselineUsd: previous?.priorSpentUsd?.toString() ?? null,
            baselineUsd: saved.priorSpentUsd?.toString() ?? null,
          },
        },
      });
      return saved;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async dispatchModel(modelAlias: string): Promise<DispatchModel> {
    const model = await this.prisma.aiV2ProviderModel.findUnique({ where: { modelAlias } });
    if (!model?.enabled || !model.pricingVerifiedAt) throw new ServiceUnavailableException('AI_PROVIDER_PROFILE_MODEL_UNAVAILABLE');
    return { selectedModel: modelAlias, inputCostPerMillionUsd: Number(model.inputCostPerMillionUsd), outputCostPerMillionUsd: Number(model.outputCostPerMillionUsd) };
  }

  async reserve(runId: string, actorUserId: string, adaptive = false, profileModel?: string) {
    const existing = await this.prisma.aiV2BudgetReservation.findUnique({ where: { runId } });
    if (existing) {
      if (existing.status === 'RESERVED') return this.policyFromReservation(existing);
      if (existing.status === 'UNKNOWN' || existing.status === 'IN_FLIGHT') {
        throw new ServiceUnavailableException('AI_PROVIDER_OUTCOME_UNKNOWN');
      }
      throw new ServiceUnavailableException('AI_BUDGET_RESERVATION_CLOSED');
    }
    for (let attempt = 0; attempt < MAX_SERIALIZABLE_RETRIES; attempt += 1) {
      try {
        const reservation = await this.prisma.$transaction(async (tx) => {
          const policy = await tx.aiV2BudgetPolicy.findUnique({ where: { id: POLICY_ID }, include: { model: true } });
          if (!policy?.enabled || !policy.model?.enabled || !policy.model.pricingVerifiedAt || !policy.selectedModel) {
            throw new ServiceUnavailableException('AI_BUDGET_POLICY_NOT_CONFIGURED');
          }
          const model = profileModel && profileModel !== policy.selectedModel
            ? await tx.aiV2ProviderModel.findUnique({ where: { modelAlias: profileModel } })
            : policy.model;
          if (!model?.enabled || !model.pricingVerifiedAt) throw new ServiceUnavailableException('AI_PROVIDER_PROFILE_MODEL_UNAVAILABLE');
          const managed = policy.financialMode !== 'PROVIDER_ONLY';
          const limit = new Prisma.Decimal(policy.perRunLimitUsd ?? 0);
          const daily = new Prisma.Decimal(policy.globalDailyLimitUsd ?? 0);
          const monthly = new Prisma.Decimal(policy.globalMonthlyLimitUsd ?? 0);
          const amount = adaptive || !managed ? new Prisma.Decimal(0) : limit;
          if (managed) {
            if (!policy.perRunLimitUsd || !policy.globalDailyLimitUsd || !policy.globalMonthlyLimitUsd ||
                new Prisma.Decimal(policy.globalTotalLimitUsd).gt(MAX_APPLICATION_BUDGET_USD)) {
              throw new ServiceUnavailableException('AI_BUDGET_POLICY_INVALID');
            }
            if (policy.priorSpentUsd === null) {
              throw new ServiceUnavailableException('AI_PRIOR_PROVIDER_SPEND_NOT_VERIFIED');
            }
            const total = await this.totalBudgetUsage(tx);
            if (total.spentUsd.plus(total.reservedUsd).plus(policy.priorSpentUsd).plus(amount).gt(policy.globalTotalLimitUsd)) {
              throw new ServiceUnavailableException('AI_BUDGET_LIMIT_REACHED');
            }
            if (amount.gt(daily) || amount.gt(monthly)) {
              throw new ServiceUnavailableException('AI_BUDGET_POLICY_INVALID');
            }
          }
          const now = new Date();
          const day = now.toISOString().slice(0, 10);
          const month = now.toISOString().slice(0, 7);
          const startsAtDay = new Date(`${day}T00:00:00.000Z`);
          const startsAtMonth = new Date(`${month}-01T00:00:00.000Z`);
          const dailyWindowId = `GLOBAL:DAY:${day}`;
          const monthlyWindowId = `GLOBAL:MONTH:${month}`;
          const userWindowId = policy.perUserDailyLimitUsd ? `USER:${actorUserId}:DAY:${day}` : null;
          await this.upsertWindow(tx, dailyWindowId, 'GLOBAL', 'DAY', startsAtDay, daily);
          await this.upsertWindow(tx, monthlyWindowId, 'GLOBAL', 'MONTH', startsAtMonth, monthly);
          if (userWindowId && policy.perUserDailyLimitUsd) {
            await this.upsertWindow(tx, userWindowId, 'USER', 'DAY', startsAtDay, policy.perUserDailyLimitUsd);
          }
          const windows = await tx.aiV2BudgetWindow.findMany({
            where: { id: { in: [dailyWindowId, monthlyWindowId, ...(userWindowId ? [userWindowId] : [])] } },
            orderBy: { id: 'asc' },
          });
          const overBudget = windows.some((window) =>
            new Prisma.Decimal(window.spentUsd).plus(window.reservedUsd).plus(amount).gt(window.limitUsd),
          );
          if (managed && overBudget) throw new ServiceUnavailableException('AI_BUDGET_LIMIT_REACHED');
          for (const window of windows) {
            await tx.aiV2BudgetWindow.update({ where: { id: window.id }, data: { reservedUsd: { increment: amount } } });
          }
          return tx.aiV2BudgetReservation.create({
            data: {
              runId,
              actorUserId,
              modelAlias: model.modelAlias,
              financialMode: managed ? 'MANAGED' : 'PROVIDER_ONLY',
              dailyWindowId,
              monthlyWindowId,
              userWindowId,
              limitUsd: limit,
              reservedUsd: amount,
              inputCostPerMillionUsd: model.inputCostPerMillionUsd,
              outputCostPerMillionUsd: model.outputCostPerMillionUsd,
              maxInputTokens: policy.maxInputTokens,
              maxOutputTokens: policy.maxOutputTokens,
              maxToolCalls: policy.maxToolCalls,
            },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        return this.policyFromReservation(reservation);
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt + 1 < MAX_SERIALIZABLE_RETRIES) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          const duplicate = await this.prisma.aiV2BudgetReservation.findUnique({ where: { runId } });
          if (duplicate?.status === 'RESERVED') return this.policyFromReservation(duplicate);
        }
        throw error;
      }
    }
    throw new ServiceUnavailableException('AI_BUDGET_RESERVATION_CONFLICT');
  }

  private async totalBudgetUsage(db: Prisma.TransactionClient) {
    // Each run contributes to exactly one global monthly window, which survives retention.
    const { _sum } = await db.aiV2BudgetWindow.aggregate({
      where: { scope: 'GLOBAL', period: 'MONTH' },
      _sum: { spentUsd: true, reservedUsd: true },
    });
    return {
      spentUsd: _sum.spentUsd ?? new Prisma.Decimal(0),
      reservedUsd: _sum.reservedUsd ?? new Prisma.Decimal(0),
    };
  }

  private policyFromReservation(reservation: AiV2BudgetReservation) {
    return {
      selectedModel: reservation.modelAlias,
      financialMode: reservation.financialMode,
      inputCostPerMillionUsd: Number(reservation.inputCostPerMillionUsd),
      outputCostPerMillionUsd: Number(reservation.outputCostPerMillionUsd),
      perRunLimitUsd: Number(reservation.limitUsd),
      maxInputTokens: reservation.maxInputTokens,
      maxOutputTokens: reservation.maxOutputTokens,
      maxToolCalls: reservation.maxToolCalls,
    };
  }

  async reserveDispatch(runId: string, calls: number, ceilingUsd: number, maxModelCalls: number) {
    if (!Number.isSafeInteger(calls) || calls < 1 || !Number.isFinite(ceilingUsd) || ceilingUsd <= 0) {
      throw new ServiceUnavailableException('AI_BUDGET_POLICY_INVALID');
    }
    const ceiling = new Prisma.Decimal(ceilingUsd).toDecimalPlaces(6, Prisma.Decimal.ROUND_UP);
    for (let attempt = 0; attempt < MAX_SERIALIZABLE_RETRIES; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const reservation = await tx.aiV2BudgetReservation.findUnique({ where: { runId } });
          const policy = await tx.aiV2BudgetPolicy.findUnique({ where: { id: POLICY_ID } });
          if (!reservation || reservation.status !== 'RESERVED' || !policy?.enabled) {
            throw new ServiceUnavailableException('AI_BUDGET_RESERVATION_REQUIRES_RECONCILIATION');
          }
          if (reservation.modelCalls + calls > maxModelCalls) {
            throw new ServiceUnavailableException('AI_MODEL_CALL_LIMIT');
          }
          if (reservation.financialMode === 'PROVIDER_ONLY') {
            await tx.aiV2BudgetReservation.update({ where: { id: reservation.id }, data: { status: 'IN_FLIGHT' } });
            return;
          }
          if (policy.priorSpentUsd === null) throw new ServiceUnavailableException('AI_PRIOR_PROVIDER_SPEND_NOT_VERIFIED');
          if (reservation.actualUsd.plus(ceiling).gt(Prisma.Decimal.min(reservation.limitUsd, policy.perRunLimitUsd ?? 0))) {
            throw new ServiceUnavailableException('AI_BUDGET_LIMIT_REACHED');
          }
          const delta = ceiling.minus(reservation.reservedUsd);
          const total = await this.totalBudgetUsage(tx);
          if (total.spentUsd.plus(total.reservedUsd).plus(policy.priorSpentUsd).plus(delta)
              .gt(Prisma.Decimal.min(policy.globalTotalLimitUsd, MAX_APPLICATION_BUDGET_USD))) {
            throw new ServiceUnavailableException('AI_BUDGET_LIMIT_REACHED');
          }
          const ids = [reservation.dailyWindowId, reservation.monthlyWindowId, reservation.userWindowId]
            .filter((id): id is string => Boolean(id));
          const windows = await tx.aiV2BudgetWindow.findMany({ where: { id: { in: ids } }, orderBy: { id: 'asc' } });
          if (windows.length !== ids.length || windows.some((window) =>
            window.spentUsd.plus(window.reservedUsd).plus(delta).gt(window.limitUsd))) {
            throw new ServiceUnavailableException('AI_BUDGET_LIMIT_REACHED');
          }
          for (const window of windows) {
            await tx.aiV2BudgetWindow.update({ where: { id: window.id }, data: { reservedUsd: { increment: delta } } });
          }
          await tx.aiV2BudgetReservation.update({
            where: { id: reservation.id }, data: { reservedUsd: ceiling, status: 'IN_FLIGHT' },
          });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt + 1 < MAX_SERIALIZABLE_RETRIES) continue;
        throw error;
      }
    }
  }

  async markInFlight(runId: string, calls = 1, ceilingUsd?: number) {
    const reservation = await this.prisma.aiV2BudgetReservation.findUnique({
      where: { runId },
      select: { maxToolCalls: true, modelCalls: true },
    });
    if (!reservation || !Number.isSafeInteger(calls) || calls < 1 || reservation.modelCalls + calls > reservation.maxToolCalls + 1) {
      throw new ServiceUnavailableException('AI_BUDGET_PROVIDER_CALL_LIMIT_REACHED');
    }
    const minimum = ceilingUsd === undefined ? undefined : new Prisma.Decimal(ceilingUsd).toDecimalPlaces(6, Prisma.Decimal.ROUND_UP);
    const changed = await this.prisma.aiV2BudgetReservation.updateMany({
      where: {
        runId, status: 'RESERVED',
        modelCalls: { lte: reservation.maxToolCalls + 1 - calls },
        ...(minimum === undefined ? {} : { reservedUsd: { gte: minimum } }),
      },
      data: { status: 'IN_FLIGHT' },
    });
    if (!changed.count) throw new ServiceUnavailableException('AI_BUDGET_RESERVATION_REQUIRES_RECONCILIATION');
  }

  async completeGroup(runId: string) {
    const changed = await this.prisma.aiV2BudgetReservation.updateMany({
      where: { runId, status: 'IN_FLIGHT' }, data: { status: 'RESERVED' },
    });
    if (!changed.count) throw new ServiceUnavailableException('AI_BUDGET_RESERVATION_REQUIRES_RECONCILIATION');
  }

  async recordUsage(runId: string, responseId: string, usage: MeteredTokenUsage, keepInFlight = false, dispatchModel?: DispatchModel) {
    const validTokens = [usage.inputTokens, usage.outputTokens].every((value) => Number.isSafeInteger(value) && value >= 0);
    if (!validTokens) throw new ServiceUnavailableException('AI_PROVIDER_INVALID_USAGE');
    for (let attempt = 0; attempt < MAX_SERIALIZABLE_RETRIES; attempt++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const reservation = await tx.aiV2BudgetReservation.findUnique({ where: { runId } });
          if (!reservation || !['RESERVED', 'IN_FLIGHT'].includes(reservation.status) || (keepInFlight && reservation.status !== 'IN_FLIGHT')) {
            throw new ServiceUnavailableException('AI_BUDGET_RESERVATION_UNAVAILABLE');
          }
          const previous = await tx.aiV2BudgetCharge.findUnique({ where: { responseId } });
          if (previous) {
            if (previous.reservationId !== reservation.id) throw new ConflictException('Provider response usage belongs to another run');
            return { duplicate: true, amountUsd: Number(previous.amountUsd) };
          }
          const { amountUsd, receipt } = priceProviderUsage(usage, dispatchModel?.selectedModel ?? reservation.modelAlias,
            new Prisma.Decimal(dispatchModel?.inputCostPerMillionUsd ?? reservation.inputCostPerMillionUsd),
            new Prisma.Decimal(dispatchModel?.outputCostPerMillionUsd ?? reservation.outputCostPerMillionUsd));
          const nextActual = new Prisma.Decimal(reservation.actualUsd).plus(amountUsd);
          await tx.aiV2BudgetCharge.create({
            data: {
              reservationId: reservation.id,
              responseId,
              providerUsage: { ...receipt, model: dispatchModel?.selectedModel ?? reservation.modelAlias },
              amountUsd,
              inputTokens: BigInt(usage.inputTokens),
              outputTokens: BigInt(usage.outputTokens),
            },
          });
          const released = Prisma.Decimal.min(new Prisma.Decimal(reservation.reservedUsd), amountUsd);
          for (const windowId of [reservation.dailyWindowId, reservation.monthlyWindowId, reservation.userWindowId].filter((id): id is string => Boolean(id))) {
            await tx.aiV2BudgetWindow.update({
              where: { id: windowId },
              data: {
                reservedUsd: { decrement: released },
                spentUsd: { increment: amountUsd },
              },
            });
          }
          const overRunLimit = reservation.financialMode !== 'PROVIDER_ONLY' && nextActual.gt(reservation.limitUsd);
          await tx.aiV2BudgetReservation.update({
            where: { id: reservation.id },
            data: {
              actualUsd: nextActual,
              reservedUsd: new Prisma.Decimal(reservation.reservedUsd).minus(released),
              inputTokens: { increment: BigInt(usage.inputTokens) },
              outputTokens: { increment: BigInt(usage.outputTokens) },
              modelCalls: { increment: 1 },
              status: overRunLimit ? 'UNKNOWN' : keepInFlight ? 'IN_FLIGHT' : 'RESERVED',
            },
          });
          return { duplicate: false, amountUsd: Number(amountUsd), overRunLimit };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034' && attempt + 1 < MAX_SERIALIZABLE_RETRIES) continue;
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          const previous = await this.prisma.aiV2BudgetCharge.findUnique({ where: { responseId }, select: { amountUsd: true, reservation: { select: { runId: true } } } });
          if (previous?.reservation.runId === runId) return { duplicate: true, amountUsd: Number(previous.amountUsd) };
          if (previous) throw new ConflictException('Provider response usage belongs to another run');
        }
        throw error;
      }
    }
    throw new ServiceUnavailableException('AI_BUDGET_RESERVATION_CONFLICT');
  }

  async settle(runId: string, tx?: Prisma.TransactionClient) {
    if (tx) return this.finishReservation(tx, runId);
    return this.prisma.$transaction(
      (client) => this.finishReservation(client, runId),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
  }

  async markUnknown(runId: string) {
    await this.prisma.aiV2BudgetReservation.updateMany({
      where: { runId, status: { in: ['RESERVED', 'IN_FLIGHT'] } },
      data: { status: 'UNKNOWN' },
    });
  }

  async reconcileUnknown(reservationId: string, ownerUserId: string, additionalAmountUsd: number, evidenceReference: string) {
    if (!Number.isFinite(additionalAmountUsd) || additionalAmountUsd < 0 || additionalAmountUsd > 1_000_000) {
      throw new BadRequestException('Reconciled amount must be a non-negative USD value');
    }
    const evidence = this.billingEvidence(evidenceReference);
    const amount = new Prisma.Decimal(additionalAmountUsd).toDecimalPlaces(6, Prisma.Decimal.ROUND_UP);
    const result = await this.prisma.$transaction(async (tx) => {
      const reservation = await tx.aiV2BudgetReservation.findUnique({
        where: { id: reservationId },
        include: { run: { select: { finishedAt: true } } },
      });
      if (!reservation || !['UNKNOWN', 'IN_FLIGHT'].includes(reservation.status)) {
        throw new ConflictException('Unknown reservation is unavailable for reconciliation');
      }
      if (reservation.runId && !reservation.run?.finishedAt) {
        throw new ConflictException('Wait for the active run to finish before reconciling its reservation');
      }
      const manualResponseId = `manual-reconcile:${reservation.id}`;
      const prior = await tx.aiV2BudgetCharge.findUnique({ where: { responseId: manualResponseId } });
      if (prior) return { reconciled: true, duplicate: true };
      const release = new Prisma.Decimal(reservation.reservedUsd);
      const updatedActual = new Prisma.Decimal(reservation.actualUsd).plus(amount);
      const windows = [reservation.dailyWindowId, reservation.monthlyWindowId, reservation.userWindowId].filter((id): id is string => Boolean(id));
      for (const id of windows) {
        await tx.aiV2BudgetWindow.update({
          where: { id },
          data: { reservedUsd: { decrement: release }, spentUsd: { increment: amount } },
        });
      }
      await tx.aiV2BudgetCharge.create({
        data: {
          reservationId: reservation.id,
          responseId: manualResponseId,
          amountUsd: amount,
          inputTokens: 0n,
          outputTokens: 0n,
        },
      });
      await tx.aiV2BudgetReservation.update({
        where: { id: reservation.id },
        data: { actualUsd: updatedActual, reservedUsd: 0, status: 'SETTLED', settledAt: new Date() },
      });
      await tx.aiV2RetentionEvent.create({
        data: {
          action: 'AI_BUDGET_RECONCILED',
          counts: { reservationsReconciled: 1 },
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });
      await tx.auditLog.create({
        data: {
          userId: ownerUserId,
          action: 'ai.budget.unknown.reconcile',
          entityType: 'AiV2BudgetReservation',
          entityId: reservation.id,
          metadata: { evidence, additionalUsd: amount.toString(), releasedUsd: release.toString(), previousUsd: reservation.actualUsd.toString() },
        },
      });
      return { reconciled: true, duplicate: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return result;
  }

  async adjustSettled(id: string, ownerUserId: string, verifiedTotalUsd: number, reference: string) {
    const evidence = this.billingEvidence(reference);
    if (!Number.isFinite(verifiedTotalUsd) || verifiedTotalUsd < 0 || verifiedTotalUsd > 1_000_000) {
      throw new BadRequestException('Verified billing total must be a non-negative USD value');
    }
    const total = new Prisma.Decimal(verifiedTotalUsd).toDecimalPlaces(6, Prisma.Decimal.ROUND_UP);
    return this.prisma.$transaction(async tx => {
      const row = await tx.aiV2BudgetReservation.findUnique({ where: { id } });
      if (row?.status !== 'SETTLED') throw new ConflictException('Only settled reservations can be adjusted');
      const responseId = `billing-adjustment:${id}`;
      const previous = await tx.aiV2BudgetCharge.findUnique({ where: { responseId } });
      if (previous) {
        if (row.actualUsd.eq(total)) return { adjusted: false, duplicate: true };
        throw new ConflictException('This settled reservation already has a billing adjustment');
      }
      const delta = total.minus(row.actualUsd);
      await tx.aiV2BudgetCharge.create({ data: {
        reservationId: id, responseId, amountUsd: delta, inputTokens: 0n, outputTokens: 0n,
        providerUsage: { basis: 'provider-billing-adjustment', evidence, originalTotalUsd: row.actualUsd.toString(), verifiedTotalUsd: total.toString() },
      } });
      for (const windowId of [row.dailyWindowId, row.monthlyWindowId, row.userWindowId]) {
        if (windowId) await tx.aiV2BudgetWindow.update({ where: { id: windowId }, data: { spentUsd: { increment: delta } } });
      }
      await tx.aiV2BudgetReservation.update({ where: { id }, data: { actualUsd: total } });
      await tx.auditLog.create({ data: {
        userId: ownerUserId, action: 'ai.budget.settled.adjust', entityType: 'AiV2BudgetReservation', entityId: id,
        metadata: { evidence, originalTotalUsd: row.actualUsd.toString(), verifiedTotalUsd: total.toString(), deltaUsd: delta.toString() },
      } });
      return { adjusted: true, duplicate: false };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  private billingEvidence(reference: string) {
    const evidence = reference?.trim();
    if (!evidence || evidence.length < 8 || evidence.length > 240) throw new BadRequestException('Provide a provider billing evidence reference');
    return evidence;
  }

  async reservations(settled = false) {
    return this.prisma.aiV2BudgetReservation.findMany({
      where: { status: { in: settled ? ['SETTLED'] : ['RESERVED', 'IN_FLIGHT', 'UNKNOWN'] } },
      orderBy: { updatedAt: settled ? 'desc' : 'asc' },
      take: 100,
      select: { id: true, modelAlias: true, limitUsd: true, reservedUsd: true, actualUsd: true, status: true, createdAt: true, updatedAt: true },
    }).then((items) => items.map((item) => ({
      ...item,
      limitUsd: Number(item.limitUsd),
      reservedUsd: Number(item.reservedUsd),
      actualUsd: Number(item.actualUsd),
    })));
  }

  private async upsertWindow(
    tx: Prisma.TransactionClient,
    id: string,
    scope: string,
    period: string,
    startsAt: Date,
    limitUsd: Prisma.Decimal,
  ) {
    return tx.aiV2BudgetWindow.upsert({
      where: { id },
      create: { id, scope, period, startsAt, limitUsd, reservedUsd: 0, spentUsd: 0 },
      update: { limitUsd },
    });
  }

  private async finishReservation(tx: Prisma.TransactionClient, runId: string) {
    const reservation = await tx.aiV2BudgetReservation.findUnique({ where: { runId } });
    if (!reservation || reservation.status === 'SETTLED') return { settled: false };
    if (reservation.status === 'UNKNOWN' || reservation.status === 'IN_FLIGHT') return { settled: false, unknown: true };
    const release = new Prisma.Decimal(reservation.reservedUsd);
    const settled = await tx.aiV2BudgetReservation.updateMany({
      where: { id: reservation.id, status: 'RESERVED', reservedUsd: release },
      data: { reservedUsd: 0, status: 'SETTLED', settledAt: new Date() },
    });
    if (!settled.count) return { settled: false };
    for (const windowId of [reservation.dailyWindowId, reservation.monthlyWindowId, reservation.userWindowId].filter((id): id is string => Boolean(id))) {
      await tx.aiV2BudgetWindow.update({ where: { id: windowId }, data: { reservedUsd: { decrement: release } } });
    }
    return { settled: true };
  }
}
