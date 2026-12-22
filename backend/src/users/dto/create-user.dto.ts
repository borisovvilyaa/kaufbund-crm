import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  Matches,
  MaxLength,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class CreateUserDto {
  @ApiProperty()
  @IsEmail()
  email!: string;

  @ApiProperty({ minLength: 8 })
  @IsString()
  @MinLength(8)
  password!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  firstName!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  lastName!: string;

  @ApiPropertyOptional({ default: 'WORKER', example: 'SALES_MANAGER' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  @Matches(/^[A-Z][A-Z0-9_]{1,31}$/)
  role?: string = 'WORKER';
}
