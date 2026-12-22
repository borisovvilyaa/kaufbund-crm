import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdateOrderOperationsDto {
  @ApiPropertyOptional({ description: 'Order updatedAt from the last read' })
  @IsOptional()
  @IsDateString({ strict: true })
  expectedUpdatedAt?: string;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerPoNumber?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 120, example: 'Net 30' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  paymentTerms?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-11-15' })
  @IsOptional()
  @IsDateString({ strict: true })
  requestedDeliveryDate?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'Internal note not shown on customer documents' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  internalNotes?: string | null;
}
