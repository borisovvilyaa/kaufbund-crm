import { ApiPropertyOptional } from '@nestjs/swagger';
import { DiscountType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  MinLength,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { OrderItemInputDto } from './create-order.dto.js';

export class UpdateOrderDto {
  @ApiPropertyOptional({ description: 'Order updatedAt from the last read' })
  @IsOptional()
  @IsDateString({ strict: true })
  expectedUpdatedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiPropertyOptional({ type: [OrderItemInputDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items?: OrderItemInputDto[];

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  notes?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  internalNotes?: string | null;

  @ApiPropertyOptional({ enum: DiscountType, nullable: true })
  @IsOptional()
  @IsEnum(DiscountType)
  orderDiscountType?: DiscountType | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsNumberString()
  orderDiscountValue?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MinLength(1)
  discountReason?: string | null;
}
