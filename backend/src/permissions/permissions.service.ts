import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthService } from '../auth/auth.service.js';
import { AuditService } from '../audit/audit.service.js';
import {
  ALL_PERMISSION_CODES,
  PERMISSIONS,
  hasFullAdminAccess,
  type PermissionCode,
} from '../common/constants/permissions.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SetRolePermissionsDto } from './dto/set-role-permissions.dto.js';
import type { SetUserPermissionsDto } from './dto/set-user-permissions.dto.js';
import type { CreateRoleDto } from './dto/create-role.dto.js';

@Injectable()
export class PermissionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  async listPermissions() {
    return this.prisma.permission.findMany({ orderBy: { code: 'asc' } });
  }

  async listRoles() {
    return this.prisma.role.findMany({
      include: {
        rolePermissions: {
          include: { permission: true },
        },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createRole(dto: CreateRoleDto, actorId: string) {
    const name = dto.name.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9_]{1,31}$/.test(name)) {
      throw new BadRequestException('Role name must use 2–32 uppercase letters, numbers or underscores');
    }
    const existing = await this.prisma.role.findUnique({ where: { name } });
    if (existing) throw new ConflictException(`Role ${name} already exists`);

    const role = await this.prisma.role.create({
      data: { name, description: dto.description?.trim() || null },
      include: {
        rolePermissions: { include: { permission: true } },
      },
    });
    await this.audit.log({
      userId: actorId,
      action: 'permissions.role.create',
      entityType: 'Role',
      entityId: role.id,
      metadata: { name: role.name, description: role.description },
    });
    return role;
  }

  async setRolePermissions(
    roleName: string,
    dto: SetRolePermissionsDto,
    actorId: string,
  ) {
    if (hasFullAdminAccess(roleName)) {
      throw new BadRequestException(
        `${roleName} role permissions are fixed and cannot be reduced`,
      );
    }

    this.assertValidCodes(dto.permissionCodes);

    await this.changeGrants(actorId, async (tx, assertScope) => {
      const role = await tx.role.findUnique({
        where: { name: roleName },
        include: { rolePermissions: { include: { permission: true } } },
      });
      if (!role) throw new NotFoundException('Role not found');
      assertScope([...role.rolePermissions.map(row => row.permission.code), ...dto.permissionCodes]);
      const permissions = await tx.permission.findMany({ where: { code: { in: dto.permissionCodes } } });
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      await tx.rolePermission.createMany({
        data: permissions.map(p => ({ roleId: role.id, permissionId: p.id })),
      });
      await this.audit.log({
        userId: actorId, action: 'permissions.role.update', entityType: 'Role', entityId: role.id,
        metadata: { role: roleName, permissions: dto.permissionCodes },
      }, tx);
    });
    return this.listRoles();
  }

  async setUserPermissions(
    userId: string,
    dto: SetUserPermissionsDto,
    actorId: string,
  ) {
    const codes = dto.permissions.map(p => p.permissionCode);
    this.assertValidCodes(codes);
    if (new Set(codes).size !== codes.length) throw new BadRequestException('Duplicate permission overrides');
    return this.changeGrants(actorId, async (tx, assertScope) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        include: {
          role: { include: { rolePermissions: { include: { permission: true } } } },
          userPermissions: { include: { permission: true } },
        },
      });
      if (!user) throw new NotFoundException('User not found');
      if (hasFullAdminAccess(user.role.name)) {
        throw new BadRequestException(`Cannot override permissions for ${user.role.name} users`);
      }
      const overrides = dto.permissions.map(p => ({ granted: p.granted, permission: { code: p.permissionCode } }));
      assertScope(this.auth.resolvePermissions(user));
      assertScope(this.auth.resolvePermissions({ role: user.role, userPermissions: overrides }));
      assertScope(codes);
      const permissions = await tx.permission.findMany({ where: { code: { in: codes } } });
      const granted = new Map(dto.permissions.map(p => [p.permissionCode, p.granted]));
      await tx.userPermission.deleteMany({ where: { userId } });
      await tx.userPermission.createMany({
        data: permissions.map(p => ({ userId, permissionId: p.id, granted: granted.get(p.code)! })),
      });
      await this.audit.log({
        userId: actorId, action: 'permissions.user.update', entityType: 'User', entityId: userId,
        metadata: { permissions: dto.permissions },
      }, tx);
      return tx.userPermission.findMany({ where: { userId }, include: { permission: true } });
    });
  }

  private async changeGrants<T>(
    actorId: string,
    operation: (tx: Prisma.TransactionClient, assertScope: (codes: string[]) => void) => Promise<T>,
  ) {
    try {
      return await this.prisma.$transaction(async tx => {
        const actor = await tx.user.findUniqueOrThrow({
          where: { id: actorId },
          include: {
            role: { include: { rolePermissions: { include: { permission: true } } } },
            userPermissions: { include: { permission: true } },
          },
        });
        const grants = new Set<string>(this.auth.resolvePermissions(actor));
        if (!actor.isActive || !grants.has(PERMISSIONS.PERMISSIONS_MANAGE)) throw new ForbiddenException();
        return operation(tx, codes => {
          if (codes.some(code => !grants.has(code))) {
            throw new ForbiddenException('Permissions exceed your delegated access');
          }
        });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('Permissions changed concurrently. Reload before retrying.');
      }
      throw error;
    }
  }

  private assertValidCodes(codes: string[]): void {
    const invalid = codes.filter(
      (c) => !ALL_PERMISSION_CODES.includes(c as PermissionCode),
    );
    if (invalid.length > 0) {
      throw new BadRequestException(
        `Unknown permission codes: ${invalid.join(', ')}`,
      );
    }
  }
}
