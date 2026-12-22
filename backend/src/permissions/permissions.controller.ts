import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '../common/constants/permissions.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { RequirePermissions } from '../common/decorators/permissions.decorator.js';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { CreateRoleDto } from './dto/create-role.dto.js';
import { SetRolePermissionsDto } from './dto/set-role-permissions.dto.js';
import { SetUserPermissionsDto } from './dto/set-user-permissions.dto.js';
import { PermissionsService } from './permissions.service.js';

@ApiTags('permissions')
@ApiBearerAuth()
@Controller('permissions')
export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  @Get()
  @RequirePermissions(PERMISSIONS.PERMISSIONS_MANAGE)
  @ApiOperation({ summary: 'List all permission codes' })
  listPermissions() {
    return this.permissionsService.listPermissions();
  }

  @Get('roles')
  @RequirePermissions(PERMISSIONS.PERMISSIONS_MANAGE)
  @ApiOperation({ summary: 'List roles with their permissions' })
  listRoles() {
    return this.permissionsService.listRoles();
  }

  @Post('roles')
  @RequirePermissions(PERMISSIONS.PERMISSIONS_MANAGE)
  @ApiOperation({ summary: 'Create a role with no permissions assigned' })
  createRole(@Body() dto: CreateRoleDto, @CurrentUser() user: AuthUser) {
    return this.permissionsService.createRole(dto, user.id);
  }

  @Put('roles/:roleName')
  @RequirePermissions(PERMISSIONS.PERMISSIONS_MANAGE)
  @ApiOperation({ summary: 'Replace permissions for a role (OWNER and CTO are fixed)' })
  setRolePermissions(
    @Param('roleName') roleName: string,
    @Body() dto: SetRolePermissionsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.permissionsService.setRolePermissions(roleName, dto, user.id);
  }

  @Put('users/:userId')
  @RequirePermissions(PERMISSIONS.PERMISSIONS_MANAGE)
  @ApiOperation({ summary: 'Set per-user permission overrides' })
  setUserPermissions(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: SetUserPermissionsDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.permissionsService.setUserPermissions(userId, dto, user.id);
  }
}
