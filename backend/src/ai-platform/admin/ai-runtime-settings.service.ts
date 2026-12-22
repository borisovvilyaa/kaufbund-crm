import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

export const REASONING_EFFORTS = ['default', 'minimal', 'low', 'medium', 'high'] as const;
export type AiReasoningEffort = typeof REASONING_EFFORTS[number];
export const RUNTIME_LIMITS = {
  maxSdkTurns: [1, 25],
  maxModelCalls: [1, 25],
  providerTimeoutMs: [1000, 180000],
  delegationDepth: [1, 2],
  maxSubagents: [1, 8],
  subagentParallelism: [1, 4],
  runTimeoutMs: [1000, 600000],
  subagentTimeoutMs: [1000, 180000],
  historyMessages: [0, 20],
  memoryResultSets: [0, 12],
  memoryItems: [1, 20],
  maxDataPageSize: [1, 100],
} as const;

const DEFAULTS = {
  emergencyShutdown: false,
  delegationEnabled: false,
  maxSdkTurns: 6,
  maxModelCalls: 6,
  providerTimeoutMs: 45000,
  delegationDepth: 1,
  maxSubagents: 2,
  subagentParallelism: 2,
  subagentToolAllowlist: [] as string[],
  executionProfile: 'Standard' as 'Fast' | 'Standard' | 'Advanced' | 'Auto',
  fastModel: '' as string,
  standardModel: '' as string,
  advancedModel: '' as string,
  delegatedModel: '' as string,
  fastReasoningEffort: 'low' as AiReasoningEffort,
  advancedReasoningEffort: 'high' as AiReasoningEffort,
  reasoningEffort: 'default' as AiReasoningEffort,
  subagentReasoningEffort: 'default' as AiReasoningEffort,
  runTimeoutMs: 120000,
  subagentTimeoutMs: 30000,
  historyMessages: 6,
  memoryResultSets: 6,
  memoryItems: 8,
  maxDataPageSize: 20,
  confirmationPolicy: 'required' as 'required' | 'writes_disabled',
};
export type AiRuntimeSettings = typeof DEFAULTS;

@Injectable()
export class AiRuntimeSettingsService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async get(): Promise<AiRuntimeSettings> {
    return (await this.view()).settings;
  }

  async assertActive() {
    if ((await this.get()).emergencyShutdown) {
      throw new ServiceUnavailableException('AI_GLOBAL_EMERGENCY_SHUTDOWN');
    }
  }

  async view() {
    return this.read(this.prisma);
  }

  async update(actorUserId: string, input: unknown) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Expected runtime settings and a version');
    }
    const { version, settings } = input as Record<string, unknown>;
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
      throw new BadRequestException('Runtime settings version is invalid');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const previous = await this.read(tx);
        if (previous.version !== version) throw new ConflictException('Runtime settings changed. Refresh and retry.');
        const updated = this.validate(settings, previous.settings);
        const models = [...new Set([updated.fastModel, updated.standardModel, updated.advancedModel, updated.delegatedModel].filter(Boolean))];
        if (models.length && await tx.aiV2ProviderModel.count({ where: {
          modelAlias: { in: models }, enabled: true,
        } }) !== models.length) throw new BadRequestException('Select enabled models with verified pricing');
        if (updated.subagentToolAllowlist.length) {
          const tools = await tx.aiV2ToolDefinition.findMany({
            where: { name: { in: updated.subagentToolAllowlist } },
            orderBy: [{ name: 'asc' }, { version: 'desc' }],
            distinct: ['name'],
            select: { name: true, risk: true },
          });
          if (tools.length !== updated.subagentToolAllowlist.length || tools.some((tool) => tool.risk !== 'READ' && !(tool.risk === 'STATE' && tool.name === 'working_objects'))) {
            throw new BadRequestException('Delegation tools must be registered read-only tools or shared working objects');
          }
        }
        const now = new Date();
        const latest = await tx.aiV2PolicyVersion.findFirst({ orderBy: { version: 'desc' }, select: { version: true } });
        const record = await tx.aiV2PolicyVersion.create({
          data: { config: updated, version: (latest?.version ?? 0) + 1, status: 'ACTIVE', activeAt: now, createdById: actorUserId },
          select: { id: true, version: true },
        });
        await tx.aiV2PolicyVersion.updateMany({
          where: { status: 'ACTIVE', id: { not: record.id } },
          data: { status: 'RETIRED', retiredAt: now },
        });
        await tx.auditLog.create({
          data: {
            userId: actorUserId, action: 'ai.runtime.settings.update',
            entityType: 'AiV2PolicyVersion', entityId: record.id,
            metadata: { version: record.version, emergencyShutdown: updated.emergencyShutdown },
          },
        });
        return { version: record.version, settings: updated, limits: RUNTIME_LIMITS };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        throw new ConflictException('Runtime settings changed. Refresh and retry.');
      }
      throw error;
    }
  }

  private async read(db: Pick<Prisma.TransactionClient, 'aiV2PolicyVersion'>) {
    const active = await db.aiV2PolicyVersion.findFirst({
      where: { status: 'ACTIVE' },
      orderBy: { version: 'desc' },
      select: { version: true, config: true },
    });
    const defaults = {
      ...DEFAULTS,
      runTimeoutMs: Math.max(1000, Math.min(600000, this.config.get<number>('aiPlatformV2.agentTimeoutMs', 120000))),
    };
    return {
      version: active?.version ?? 0,
      settings: active ? this.validate(active.config, defaults) : { ...defaults, subagentToolAllowlist: [] },
      limits: RUNTIME_LIMITS,
    };
  }

  private validate(input: unknown, base: AiRuntimeSettings): AiRuntimeSettings {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new BadRequestException('Runtime settings must be an object');
    }
    const values = input as Record<string, unknown>;
    const settings = { ...base };
    for (const key of Object.keys(values)) {
      if (!Object.hasOwn(DEFAULTS, key)) throw new BadRequestException(`Unknown runtime setting: ${key}`);
    }
    for (const key of Object.keys(RUNTIME_LIMITS) as Array<keyof typeof RUNTIME_LIMITS>) {
      if (!(key in values)) continue;
      const value = values[key];
      const [min, max] = RUNTIME_LIMITS[key];
      if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
        throw new BadRequestException(`${key} must be an integer between ${min} and ${max}`);
      }
      settings[key] = value;
    }
    for (const key of ['emergencyShutdown', 'delegationEnabled'] as const) {
      if (!(key in values)) continue;
      const value = values[key];
      if (typeof value !== 'boolean') throw new BadRequestException(`${key} must be a boolean`);
      settings[key] = value;
    }
    for (const key of ['reasoningEffort', 'subagentReasoningEffort', 'fastReasoningEffort', 'advancedReasoningEffort'] as const) {
      if (!(key in values)) continue;
      const effort = REASONING_EFFORTS.find((effort) => effort === values[key]);
      if (!effort) throw new BadRequestException(`${key} is invalid`);
      settings[key] = effort;
    }
    for (const key of ['fastModel', 'standardModel', 'advancedModel', 'delegatedModel'] as const) {
      if (!(key in values)) continue;
      const model = values[key];
      if (typeof model !== 'string' || (model && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(model))) {
        throw new BadRequestException('Invalid profile model');
      }
      settings[key] = model;
    }
    if ('executionProfile' in values) {
      const profile = values.executionProfile;
      if (profile !== 'Fast' && profile !== 'Standard' && profile !== 'Advanced' && profile !== 'Auto') {
        throw new BadRequestException('Execution profile is invalid');
      }
      settings.executionProfile = profile;
    }
    if ('confirmationPolicy' in values) {
      if (values.confirmationPolicy !== 'required' && values.confirmationPolicy !== 'writes_disabled') {
        throw new BadRequestException('Confirmation policy is invalid');
      }
      settings.confirmationPolicy = values.confirmationPolicy;
    }
    if ('subagentToolAllowlist' in values) {
      const tools = values.subagentToolAllowlist;
      if (!Array.isArray(tools) || tools.length > 100 || tools.some((name) => typeof name !== 'string' || name.length < 1 || name.length > 100)) {
        throw new BadRequestException('Delegation tool allowlist is invalid');
      }
      settings.subagentToolAllowlist = [...new Set<string>(tools)].sort();
    }
    if (settings.subagentParallelism > settings.maxSubagents) {
      throw new BadRequestException('Subagent parallelism cannot exceed the subagent limit');
    }
    return settings;
  }
}
