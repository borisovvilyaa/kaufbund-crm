import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { DiscountType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class OrderItemInputDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiPropertyOptional({ enum: DiscountType })
  @IsOptional()
  @IsEnum(DiscountType)
  discountType?: DiscountType;

  @ApiPropertyOptional({ example: '10.00' })
  @IsOptional()
  @IsNumberString()
  discountValue?: string;
}

export class CreateOrderDto {
  @ApiProperty()
  @IsUUID()
  clientId!: string;

  @ApiProperty({ type: [OrderItemInputDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items!: OrderItemInputDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ maxLength: 100, description: 'Buyer purchase order reference' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerPoNumber?: string;

  @ApiPropertyOptional({ maxLength: 120, description: 'Agreed payment terms for internal order tracking' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  paymentTerms?: string;

  @ApiPropertyOptional({ example: '2026-11-15', description: 'Requested delivery date' })
  @IsOptional()
  @IsDateString({ strict: true })
  requestedDeliveryDate?: string;

  @ApiPropertyOptional({ description: 'Internal note not shown on customer documents' })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  internalNotes?: string;

  @ApiPropertyOptional({ enum: DiscountType })
  @IsOptional()
  @IsEnum(DiscountType)
  orderDiscountType?: DiscountType;

  @ApiPropertyOptional({ example: '5.00' })
  @IsOptional()
  @IsNumberString()
  orderDiscountValue?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  discountReason?: string;
}
