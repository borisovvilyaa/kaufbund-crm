import { IsNumber, IsString, Length, Max, Min } from 'class-validator';

export class ReconcileAiBudgetDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000)
  actualUsd!: number;

  @IsString()
  @Length(8, 240)
  evidenceReference!: string;
}
