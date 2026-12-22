import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateRoleDto {
  @ApiProperty({ example: 'SALES_MANAGER', maxLength: 32 })
  @IsString()
  @MaxLength(32)
  @Matches(/^[A-Z][A-Z0-9_]{1,31}$/)
  name!: string;

  @ApiPropertyOptional({ example: 'Can manage clients and orders' })
  @IsOptional()
  @IsString()
  @MaxLength(250)
  description?: string;
}
