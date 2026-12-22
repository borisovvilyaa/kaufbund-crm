import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, MinLength } from 'class-validator';

export class AdjustInventoryDto {
  @ApiProperty({
    description:
      'Signed quantity change (positive = inbound, negative = outbound/adjustment)',
    example: 10,
  })
  @IsInt()
  quantityChange!: number;

  @ApiProperty({ example: 'Manual stock count correction' })
  @IsString()
  @MinLength(1)
  reason!: string;
}
