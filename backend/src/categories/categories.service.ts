import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { buildPaginatedResponse } from '../common/dto/pagination.dto.js';
import { PaginationQueryDto } from '../common/dto/pagination.dto.js';
import { slugify } from '../common/utils/slug.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CreateCategoryDto } from './dto/create-category.dto.js';
import type { UpdateCategoryDto } from './dto/update-category.dto.js';

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async create(dto: CreateCategoryDto) {
    const slug = dto.slug ? slugify(dto.slug) : slugify(dto.name);
    await this.ensureUniqueSlug(slug);
    if (dto.parentId) {
      await this.ensureParentExists(dto.parentId);
    }

    return this.prisma.category.create({
      data: {
        name: dto.name,
        slug,
        description: dto.description ?? null,
        parentId: dto.parentId ?? null,
        sortOrder: dto.sortOrder ?? 0,
        showInMenu: dto.showInMenu ?? true,
        showOnHome: dto.showOnHome ?? false,
        imageAlt: dto.imageAlt ?? null,
        seoTitle: dto.seoTitle ?? null,
        seoDescription: dto.seoDescription ?? null,
      },
    });
  }

  async findAll(query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const [total, data] = await this.prisma.$transaction([
      this.prisma.category.count(),
      this.prisma.category.findMany({
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          parent: { select: { id: true, name: true, slug: true } },
          children: { select: { id: true, name: true, slug: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
          _count: { select: { products: true, children: true } },
        },
      }),
    ]);
    return buildPaginatedResponse(data.map((category) => this.withImageUrls(category)), total, page, limit);
  }

  async findTree(options: { activeOnly?: boolean; menuOnly?: boolean; homeOnly?: boolean } = {}) {
    const rows = await this.prisma.category.findMany({
      where: {
        ...(options.activeOnly ? { isActive: true } : {}),
        ...(options.menuOnly ? { showInMenu: true } : {}),
        ...(options.homeOnly ? { showOnHome: true } : {}),
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: true, children: true } } },
    });
    const byParent = new Map<string | null, typeof rows>();
    for (const row of rows) {
      const siblings = byParent.get(row.parentId) ?? [];
      siblings.push(row);
      byParent.set(row.parentId, siblings);
    }
    const build = (parentId: string | null, visited: Set<string>): unknown[] =>
      (byParent.get(parentId) ?? []).filter((row) => !visited.has(row.id)).map((row) => {
        const nextVisited = new Set(visited).add(row.id);
        return {
          ...this.withImageUrls(row),
          children: build(row.id, nextVisited),
        };
      });
    return build(null, new Set());
  }

  async findOne(id: string) {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: {
        parent: true,
        children: true,
      },
    });
    if (!category) {
      throw new NotFoundException('Category not found');
    }
    return this.withImageUrls(category);
  }

  async update(id: string, dto: UpdateCategoryDto) {
    await this.findOne(id);

    if (dto.parentId !== undefined && dto.parentId !== null) {
      if (dto.parentId === id) {
        throw new BadRequestException('Category cannot be its own parent');
      }
      await this.ensureParentExists(dto.parentId);
      await this.ensureNoCycle(id, dto.parentId);
    }

    let slug: string | undefined;
    if (dto.slug) {
      slug = slugify(dto.slug);
      await this.ensureUniqueSlug(slug, id);
    } else if (dto.name) {
      slug = slugify(dto.name);
      await this.ensureUniqueSlug(slug, id);
    }

    const updated = await this.prisma.category.update({
      where: { id },
      data: {
        name: dto.name,
        slug,
        description: dto.description,
        parentId: dto.parentId,
        sortOrder: dto.sortOrder,
        showInMenu: dto.showInMenu,
        showOnHome: dto.showOnHome,
        imageAlt: dto.imageAlt,
        seoTitle: dto.seoTitle,
        seoDescription: dto.seoDescription,
      },
    });
    return this.withImageUrls(updated);
  }

  async updateStatus(id: string, isActive: boolean) {
    await this.findOne(id);
    return this.prisma.category.update({
      where: { id },
      data: { isActive },
    });
  }

  async remove(id: string) {
    await this.findOne(id);

    const [productCount, childCount] = await Promise.all([
      this.prisma.product.count({ where: { categoryId: id } }),
      this.prisma.category.count({ where: { parentId: id } }),
    ]);
    if (productCount > 0) {
      throw new ConflictException(
        'Cannot delete category that still has products. Reassign or deactivate instead.',
      );
    }
    if (childCount > 0) {
      throw new ConflictException(
        'Cannot delete category that still has child categories. Move or delete children first.',
      );
    }

    await this.prisma.category.delete({ where: { id } });
    return { id, deleted: true };
  }

  private async ensureUniqueSlug(slug: string, excludeId?: string) {
    const existing = await this.prisma.category.findUnique({ where: { slug } });
    if (existing && existing.id !== excludeId) {
      throw new ConflictException('Category slug already exists');
    }
  }

  withImageUrls<T extends { coverImageKey?: string | null }>(category: T) {
    const base = this.config.get<string>('cdnBaseUrl', '').replace(/\/$/, '');
    const url = (key?: string | null) => key ? `${base}/${key}` : null;
    return { ...category, coverImageUrl: url(category.coverImageKey) };
  }

  private async ensureParentExists(parentId: string) {
    const parent = await this.prisma.category.findUnique({
      where: { id: parentId },
    });
    if (!parent) {
      throw new BadRequestException('Parent category not found');
    }
  }

  private async ensureNoCycle(categoryId: string, newParentId: string) {
    let currentId: string | null = newParentId;
    const visited = new Set<string>();
    while (currentId) {
      if (currentId === categoryId) {
        throw new BadRequestException('Category hierarchy cycle detected');
      }
      if (visited.has(currentId)) break;
      visited.add(currentId);
      const parent: { parentId: string | null } | null =
        await this.prisma.category.findUnique({
          where: { id: currentId },
          select: { parentId: true },
        });
      currentId = parent?.parentId ?? null;
    }
  }
}
