import { AiFinancialControlMode } from '@prisma/client';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, Min, ValidateIf, Matches } from 'class-validator';

export class UpdateAiBudgetPolicyDto {
  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsString()
  selectedModel!: string | null;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(1_000_000)
  globalDailyLimitUsd!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(5)
  globalTotalLimitUsd!: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  priorSpentUsd!: number | null;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(1_000_000)
  globalMonthlyLimitUsd!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(1_000_000)
  perRunLimitUsd!: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(1_000_000)
  perUserDailyLimitUsd!: number | null;

  @IsInt()
  @Min(1024)
  @Max(64_000)
  maxInputTokens!: number;

  @IsInt()
  @Min(1)
  @Max(8192)
  maxOutputTokens!: number;

  @IsInt()
  @Min(0)
  @Max(40)
  maxToolCalls!: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  parallelReads?: number;
}

export class UpdateAiFinancialModeDto {
  @IsEnum(AiFinancialControlMode)
  financialMode!: AiFinancialControlMode;
}

export class UpdateAiDefaultModelDto {
  @ValidateIf((_dto, value) => value !== null)
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
  selectedModel!: string | null;
}
