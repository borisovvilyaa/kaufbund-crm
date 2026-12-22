import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class UpsertSettingDto {
  @ApiProperty({ example: 'default_currency' })
  @IsString()
  @MinLength(1)
  key!: string;

  @ApiProperty({ example: 'USD' })
  @IsString()
  @MinLength(1)
  value!: string;
}
