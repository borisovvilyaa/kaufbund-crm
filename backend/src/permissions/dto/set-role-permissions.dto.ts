import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsString } from 'class-validator';

export class SetRolePermissionsDto {
  @ApiProperty({ type: [String], example: ['clients.read', 'orders.create'] })
  @IsArray()
  @IsString({ each: true })
  permissionCodes!: string[];
}
