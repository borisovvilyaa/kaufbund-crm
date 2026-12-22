import { Prisma } from '@prisma/client';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { AuthService } from '../auth/auth.service.js';
import type { AuthUser } from '../auth/types/auth-user.type.js';
import { AuditService } from '../audit/audit.service.js';
import {
  buildPaginatedResponse,
  type PaginationQueryDto,
} from '../common/dto/pagination.dto.js';
import { FULL_ACCESS_ROLES, hasFullAdminAccess, PERMISSIONS, type PermissionCode } from '../common/constants/permissions.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';

const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, name: true } },
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
  ) {}

  async create(dto: CreateUserDto, actor: Pick<AuthUser, 'id' | 'role'>) {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('Email already in use');
    }

    const roleName = dto.role ?? 'WORKER';
    this.assertPrivilegedRoleAccess(actor.role, roleName);
    const role = await this.prisma.role.findUnique({ where: { name: roleName } });
    if (!role) {
      throw new BadRequestException(`Role ${roleName} not found`);
    }

    const passwordHash = await argon2.hash(dto.password);
    return this.guardedWrite(actor.id, PERMISSIONS.USERS_CREATE, undefined, role.id, async tx => {
      const user = await tx.user.create({
        data: { email, passwordHash, firstName: dto.firstName, lastName: dto.lastName, roleId: role.id },
        select: userSelect,
      });
      await this.audit.log({
        userId: actor.id, action: 'user.create', entityType: 'User', entityId: user.id,
        metadata: { email: user.email, role: roleName },
      }, tx);
      return user;
    });
  }

  async findAll(query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [total, data] = await this.prisma.$transaction([
      this.prisma.user.count(),
      this.prisma.user.findMany({
        select: userSelect,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return buildPaginatedResponse(data, total, page, limit);
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...userSelect,
        userPermissions: {
          include: { permission: { select: { id: true, code: true } } },
        },
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async update(id: string, dto: UpdateUserDto, actor: Pick<AuthUser, 'id' | 'role'>) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    this.assertPrivilegedRoleAccess(actor.role, user.role.name);
    this.assertPrivilegedRoleAccess(actor.role, dto.role);
    const data: {
      email?: string;
      passwordHash?: string;
      firstName?: string;
      lastName?: string;
      roleId?: string;
    } = {};

    if (dto.email && dto.email.toLowerCase() !== user.email) {
      const conflict = await this.prisma.user.findUnique({
        where: { email: dto.email.toLowerCase() },
      });
      if (conflict) {
        throw new ConflictException('Email already in use');
      }
      data.email = dto.email.toLowerCase();
    }

    if (dto.password) {
      data.passwordHash = await argon2.hash(dto.password);
    }
    if (dto.firstName) data.firstName = dto.firstName;
    if (dto.lastName) data.lastName = dto.lastName;

    if (dto.role && dto.role !== user.role.name) {
      const role = await this.prisma.role.findUnique({
        where: { name: dto.role },
      });
      if (!role) {
        throw new BadRequestException(`Role ${dto.role} not found`);
      }
      data.roleId = role.id;
    }

    return this.updateWithAdminGuard(
      actor.id, PERMISSIONS.USERS_UPDATE, id, user.roleId, user.isActive, data,
      user.isActive && hasFullAdminAccess(user.role.name) && !!dto.role && !hasFullAdminAccess(dto.role),
      { action: 'user.update', metadata: { changed: Object.keys(dto).filter(key => key !== 'password') } },
    );
  }

  async updateStatus(id: string, isActive: boolean, actor: Pick<AuthUser, 'id' | 'role'>) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { role: true },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    this.assertPrivilegedRoleAccess(actor.role, user.role.name);

    return this.updateWithAdminGuard(
      actor.id, PERMISSIONS.USERS_DEACTIVATE, id, user.roleId, user.isActive, { isActive },
      user.isActive && !isActive && hasFullAdminAccess(user.role.name),
      { action: isActive ? 'user.activate' : 'user.deactivate', metadata: { isActive } },
    );
  }

  private assertPrivilegedRoleAccess(actorRole: string, targetRole?: string) {
    if (hasFullAdminAccess(targetRole) && !hasFullAdminAccess(actorRole)) {
      throw new ForbiddenException('Only a full-access administrator can manage full-access roles and users');
    }
  }

  private async guardedWrite<T>(
    actorId: string, required: PermissionCode, targetId: string | undefined,
    assignedRoleId: string | undefined, write: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    const roleGrants = { rolePermissions: { include: { permission: true } } } as const;
    const membership = {
      role: { include: roleGrants },
      userPermissions: { include: { permission: true } },
    } as const;
    try {
      return await this.prisma.$transaction(async tx => {
        const actor = await tx.user.findUniqueOrThrow({ where: { id: actorId }, include: membership });
        const grants = new Set(this.auth.resolvePermissions(actor));
        if (!actor.isActive || !grants.has(required)) throw new ForbiddenException();
        if (!hasFullAdminAccess(actor.role.name)) {
          const target = targetId
            ? await tx.user.findUniqueOrThrow({ where: { id: targetId }, include: membership })
            : undefined;
          const assertWithinScope = (member: Parameters<AuthService['resolvePermissions']>[0]) => {
            if (hasFullAdminAccess(member.role.name) || this.auth.resolvePermissions(member).some(code => !grants.has(code))) {
              throw new ForbiddenException('User permissions exceed your delegated access');
            }
          };
          if (target) assertWithinScope(target);
          if (assignedRoleId) {
            const role = await tx.role.findUniqueOrThrow({ where: { id: assignedRoleId }, include: roleGrants });
            assertWithinScope({ role, userPermissions: target?.userPermissions ?? [] });
          }
        }
        return write(tx);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2025', 'P2034'].includes(error.code)) {
        throw new ConflictException('User membership changed concurrently. Reload before retrying.');
      }
      throw error;
    }
  }

  private updateWithAdminGuard(
    actorId: string, required: PermissionCode, id: string, roleId: string, isActive: boolean,
    data: Prisma.UserUncheckedUpdateInput, protectLast: boolean,
    audit: { action: string; metadata: Record<string, unknown> },
  ) {
    const assignedRoleId = typeof data.roleId === 'string' ? data.roleId : undefined;
    return this.guardedWrite(actorId, required, id, assignedRoleId, async tx => {
      if (protectLast) {
        const others = await tx.user.count({
          where: { id: { not: id }, isActive: true, role: { name: { in: [...FULL_ACCESS_ROLES] } } },
        });
        if (!others) throw new BadRequestException('Cannot deactivate or demote the last active full access admin');
      }
      const user = await tx.user.update({ where: { id, roleId, isActive }, data, select: userSelect });
      await this.audit.log({ ...audit, userId: actorId, entityType: 'User', entityId: id }, tx);
      return user;
    });
  }
}
