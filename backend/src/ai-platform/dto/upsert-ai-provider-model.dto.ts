import { IsBoolean, IsNumber, IsString, Max, Min, Matches } from 'class-validator';

export class UpsertAiProviderModelDto {
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
  modelAlias!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(100_000)
  inputCostPerMillionUsd!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(100_000)
  outputCostPerMillionUsd!: number;

  @IsBoolean()
  enabled!: boolean;

  @IsBoolean()
  pricingConfirmed!: boolean;
}
