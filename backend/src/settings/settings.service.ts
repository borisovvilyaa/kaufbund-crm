import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const SETTING_KEYS = {
  DEFAULT_CURRENCY: 'default_currency',
  MAX_PERCENT_DISCOUNT: 'max_percent_discount',
  MAX_FIXED_DISCOUNT: 'max_fixed_discount',
  LOW_STOCK_THRESHOLD: 'low_stock_threshold',
} as const;

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
  ) {}

  async getAll() {
    const rows = await this.prisma.systemSetting.findMany({
      orderBy: { key: 'asc' },
    });
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      defaultCurrency:
        map[SETTING_KEYS.DEFAULT_CURRENCY] ??
        this.config.getOrThrow<string>('defaultCurrency'),
      maxPercentDiscount:
        map[SETTING_KEYS.MAX_PERCENT_DISCOUNT] ??
        String(this.config.get<number>('maxPercentDiscount', 100)),
      maxFixedDiscount:
        map[SETTING_KEYS.MAX_FIXED_DISCOUNT] ??
        String(this.config.get<number>('maxFixedDiscount', 10000)),
      lowStockThreshold:
        map[SETTING_KEYS.LOW_STOCK_THRESHOLD] ?? '5',
      aiProvider: map.ai_provider ?? this.config.get<string>('ai.provider', 'ollama'),
      openAiModel: map.ai_openai_model ?? this.config.get<string>('openai.model', 'gpt-6.2-sol'),
      openAiConfigured: Boolean(this.config.get<string>('openai.apiKey', '').trim()),
      stored: rows,
    };
  }

  async upsert(key: string, value: string, actorId: string) {
    if (key === 'ai_provider' && !['ollama', 'openai'].includes(value.toLowerCase())) {
      throw new BadRequestException('AI provider must be ollama or openai');
    }
    if (key === SETTING_KEYS.LOW_STOCK_THRESHOLD) {
      const threshold = Number(value);
      if (!Number.isInteger(threshold) || threshold < 0 || threshold > 100000) {
        throw new BadRequestException('Low-stock threshold must be a whole number from 0 to 100000');
      }
    }
    const setting = await this.prisma.systemSetting.upsert({
      where: { key },
      create: { key, value },
      update: { value },
    });

    await this.audit.log({
      userId: actorId,
      action: 'settings.update',
      entityType: 'SystemSetting',
      entityId: setting.id,
      metadata: { key },
    });

    return setting;
  }

  async get(key: string) {
    const setting = await this.prisma.systemSetting.findUnique({
      where: { key },
    });
    if (!setting) {
      throw new NotFoundException(`Setting ${key} not found`);
    }
    return setting;
  }
}
