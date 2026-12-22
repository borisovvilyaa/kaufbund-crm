import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  Matches,
  MaxLength,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ minLength: 8 })
  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  lastName?: string;

  @ApiPropertyOptional({ example: 'SALES_MANAGER' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(/^[A-Z][A-Z0-9_]{1,31}$/)
  role?: string;
}
