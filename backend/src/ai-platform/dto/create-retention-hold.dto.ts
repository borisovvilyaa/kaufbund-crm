import { IsDateString, IsIn, IsOptional, IsUUID } from 'class-validator';

export class CreateRetentionHoldDto {
  @IsUUID()
  conversationId!: string;

  @IsIn(['LEGAL_HOLD', 'INVESTIGATION', 'OTHER'])
  reasonCode!: 'LEGAL_HOLD' | 'INVESTIGATION' | 'OTHER';

  @IsOptional()
  @IsDateString()
  expiresAt?: string;
}
