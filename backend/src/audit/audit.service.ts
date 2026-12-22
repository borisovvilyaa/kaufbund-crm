import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  buildPaginatedResponse,
  type PaginationQueryDto,
} from '../common/dto/pagination.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEntry {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry, db: Pick<Prisma.TransactionClient, 'auditLog'> = this.prisma): Promise<void> {
    const safeMetadata = this.sanitizeMetadata(entry.metadata ?? null);
    await db.auditLog.create({
      data: {
        userId: entry.userId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        metadata: safeMetadata as Prisma.InputJsonValue,
      },
    });
  }

  async findAll(query: PaginationQueryDto & { action?: string; entityType?: string; entityId?: string }) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.AuditLogWhereInput = {};

    if (query.action) {
      where.action = query.action;
    }
    if (query.entityType) {
      where.entityType = query.entityType;
    }

    if (query.entityId) {
      where.entityId = query.entityId;
    }

    const [total, data] = await this.prisma.$transaction([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          user: {
            select: { id: true, email: true, firstName: true, lastName: true },
          },
        },
      }),
    ]);

    const productIds = [...new Set(data
      .filter((entry) => ['Product', 'Inventory'].includes(entry.entityType) && entry.entityId)
      .filter((entry) => {
        const metadata = entry.metadata;
        return !metadata || typeof metadata !== 'object' || Array.isArray(metadata)
          || typeof (metadata as Record<string, unknown>).name !== 'string';
      })
      .map((entry) => entry.entityId as string))];
    const products = productIds.length
      ? await this.prisma.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, name: true },
        })
      : [];
    const productNames = new Map(products.map((product) => [product.id, product.name]));
    const unresolvedProductIds = productIds.filter((id) => !productNames.has(id));
    if (unresolvedProductIds.length) {
      const deletedProducts = await this.prisma.auditLog.findMany({
        where: {
          entityType: 'Product',
          entityId: { in: unresolvedProductIds },
          action: 'product.delete',
        },
        orderBy: { createdAt: 'desc' },
        select: { entityId: true, metadata: true },
      });
      for (const entry of deletedProducts) {
        const metadata = entry.metadata;
        const name = metadata && typeof metadata === 'object' && !Array.isArray(metadata)
          ? (metadata as Record<string, unknown>).name
          : undefined;
        if (entry.entityId && typeof name === 'string' && !productNames.has(entry.entityId)) {
          productNames.set(entry.entityId, name);
        }
      }
    }
    const enrichedData = data.map((entry) => {
      if (entry.action === 'settings.update') {
        const metadata = entry.metadata;
        const key = metadata && typeof metadata === 'object' && !Array.isArray(metadata) ? metadata.key : undefined;
        return { ...entry, metadata: typeof key === 'string' ? { key } : null };
      }
      const name = ['Product', 'Inventory'].includes(entry.entityType) && entry.entityId
        ? productNames.get(entry.entityId)
        : undefined;
      if (!name) return entry;
      const metadata = entry.metadata && typeof entry.metadata === 'object' && !Array.isArray(entry.metadata)
        ? entry.metadata as Record<string, unknown>
        : {};
      return { ...entry, metadata: { ...metadata, name } };
    });

    return buildPaginatedResponse(enrichedData, total, page, limit);
  }

  private sanitizeMetadata(
    metadata: Record<string, unknown> | null,
  ): Record<string, unknown> | null {
    if (!metadata) {
      return null;
    }

    const forbidden = [
      'password',
      'passwordHash',
      'token',
      'accessToken',
      'refreshToken',
      'secret',
      'jwt',
    ];

    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(metadata)) {
      if (forbidden.some((f) => key.toLowerCase().includes(f.toLowerCase()))) {
        continue;
      }
      result[key] = value;
    }
    return result;
  }
}
