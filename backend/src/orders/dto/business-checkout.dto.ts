import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OfflinePaymentMethod } from '@prisma/client';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';

class BusinessCheckoutItemDto {
  @ApiProperty()
  @IsUUID()
  productId!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(9999)
  quantity!: number;
}

export class BusinessCheckoutDto {
  @ApiProperty({ type: [BusinessCheckoutItemDto] })
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique((item: BusinessCheckoutItemDto) => item.productId)
  @ValidateNested({ each: true })
  @Type(() => BusinessCheckoutItemDto)
  items!: BusinessCheckoutItemDto[];

  @ApiProperty({ enum: OfflinePaymentMethod, description: 'Offline payment method selected by the business customer' })
  @IsEnum(OfflinePaymentMethod)
  paymentMethod!: OfflinePaymentMethod;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerPoNumber?: string;

  @ApiPropertyOptional({ maxLength: 4000 })
  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string;
}
