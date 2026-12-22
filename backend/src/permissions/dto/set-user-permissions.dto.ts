import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsString,
  ValidateNested,
} from 'class-validator';

class UserPermissionItemDto {
  @ApiProperty()
  @IsString()
  permissionCode!: string;

  @ApiProperty({
    description: 'true = grant override, false = revoke override',
  })
  @IsBoolean()
  granted!: boolean;
}

export class SetUserPermissionsDto {
  @ApiProperty({ type: [UserPermissionItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UserPermissionItemDto)
  permissions!: UserPermissionItemDto[];
}
