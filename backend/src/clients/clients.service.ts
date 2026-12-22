import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as argon2 from 'argon2';
import { ClientType, type Prisma } from '@prisma/client';
import { readDatasetPage, type DatasetQuery } from '../common/dto/dataset-page.js';
import { AuditService } from '../audit/audit.service.js';
import { buildPaginatedResponse } from '../common/dto/pagination.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ClientQueryDto } from './dto/client-query.dto.js';
import type { CreateClientDto } from './dto/create-client.dto.js';
import type { UpdateClientDto } from './dto/update-client.dto.js';

const ALLOWED_SORT = new Set(['name', 'createdAt']);

@Injectable()
export class ClientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateClientDto, actorId: string) {
    this.validateBusinessFields(dto.type, dto.companyName);
    const email = dto.email?.trim().toLowerCase() ?? null;
    if (
      dto.type === ClientType.BUSINESS &&
      email &&
      (await this.businessEmailExists(email))
    ) {
      throw new ConflictException(
        'A business account with this email already exists',
      );
    }

    const client = await this.prisma.client.create({
      data: {
        type: dto.type,
        name: dto.name,
        email,
        passwordHash:
          dto.type === ClientType.BUSINESS && dto.password
            ? await argon2.hash(dto.password)
            : null,
        phone: dto.phone ?? null,
        companyName: dto.companyName ?? null,
        address: dto.address ?? null,
        streetAddress: dto.streetAddress?.trim() || null,
        unit: dto.unit?.trim() || null,
        city: dto.city?.trim() || null,
        state: dto.state?.trim() || null,
        zipCode: dto.zipCode?.trim() || null,
        notes: dto.notes ?? null,
        createdById: actorId,
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'client.create',
      entityType: 'Client',
      entityId: client.id,
      metadata: { type: client.type, name: client.name },
    });

    return this.sanitize(client);
  }

  async findAll(query: ClientQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ClientWhereInput = {};

    if (query.type) where.type = query.type;
    if (typeof query.isActive === 'boolean') where.isActive = query.isActive;
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { companyName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { phone: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const sortBy = ALLOWED_SORT.has(query.sortBy ?? '')
      ? (query.sortBy as string)
      : 'createdAt';
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const [total, data] = await this.prisma.$transaction([
      this.prisma.client.count({ where }),
      this.prisma.client.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: { [sortBy]: sortOrder },
      }),
    ]);

    return buildPaginatedResponse(
      data.map((client) => this.sanitize(client)),
      total,
      page,
      limit,
    );
  }

  /** AI-scoped client search uses only name/company fields from the approved
   * allowlist and never queries email, phone, addresses, tax ID or notes. */
  async findAiReadable(query: ClientQueryDto & { dataset?: DatasetQuery; includeInactive?: boolean }) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 20);
    const where: Prisma.ClientWhereInput = query.includeInactive ? {} : { isActive: query.isActive ?? true };
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { companyName: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const recordQuery = {
      where,
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        type: true,
        name: true,
        companyName: true,
        isActive: true,
      },
    } satisfies Prisma.ClientFindManyArgs;
    if (query.dataset) {
      const result = await readDatasetPage(
        this.prisma,
        query.dataset,
        ['Client'],
        (tx) => tx.client.count({ where }),
        (tx, pagination) => tx.client.findMany({ ...recordQuery, ...pagination }),
      );
      return { ...result, ...buildPaginatedResponse(result.data, result.meta.total, page, query.dataset.limit) };
    }
    const [total, data] = await this.prisma.$transaction([
      this.prisma.client.count({ where }),
      this.prisma.client.findMany({ ...recordQuery, skip: (page - 1) * limit, take: limit }),
    ]);
    return buildPaginatedResponse(data, total, page, limit);
  }

  async findOneAiReadable(id: string) {
    const client = await this.prisma.client.findUnique({
      where: { id },
      select: {
        id: true,
        type: true,
        name: true,
        companyName: true,
        isActive: true,
      },
    });
    if (!client) throw new NotFoundException('Client not found');
    return client;
  }

  async findOne(id: string, staffDetail = false) {
    const client = await this.prisma.client.findUnique({
      where: { id }, include: { teamNote: staffDetail },
    });
    if (!client) {
      throw new NotFoundException('Client not found');
    }
    return staffDetail
      ? { ...this.sanitize(client), internalNote: client.teamNote?.body ?? null }
      : this.sanitize(client);
  }

  async update(id: string, dto: UpdateClientDto, actorId: string) {
    const existing = await this.prisma.client.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Client not found');
    const nextType = dto.type ?? existing.type;
    const nextCompany =
      dto.companyName !== undefined ? dto.companyName : existing.companyName;
    const nextEmail =
      dto.email !== undefined
        ? dto.email?.trim().toLowerCase() || null
        : existing.email;
    this.validateBusinessFields(nextType, nextCompany);
    if (
      nextType === ClientType.BUSINESS &&
      nextEmail &&
      (await this.businessEmailExists(nextEmail, id))
    ) {
      throw new ConflictException(
        'A business account with this email already exists',
      );
    }

    const client = await this.prisma.client.update({
      where: { id },
      data: {
        type: dto.type,
        name: dto.name,
        email: dto.email !== undefined ? nextEmail : undefined,
        passwordHash: dto.password
          ? await argon2.hash(dto.password)
          : undefined,
        phone: dto.phone,
        companyName: dto.companyName,
        address: dto.streetAddress !== undefined ? null : dto.address,
        streetAddress:
          dto.streetAddress === undefined
            ? undefined
            : dto.streetAddress?.trim() || null,
        unit: dto.unit === undefined ? undefined : dto.unit?.trim() || null,
        city: dto.city === undefined ? undefined : dto.city?.trim() || null,
        state: dto.state === undefined ? undefined : dto.state?.trim() || null,
        zipCode:
          dto.zipCode === undefined ? undefined : dto.zipCode?.trim() || null,
        notes: dto.notes,
        teamNote: dto.internalNote === undefined ? undefined : {
          upsert: {
            create: { body: dto.internalNote ?? '' },
            update: { body: dto.internalNote ?? '' },
          },
        },
      },
    });

    await this.audit.log({
      userId: actorId,
      action: 'client.update',
      entityType: 'Client',
      entityId: id,
      metadata: { fields: Object.keys(dto) },
    });

    return this.sanitize(client);
  }

  async updateStatus(id: string, isActive: boolean, actorId: string) {
    await this.findOne(id);
    const client = await this.prisma.client.update({
      where: { id },
      data: { isActive },
    });

    await this.audit.log({
      userId: actorId,
      action: isActive ? 'client.activate' : 'client.deactivate',
      entityType: 'Client',
      entityId: id,
      metadata: { isActive },
    });

    return this.sanitize(client);
  }

  async remove(id: string, actorId: string) {
    const client = await this.findOne(id);
    const orderCount = await this.prisma.order.count({
      where: { clientId: id },
    });
    if (orderCount > 0) {
      throw new ConflictException(
        'Cannot delete client with orders. Deactivate instead.',
      );
    }

    await this.prisma.client.delete({ where: { id } });

    await this.audit.log({
      userId: actorId,
      action: 'client.delete',
      entityType: 'Client',
      entityId: id,
      metadata: { name: client.name, type: client.type },
    });

    return { id, deleted: true };
  }

  private validateBusinessFields(
    type: ClientType,
    companyName?: string | null,
  ): void {
    if (type === ClientType.BUSINESS && !companyName?.trim()) {
      throw new BadRequestException(
        'companyName is required for BUSINESS clients',
      );
    }
  }

  private async businessEmailExists(email: string, excludeId?: string) {
    return (
      (await this.prisma.client.count({
        where: {
          type: ClientType.BUSINESS,
          email,
          ...(excludeId ? { id: { not: excludeId } } : {}),
        },
      })) > 0
    );
  }

  private sanitize(client: import('@prisma/client').Client) {
    const { id, type, name, email, phone, companyName, unit, city, state, zipCode,
      notes, isActive, createdById, createdAt, updatedAt, passwordHash } = client;
    const streetAddress = client.streetAddress || client.address || null;
    const locality = [city, [state, zipCode].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(', ');
    const address = [streetAddress, unit, locality].filter(Boolean).join(', ') || null;
    return {
      id, type, name, email, phone, companyName, notes, isActive, createdById, createdAt, updatedAt,
      streetAddress, unit, city, state, zipCode, address, hasPassword: Boolean(passwordHash),
    };
  }
}
