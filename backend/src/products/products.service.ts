import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InventoryMovementType, Prisma } from '@prisma/client';
import { readDatasetPage, type DatasetQuery } from '../common/dto/dataset-page.js';
import { AuditService } from '../audit/audit.service.js';
import { buildPaginatedResponse } from '../common/dto/pagination.dto.js';
import { slugify } from '../common/utils/slug.js';
import { PricingService } from '../pricing/pricing.service.js';
import { deferBusinessCommit, PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';
import { sanitizeProductDescription } from './utils/product-description.js';
import type { CreateProductDto } from './dto/create-product.dto.js';
import type { ProductQueryDto } from './dto/product-query.dto.js';
import type { UpdateProductDto } from './dto/update-product.dto.js';

const ALLOWED_SORT = new Set([
  'name',
  'createdAt',
  'retailPrice',
  'businessPrice',
]);

const IMAGE_VARIANTS = ['thumb', 'medium', 'large'] as const;

const PRODUCT_LIST_INCLUDE = {
  inventory: true,
  brand: true,
  category: true,
  images: {
    orderBy: [{ isMain: 'desc' as const }, { sortOrder: 'asc' as const }],
    take: 1,
  },
};

@Injectable()
export class ProductsService {
  private readonly logger = new Logger(ProductsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async create(dto: CreateProductDto, actorId: string, showCost = false) {
    const slug = dto.slug ? slugify(dto.slug) : slugify(dto.name);
    await this.ensureUniqueSlug(slug);
    const sku = dto.sku?.trim() ? dto.sku.trim() : await this.nextSku();
    await this.ensureUniqueSku(sku);
    if (dto.brandId) await this.ensureBrand(dto.brandId);
    if (dto.categoryId) await this.ensureCategory(dto.categoryId);

    const { retail, business } = this.pricing.validatePrices(
      dto.retailPrice,
      dto.businessPrice,
    );
    const currency = (
      dto.currency ?? this.config.getOrThrow<string>('defaultCurrency')
    ).toUpperCase();
    const initialQty = dto.initialQuantity ?? 0;
    if (initialQty < 0) {
      throw new BadRequestException('Initial quantity cannot be negative');
    }

    const product = await this.prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: {
          name: dto.name,
          slug,
          description: dto.description
            ? sanitizeProductDescription(dto.description)
            : null,
          sku,
          barcode: dto.barcode ?? null,
          brandId: dto.brandId ?? null,
          categoryId: dto.categoryId ?? null,
          retailPrice: retail.toFixed(2),
          businessPrice: business.toFixed(2),
          purchasePrice: dto.purchasePrice ?? null,
          currency,
          unit: dto.unit ?? 'pcs',
          weightGrams: dto.weightGrams ?? null,
          createdById: actorId,
          updatedById: actorId,
          inventory: {
            create: { quantity: initialQty },
          },
        },
        omit: { purchasePrice: !showCost },
        include: PRODUCT_LIST_INCLUDE,
      });

      if (initialQty > 0) {
        await tx.inventoryMovement.create({
          data: {
            productId: created.id,
            type: InventoryMovementType.INBOUND,
            quantityChange: initialQty,
            quantityBefore: 0,
            quantityAfter: initialQty,
            reason: 'Initial stock on product creation',
            createdById: actorId,
          },
        });
      }

      return created;
    });

    await this.audit.log({
      userId: actorId,
      action: 'product.create',
      entityType: 'Product',
      entityId: product.id,
      metadata: {
        sku: product.sku,
        retailPrice: product.retailPrice.toString(),
        businessPrice: product.businessPrice.toString(),
      },
    });

    return this.withMainImage(product);
  }

  async findAll(query: ProductQueryDto, showCost = false) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where: Prisma.ProductWhereInput = {};

    if (query.categoryId) {
      const categories = await this.prisma.category.findMany({
        select: { id: true, parentId: true },
      });
      const ids = new Set([query.categoryId]);
      let frontier = [query.categoryId];
      while (frontier.length) {
        const children = categories.filter(
          (category) =>
            category.parentId &&
            frontier.includes(category.parentId) &&
            !ids.has(category.id),
        );
        frontier = children.map((category) => category.id);
        for (const child of children) ids.add(child.id);
      }
      where.categoryId = { in: [...ids] };
    }
    if (query.brandId) where.brandId = query.brandId;
    if (typeof query.isActive === 'boolean') where.isActive = query.isActive;
    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { sku: { contains: query.search, mode: 'insensitive' } },
        { barcode: { contains: query.search, mode: 'insensitive' } },
        {
          brand: {
            is: { name: { contains: query.search, mode: 'insensitive' } },
          },
        },
      ];
    }
    const inventoryFilter: Prisma.InventoryWhereInput = {};
    if (query.lowStock) {
      const configuredThreshold = await this.prisma.systemSetting.findUnique({
        where: { key: 'low_stock_threshold' },
        select: { value: true },
      });
      const parsedThreshold = Number(configuredThreshold?.value ?? 5);
      const threshold =
        Number.isInteger(parsedThreshold) && parsedThreshold >= 0
          ? parsedThreshold
          : 5;
      inventoryFilter.quantity = { lte: threshold };
    }
    if (typeof query.inStock === 'boolean') {
      inventoryFilter.quantity = query.inStock ? { gt: 0 } : { lte: 0 };
    }
    if (typeof query.minQuantity === 'number') {
      inventoryFilter.quantity = {
        ...(typeof inventoryFilter.quantity === 'object'
          ? inventoryFilter.quantity
          : {}),
        gte: query.minQuantity,
      };
    }
    if (Object.keys(inventoryFilter).length > 0) {
      where.inventory = inventoryFilter;
    }

    const sortBy = ALLOWED_SORT.has(query.sortBy ?? '')
      ? (query.sortBy as string)
      : 'createdAt';
    const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

    const [total, data] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [{ [sortBy]: sortOrder }, { id: 'asc' }],
        omit: { purchasePrice: !showCost },
        include: PRODUCT_LIST_INCLUDE,
      }),
    ]);

    return buildPaginatedResponse(
      data.map((p) => this.withMainImage(p)),
      total,
      page,
      limit,
    );
  }

  private aiProductFilter(query: ProductQueryDto & { skus?: string[]; includeInactive?: boolean }) {
    const where: Prisma.ProductWhereInput = query.includeInactive ? {} : { isActive: query.isActive ?? true };
    if (query.skus?.length) {
      where.sku = { in: query.skus, mode: 'insensitive' };
    } else if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { sku: { contains: query.search, mode: 'insensitive' } },
        {
          brand: {
            is: { name: { contains: query.search, mode: 'insensitive' } },
          },
        },
      ];
    }
    if (typeof query.inStock === 'boolean') {
      where.inventory = { quantity: query.inStock ? { gt: 0 } : { lte: 0 } };
    }
    return where;
  }

  async aggregateAiStock(query: ProductQueryDto & { skus?: string[]; includeInactive?: boolean }, threshold: number) {
    const where = this.aiProductFilter(query);
    const matchingStock = (maximum: number): Prisma.ProductWhereInput => ({
      AND: [where, { inventory: { quantity: { lte: maximum } } }],
    });
    const [products, outOfStock, atOrBelowThreshold, withoutInventoryRecord] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.count({ where: matchingStock(0) }),
      this.prisma.product.count({ where: matchingStock(threshold) }),
      this.prisma.product.count({ where: { AND: [where, { inventory: null }] } }),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { products, outOfStock, atOrBelowThreshold, threshold, withoutInventoryRecord, observedAt: new Date().toISOString() };
  }

  /** Read-only product query for AI tools. It deliberately excludes barcode
   * matching and retrieves only fields allowed by the AI data contract. */
  async findAiReadable(query: ProductQueryDto & { skus?: string[] } & { dataset?: DatasetQuery; includeInactive?: boolean }) {
    const page = query.page ?? 1;
    const limit = Math.min(query.limit ?? 20, 20);
    const where = this.aiProductFilter(query);
    const sortBy =
      query.sortBy === 'retailPrice' ||
      query.sortBy === 'businessPrice' ||
      query.sortBy === 'stockQuantity'
        ? query.sortBy
        : 'name';
    const sortOrder = query.sortOrder === 'desc' ? 'desc' : 'asc';
    const orderBy: Prisma.ProductOrderByWithRelationInput[] =
      sortBy === 'stockQuantity'
        ? [
            { inventory: { quantity: sortOrder as 'asc' | 'desc' } },
            { name: 'asc' as const },
            { id: 'asc' as const },
          ]
        : [
            { [sortBy]: sortOrder } as Prisma.ProductOrderByWithRelationInput,
            { id: 'asc' },
          ];
    const recordQuery = {
      where,
      orderBy,
      select: {
        id: true,
        sku: true,
        name: true,
        description: true,
        isActive: true,
        retailPrice: true,
        businessPrice: true,
        currency: true,
        brand: { select: { name: true } },
        category: { select: { name: true } },
        inventory: { select: { quantity: true } },
      },
    } satisfies Prisma.ProductFindManyArgs;
    if (query.dataset) {
      const result = await readDatasetPage(
        this.prisma,
        query.dataset,
        ['Product', 'Inventory', 'Category', 'Brand'],
        (tx) => tx.product.count({ where }),
        (tx, pagination) => tx.product.findMany({ ...recordQuery, ...pagination }),
      );
      return { ...result, ...buildPaginatedResponse(result.data, result.meta.total, page, query.dataset.limit) };
    }
    const [total, data] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({ ...recordQuery, skip: (page - 1) * limit, take: limit }),
    ]);
    return buildPaginatedResponse(data, total, page, limit);
  }

  async findAiReadableOne(id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        sku: true,
        name: true,
        description: true,
        isActive: true,
        retailPrice: true,
        businessPrice: true,
        currency: true,
        brand: { select: { name: true } },
        category: { select: { name: true } },
        inventory: { select: { quantity: true } },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async lookup(ids: string[]) {
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids } },
      include: PRODUCT_LIST_INCLUDE,
    });
    return products.map(product => this.withMainImage(product));
  }

  async findOne(id: string, showCost = false) {
    const product = await this.prisma.product.findUnique({
      omit: { purchasePrice: !showCost },
      where: { id },
      include: PRODUCT_LIST_INCLUDE,
    });
    if (!product) {
      throw new NotFoundException('Product not found');
    }
    return this.withMainImage(product);
  }

  async update(id: string, dto: UpdateProductDto, actorId: string, showCost = false) {
    const existing = await this.findOne(id, true);

    if (dto.sku && dto.sku !== existing.sku) {
      await this.ensureUniqueSku(dto.sku);
    }
    if (dto.brandId) await this.ensureBrand(dto.brandId);
    if (dto.categoryId) await this.ensureCategory(dto.categoryId);

    let slug: string | undefined;
    if (dto.slug) {
      slug = slugify(dto.slug);
      await this.ensureUniqueSlug(slug, id);
    } else if (dto.name) {
      slug = slugify(dto.name);
      await this.ensureUniqueSlug(slug, id);
    }

    let retailPrice: string | undefined;
    let businessPrice: string | undefined;
    const priceChanged =
      dto.retailPrice !== undefined || dto.businessPrice !== undefined;

    if (priceChanged) {
      const { retail, business } = this.pricing.validatePrices(
        dto.retailPrice ?? existing.retailPrice.toString(),
        dto.businessPrice ?? existing.businessPrice.toString(),
      );
      retailPrice = retail.toFixed(2);
      businessPrice = business.toFixed(2);
    }

    const normalizedValues: Record<string, unknown> = {
      name: dto.name,
      slug,
      description:
        dto.description === undefined || dto.description === null
          ? dto.description
          : sanitizeProductDescription(dto.description),
      sku: dto.sku,
      barcode: dto.barcode,
      brandId: dto.brandId,
      categoryId: dto.categoryId,
      retailPrice,
      businessPrice,
      purchasePrice: dto.purchasePrice,
      currency: dto.currency?.toUpperCase(),
      unit: dto.unit,
      weightGrams: dto.weightGrams,
    };
    const fieldKeys = new Set(
      Object.keys(dto).filter(
        (field) =>
          field !== 'inventoryQuantity' &&
          normalizedValues[field] !== undefined,
      ),
    );
    // A name change can also generate a new slug when the request omits one.
    if (slug !== undefined) fieldKeys.add('slug');
    const currentValues = existing as unknown as Record<string, unknown>;
    const changedFields = [...fieldKeys].filter((field) => {
      const before = currentValues[field];
      const after = normalizedValues[field];
      const canonical = (value: unknown) => {
        if (value == null) return null;
        if (field === 'retailPrice' || field === 'businessPrice' || field === 'purchasePrice') {
          const amount = Number(value);
          return Number.isFinite(amount) ? amount.toFixed(2) : String(value);
        }
        return String(value);
      };
      return canonical(before) !== canonical(after);
    });
    const inventoryChanged =
      dto.inventoryQuantity !== undefined &&
      dto.inventoryQuantity !== existing.inventory?.quantity;
    if (dto.inventoryQuantity !== undefined && !existing.inventory) {
      throw new NotFoundException('Inventory record not found for product');
    }
    if (!changedFields.length && !inventoryChanged) {
      return showCost ? existing : this.findOne(id);
    }

    const productData = Object.fromEntries(
      changedFields.map((field) => [field, normalizedValues[field]]),
    ) as Prisma.ProductUncheckedUpdateInput;
    const quantityAfter = dto.inventoryQuantity;
    const product = await this.prisma.$transaction(async (tx) => {
      if (changedFields.length) {
        await tx.product.update({
          where: { id },
          data: {
            ...productData,
            updatedById: actorId,
          } as Prisma.ProductUncheckedUpdateInput,
        });
      }

      if (inventoryChanged) {
        const quantityBefore = existing.inventory!.quantity;
        const quantityChange = quantityAfter! - quantityBefore;
        await tx.inventory.update({
          where: { productId: id },
          data: { quantity: quantityAfter! },
        });
        await tx.inventoryMovement.create({
          data: {
            productId: id,
            type:
              quantityChange > 0
                ? InventoryMovementType.INBOUND
                : InventoryMovementType.ADJUSTMENT,
            quantityChange,
            quantityBefore,
            quantityAfter: quantityAfter!,
            reason: 'Manual stock update from product editor',
            createdById: actorId,
          },
        });
      }
      return tx.product.findUniqueOrThrow({
        where: { id },
        omit: { purchasePrice: !showCost },
        include: PRODUCT_LIST_INCLUDE,
      });
    });

    const changedPrice =
      changedFields.includes('retailPrice') ||
      changedFields.includes('businessPrice');
    if (changedPrice) {
      await this.audit.log({
        userId: actorId,
        action: 'pricing.update',
        entityType: 'Product',
        entityId: id,
        metadata: {
          retailPrice: product.retailPrice.toString(),
          businessPrice: product.businessPrice.toString(),
          previousRetail: existing.retailPrice.toString(),
          previousBusiness: existing.businessPrice.toString(),
        },
      });
    }

    await this.audit.log({
      userId: actorId,
      action: 'product.update',
      entityType: 'Product',
      entityId: id,
      metadata: {
        name: product.name,
        changes: Object.fromEntries(
          [
            ...changedFields,
            ...(inventoryChanged ? ['inventoryQuantity'] : []),
          ].filter(field => field !== 'purchasePrice').map((field) => {
            const before =
              field === 'inventoryQuantity'
                ? existing.inventory?.quantity
                : field === 'brandId'
                  ? (existing.brand?.name ?? null)
                  : field === 'categoryId'
                    ? (existing.category?.name ?? null)
                    : (existing as unknown as Record<string, unknown>)[field];
            const after =
              field === 'inventoryQuantity'
                ? product.inventory?.quantity
                : field === 'brandId'
                  ? (product.brand?.name ?? null)
                  : field === 'categoryId'
                    ? (product.category?.name ?? null)
                    : (product as unknown as Record<string, unknown>)[field];
            return [field, { before: before ?? null, after: after ?? null }];
          }),
        ),
        fields: [
          ...changedFields,
          ...(inventoryChanged ? ['inventoryQuantity'] : []),
        ],
      },
    });

    return this.withMainImage(product);
  }

  async updateStatus(id: string, isActive: boolean, actorId: string) {
    await this.findOne(id);
    const product = await this.prisma.product.update({
      where: { id },
      data: { isActive, updatedById: actorId },
      include: PRODUCT_LIST_INCLUDE,
    });

    await this.audit.log({
      userId: actorId,
      action: isActive ? 'product.activate' : 'product.deactivate',
      entityType: 'Product',
      entityId: id,
      metadata: { isActive },
    });

    return this.withMainImage(product);
  }

  /**
   * Permanently delete a catalog product. Historical order lines retain their
   * snapshot fields (name, SKU, quantity and price) with a null product link.
   */
  async remove(id: string, actorId: string) {
    const product = await this.findOne(id);

    const orderItemCount = await this.prisma.orderItem.count({
      where: { productId: id },
    });

    const images = await this.prisma.productImage.findMany({
      where: { productId: id },
      select: { storageKey: true },
    });
    const storageKeys = images.flatMap((img) =>
      IMAGE_VARIANTS.flatMap((name) => [
        `${img.storageKey}_${name}.webp`,
        `${img.storageKey}_${name}.jpg`,
      ]),
    );

    await this.prisma.$transaction(async (tx) => {
      // Explicitly detach order history before deleting the product. OrderItem
      // keeps its name/SKU/price snapshots for receipts and audit history.
      await tx.orderItem.updateMany({
        where: { productId: id },
        data: { productId: null },
      });
      await tx.inventoryMovement.deleteMany({ where: { productId: id } });
      await tx.inventory.deleteMany({ where: { productId: id } });
      await tx.productImage.deleteMany({ where: { productId: id } });
      await tx.product.delete({ where: { id } });
    });

    if (storageKeys.length) {
      try {
        const cleanup = () => this.storage.deleteMany(storageKeys);
        if (!deferBusinessCommit(cleanup)) await cleanup();
      } catch (err) {
        this.logger.warn(
          `Product ${id} deleted but S3 cleanup failed: ${String(err)}`,
        );
      }
    }

    await this.audit.log({
      userId: actorId,
      action: 'product.delete',
      entityType: 'Product',
      entityId: id,
      metadata: {
        sku: product.sku,
        name: product.name,
        preservedOrderItems: orderItemCount,
      },
    });

    return { id, deleted: true };
  }

  private async ensureUniqueSlug(slug: string, excludeId?: string) {
    const existing = await this.prisma.product.findUnique({ where: { slug } });
    if (existing && existing.id !== excludeId) {
      throw new ConflictException('Product slug already exists');
    }
  }

  private async ensureUniqueSku(sku: string, excludeId?: string) {
    const existing = await this.prisma.product.findUnique({ where: { sku } });
    if (existing && existing.id !== excludeId) {
      throw new ConflictException('SKU already exists');
    }
  }

  /** Generates sequential SKUs: MKS-000001, MKS-000002, … */
  private async nextSku(): Promise<string> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const count = await this.prisma.product.count();
      const candidate = `MKS-${(count + 1 + attempt).toString().padStart(6, '0')}`;
      const exists = await this.prisma.product.findUnique({
        where: { sku: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    return `MKS-${Date.now().toString().slice(-8)}`;
  }

  private async ensureBrand(brandId: string) {
    const brand = await this.prisma.brand.findUnique({
      where: { id: brandId },
    });
    if (!brand) throw new BadRequestException('Brand not found');
  }

  private async ensureCategory(categoryId: string) {
    const category = await this.prisma.category.findUnique({
      where: { id: categoryId },
    });
    if (!category) throw new BadRequestException('Category not found');
  }

  /** Strip raw `images` and expose CDN `mainImage` for admin/list UIs. */
  private withMainImage<
    T extends {
      images?: Array<{
        id: string;
        storageKey: string;
        isMain: boolean;
        alt: string | null;
        sortOrder: number;
      }>;
    },
  >(product: T) {
    const { images, ...rest } = product;
    const main = images?.[0] ?? null;
    return {
      ...rest,
      mainImage: main ? this.toMainImagePreview(main) : null,
    };
  }

  private toMainImagePreview(image: {
    id: string;
    storageKey: string;
    isMain: boolean;
    alt: string | null;
    sortOrder: number;
  }) {
    const base = this.config.get<string>('cdnBaseUrl', '');
    const prefix = base ? `${base}/` : '/';
    const key = image.storageKey;
    return {
      id: image.id,
      isMain: image.isMain,
      alt: image.alt,
      sortOrder: image.sortOrder,
      urls: {
        thumb: {
          webp: `${prefix}${key}_thumb.webp`,
          jpeg: `${prefix}${key}_thumb.jpg`,
        },
        medium: {
          webp: `${prefix}${key}_medium.webp`,
          jpeg: `${prefix}${key}_medium.jpg`,
        },
        large: {
          webp: `${prefix}${key}_large.webp`,
          jpeg: `${prefix}${key}_large.jpg`,
        },
      },
    };
  }
}
