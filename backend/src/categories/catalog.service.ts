import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { buildPaginatedResponse } from '../common/dto/pagination.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { sanitizeProductDescription } from '../products/utils/product-description.js';
import type { CreateProductReviewDto } from './dto/create-product-review.dto.js';

const IMAGE_VARIANTS = ['thumb', 'medium', 'large'] as const;
const CATEGORY_ICON_KEYS: Record<string, string> = {
  tobacco: 'tobacco', hookahs: 'hookahs', charcoal: 'charcoal', accessories: 'accessories',
  bowls: 'bowls', merch: 'merch', 'e-cigarettes': 'e-cigarettes',
  'oral-tobacco': 'oral-tobacco', tea: 'tea', 'electronic-hookahs': 'electronic-hookahs',
};
const SEARCH_SYNONYMS = [
  ['tobacco', 'tabacco', 'tabak', 'табак', 'табако'],
  ['hookah', 'hookahs', 'shisha', 'кальян', 'кальяны'],
  ['charcoal', 'coal', 'уголь'],
  ['bowl', 'bowls', 'чаша', 'чаши'],
  ['accessory', 'accessories', 'аксессуар', 'аксессуары'],
  ['tea', 'чай'],
];

function normalizeSearch(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function editDistance(left: string, right: string) {
  if (Math.abs(left.length - right.length) > 1) return 2;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    const current = [row];
    for (let column = 1; column <= right.length; column++) {
      current[column] = Math.min(current[column - 1]! + 1, previous[column]! + 1, previous[column - 1]! + (left[row - 1] === right[column - 1] ? 0 : 1));
    }
    previous = current;
  }
  return previous[right.length]!;
}

function searchVariants(token: string, vocabulary: string[] = []) {
  const variants = new Set([token]);
  for (const group of SEARCH_SYNONYMS) {
    if (group.includes(token)) group.forEach((item) => variants.add(item));
  }
  if (token.length >= 5) {
    for (const word of vocabulary) {
      if (word.length >= 5 && editDistance(token, word) <= 1) variants.add(word);
    }
  }
  return [...variants];
}

function fuzzyTextMatch(query: string, target: string, vocabulary: string[] = []) {
  const tokens = normalizeSearch(query).split(' ').filter(Boolean);
  const words = normalizeSearch(target).split(' ').filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => {
    const variants = searchVariants(token, vocabulary);
    return words.some((word) => variants.some((variant) => word.includes(variant) || (variant.length >= 5 && editDistance(variant, word) <= 1)));
  });
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService) {}

  async categories(homeOnly = false) {
    const rows = await this.prisma.category.findMany({
      where: { isActive: true, showInMenu: true, ...(homeOnly ? { showOnHome: true } : {}) },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true, name: true, slug: true, description: true, parentId: true,
        coverImageKey: true, imageAlt: true, sortOrder: true,
        showOnHome: true, seoTitle: true, seoDescription: true,
        _count: { select: { products: true } },
      },
    });
    const childrenByParent = new Map<string | null, typeof rows>();
    for (const row of rows) {
      const group = childrenByParent.get(row.parentId) ?? [];
      group.push(row);
      childrenByParent.set(row.parentId, group);
    }
    const counts = await this.descendantProductCounts(rows);
    const brandGroups = await this.prisma.product.groupBy({
      by: ['categoryId', 'brandId'],
      where: { isActive: true, categoryId: { not: null }, brandId: { not: null } },
      _count: { _all: true },
    });
    const brandIds = [...new Set(brandGroups.map((group) => group.brandId).filter((id): id is string => Boolean(id)))];
    const brandRows = brandIds.length
      ? await this.prisma.brand.findMany({ where: { id: { in: brandIds }, isActive: true }, select: { id: true, name: true, slug: true } })
      : [];
    const brandById = new Map(brandRows.map((brand) => [brand.id, brand]));
    const categoryBrandGroups = new Map<string, Map<string, number>>();
    for (const group of brandGroups) {
      if (!group.categoryId || !group.brandId || !brandById.has(group.brandId)) continue;
      const list = categoryBrandGroups.get(group.categoryId) ?? new Map<string, number>();
      list.set(group.brandId, group._count._all);
      categoryBrandGroups.set(group.categoryId, list);
    }
    const categoryBrandOptions = (id: string) => {
      const descendantIds = this.collectDescendants(id, rows).map((row) => row.id);
      const countsByBrand = new Map<string, number>();
      for (const categoryId of [id, ...descendantIds]) {
        for (const [brandId, count] of categoryBrandGroups.get(categoryId) ?? []) {
          countsByBrand.set(brandId, (countsByBrand.get(brandId) ?? 0) + count);
        }
      }
      return [...countsByBrand.entries()]
        .map(([brandId, productCount]) => ({ ...brandById.get(brandId)!, productCount }))
        .sort((a, b) => a.name.localeCompare(b.name));
    };
    const build = (parentId: string | null, visited = new Set<string>()): unknown[] =>
      (childrenByParent.get(parentId) ?? []).filter((row) => !visited.has(row.id)).map((row) => ({
        ...this.withImageUrls(row),
        productCount: counts.get(row.id) ?? 0,
        brands: categoryBrandOptions(row.id),
        children: build(row.id, new Set(visited).add(row.id)),
      }));
    return build(null);
  }

  async search(query: string, limit = 8, business = false) {
    const term = query.trim().slice(0, 100);
    if (term.length < 2) return { data: [], meta: { total: 0 } };
    const take = Math.min(12, Math.max(1, limit));
    const categories = await this.prisma.category.findMany({ where: { isActive: true }, select: { id: true, name: true, slug: true, parentId: true } });
    const vocabulary = [...new Set(categories.flatMap((item) => [...normalizeSearch(item.name).split(' '), ...normalizeSearch(item.slug).split(' ')]))];
    const categoryMatches = categories.filter((category) => {
      const path: string[] = [category.name, category.slug];
      let parentId = category.parentId;
      while (parentId) {
        const parent = categories.find((item) => item.id === parentId);
        if (!parent) break;
        path.push(parent.name, parent.slug);
        parentId = parent.parentId;
      }
      return fuzzyTextMatch(term, path.join(' '), vocabulary);
    });
    const categoryIds = new Set<string>();
    for (const category of categoryMatches) {
      categoryIds.add(category.id);
      this.collectDescendants(category.id, categories).forEach((child) => categoryIds.add(child.id));
    }
    const tokens = normalizeSearch(term).split(' ').filter(Boolean);
    const where: Prisma.ProductWhereInput = {
      isActive: true,
      OR: [
        ...(categoryIds.size ? [{ categoryId: { in: [...categoryIds] } } satisfies Prisma.ProductWhereInput] : []),
        { AND: tokens.map((token) => ({ OR: searchVariants(token, vocabulary).flatMap((variant) => [
          { name: { contains: variant, mode: 'insensitive' as const } },
          { sku: { contains: variant, mode: 'insensitive' as const } },
          { brand: { name: { contains: variant, mode: 'insensitive' as const }, isActive: true } },
          { category: { name: { contains: variant, mode: 'insensitive' as const }, isActive: true } },
        ]) })) },
      ],
    };
    const [total, products] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where,
        take,
        orderBy: [{ createdAt: 'desc' }, { name: 'asc' }],
        select: {
          id: true, name: true, slug: true, description: true, sku: true,
          businessPrice: true, currency: true, unit: true, weightGrams: true,
          brand: { select: { id: true, name: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          inventory: { select: { quantity: true } },
          images: {
            orderBy: [{ isMain: 'desc' }, { sortOrder: 'asc' }], take: 1,
            select: { storageKey: true, alt: true, width: true, height: true },
          },
        },
      }),
    ]);
    const data = products.map((product) => {
      const { businessPrice, ...safeProduct } = product;
      return {
        ...safeProduct,
        price: business ? businessPrice.toString() : null,
        priceType: business ? 'business' : null,
        stockStatus: (product.inventory?.quantity ?? 0) > 0 ? 'in_stock' : 'out_of_stock',
        image: product.images[0] ? {
          src: this.imageUrl(product.images[0].storageKey, 'medium', 'webp'),
          alt: product.images[0].alt ?? product.name,
          width: product.images[0].width,
          height: product.images[0].height,
        } : null,
      };
    });
    return { data, meta: { total } };
  }

  async category(slug: string, business = false) {
    const category = await this.prisma.category.findFirst({
      where: { slug, isActive: true },
      select: {
        id: true, name: true, slug: true, description: true, parentId: true,
        coverImageKey: true, imageAlt: true,
        seoTitle: true, seoDescription: true,
      },
    });
    if (!category) throw new NotFoundException('Category not found');
    const all = await this.prisma.category.findMany({
      where: { isActive: true },
      select: { id: true, name: true, slug: true, parentId: true, coverImageKey: true, imageAlt: true, sortOrder: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    const descendants = this.collectDescendants(category.id, all);
    const categoryIds = [category.id, ...descendants.map((item) => item.id)];
    const [productCount, brandCounts, priceRange] = await Promise.all([
      this.prisma.product.count({ where: { isActive: true, categoryId: { in: categoryIds } } }),
      this.prisma.product.groupBy({
        by: ['brandId'],
        where: { isActive: true, categoryId: { in: categoryIds }, brandId: { not: null } },
        _count: { _all: true },
      }),
      this.prisma.product.aggregate({
        where: { isActive: true, categoryId: { in: categoryIds } },
        _min: { businessPrice: true },
        _max: { businessPrice: true },
      }),
    ]);
    const brandIds = brandCounts.map((item) => item.brandId).filter((id): id is string => Boolean(id));
    const brands = brandIds.length
      ? await this.prisma.brand.findMany({ where: { id: { in: brandIds }, isActive: true }, select: { id: true, name: true, slug: true } })
      : [];
    const countByBrand = new Map(brandCounts.map((item) => [item.brandId, item._count._all]));
    const ancestors: typeof all = [];
    let parentId = category.parentId;
    while (parentId) {
      const parent = all.find((item) => item.id === parentId);
      if (!parent) break;
      ancestors.unshift(parent);
      parentId = parent.parentId;
    }
    const children = all
      .filter((item) => item.parentId === category.id)
      .map((item) => ({ ...this.withImageUrls(item), productCount: 0 }));
    const descendantCounts = await this.descendantProductCounts(all);
    const childCountMap = children.map((child) => ({
      id: child.id,
      count: descendantCounts.get(child.id) ?? 0,
    }));
    const childCountById = new Map(childCountMap.map((item) => [item.id, item.count]));
    return {
      category: this.withImageUrls(category),
      breadcrumbs: [...ancestors, { id: category.id, name: category.name, slug: category.slug }],
      children: children.map((child) => ({ ...child, productCount: childCountById.get(child.id) ?? 0 })),
      productCount,
      priceRange: {
        min: business ? priceRange._min.businessPrice?.toString() ?? null : null,
        max: business ? priceRange._max.businessPrice?.toString() ?? null : null,
      },
      brands: brands
        .map((brand) => ({ ...brand, productCount: countByBrand.get(brand.id) ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async product(slug: string, business = false) {
    const product = await this.prisma.product.findFirst({
      where: {
        isActive: true,
        OR: [
          { slug },
          ...(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug) ? [{ id: slug }] : []),
        ],
      },
      select: {
        id: true, name: true, slug: true, description: true, sku: true,
        businessPrice: true, currency: true, unit: true, weightGrams: true,
        brand: { select: { id: true, name: true, slug: true } },
        category: { select: { id: true, name: true, slug: true, parentId: true } },
        inventory: { select: { quantity: true } },
        images: {
          orderBy: [{ isMain: 'desc' }, { sortOrder: 'asc' }],
          select: { storageKey: true, alt: true, width: true, height: true },
        },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    const categoryRows = product.category
      ? await this.prisma.category.findMany({ select: { id: true, slug: true, parentId: true } })
      : [];
    const categorySlugs: string[] = [];
    let categoryId = product.category?.id;
    const seenCategories = new Set<string>();
    while (categoryId && !seenCategories.has(categoryId)) {
      seenCategories.add(categoryId);
      const category = categoryRows.find((row) => row.id === categoryId);
      if (!category) break;
      categorySlugs.push(category.slug);
      categoryId = category.parentId ?? undefined;
    }
    const { businessPrice, ...safeProduct } = product;
    return {
      ...safeProduct,
      description: product.description ? sanitizeProductDescription(product.description) : null,
      categorySlugs,
      price: business ? businessPrice.toString() : null,
      priceType: business ? 'business' : null,
      stockStatus: (product.inventory?.quantity ?? 0) > 0 ? 'in_stock' : 'out_of_stock',
      image: product.images[0] ? {
        src: this.imageUrl(product.images[0].storageKey, 'large', 'webp'),
        alt: product.images[0].alt ?? product.name,
        width: product.images[0].width,
        height: product.images[0].height,
      } : null,
    };
  }

  async productReviews(slug: string) {
    const product = await this.prisma.product.findFirst({ where: { slug, isActive: true }, select: { id: true } });
    if (!product) throw new NotFoundException('Product not found');
    const reviews = await this.prisma.productReview.findMany({
      where: { productId: product.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, rating: true, title: true, body: true, createdAt: true,
        client: { select: { companyName: true, name: true } },
      },
    });
    const total = reviews.length;
    return {
      total,
      averageRating: total ? Math.round((reviews.reduce((sum, review) => sum + review.rating, 0) / total) * 10) / 10 : null,
      reviews: reviews.map(({ client, ...review }) => ({
        ...review,
        authorName: client.companyName || client.name,
      })),
    };
  }

  async createProductReview(slug: string, clientId: string, dto: CreateProductReviewDto) {
    const product = await this.prisma.product.findFirst({ where: { slug, isActive: true }, select: { id: true } });
    if (!product) throw new NotFoundException('Product not found');
    return this.prisma.productReview.upsert({
      where: { productId_clientId: { productId: product.id, clientId } },
      create: { productId: product.id, clientId, rating: dto.rating, title: dto.title?.trim() || null, body: dto.body.trim() },
      update: { rating: dto.rating, title: dto.title?.trim() || null, body: dto.body.trim() },
      select: { id: true, rating: true, title: true, body: true, createdAt: true, updatedAt: true },
    });
  }

  async products(
    slug: string,
    query: { page?: number; limit?: number; brand?: string; sort?: string; minPrice?: number; maxPrice?: number; inStock?: boolean; availability?: string; search?: string },
    business = false,
  ) {
    const category = await this.prisma.category.findFirst({ where: { slug, isActive: true }, select: { id: true } });
    if (!category) throw new NotFoundException('Category not found');
    const all = await this.prisma.category.findMany({ where: { isActive: true }, select: { id: true, parentId: true } });
    const categoryIds = [category.id, ...this.collectDescendants(category.id, all).map((item) => item.id)];
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(60, Math.max(1, query.limit ?? 24));
    const stockFilters = [...new Set((query.availability ?? '').split(',').map((value) => value.trim()).filter(Boolean))];
    const stockOr: Prisma.ProductWhereInput[] = [];
    for (const status of stockFilters) {
      if (status === 'low_stock') stockOr.push({ inventory: { quantity: { gt: 0, lte: 5 } } });
      if (status === 'in_stock') stockOr.push({ inventory: { quantity: { gt: 0 } } });
      if (status === 'out_of_stock') stockOr.push({ inventory: { quantity: { lte: 0 } } });
    }
    if (query.inStock && !stockFilters.length) stockOr.push({ inventory: { quantity: { gt: 0 } } });
    const searchTerm = query.search?.trim();
    const where: Prisma.ProductWhereInput = {
      isActive: true,
      categoryId: { in: categoryIds },
      ...(query.brand ? { brand: { slug: { in: query.brand.split(',').map((value) => value.trim()).filter(Boolean) }, isActive: true } } : {}),
      ...(stockOr.length || searchTerm ? {
        AND: [
          ...(stockOr.length ? [{ OR: stockOr }] : []),
          ...(searchTerm ? [{ OR: [
            { name: { contains: searchTerm, mode: 'insensitive' as const } },
            { sku: { contains: searchTerm, mode: 'insensitive' as const } },
            { barcode: { contains: searchTerm, mode: 'insensitive' as const } },
            { brand: { name: { contains: searchTerm, mode: 'insensitive' as const } } },
          ] }] : []),
        ],
      } : {}),
      ...(business && (query.minPrice !== undefined || query.maxPrice !== undefined)
        ? { businessPrice: { ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}), ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}) } }
        : {}),
    };
    const sortMap: Record<string, Prisma.ProductOrderByWithRelationInput> = {
      featured: { createdAt: 'desc' },
      newest: { createdAt: 'desc' },
      'price-asc': { businessPrice: 'asc' },
      'price-desc': { businessPrice: 'desc' },
      'title-asc': { name: 'asc' },
    };
    const [total, products] = await this.prisma.$transaction([
      this.prisma.product.count({ where }),
      this.prisma.product.findMany({
        where, skip: (page - 1) * limit, take: limit,
        orderBy: business ? (sortMap[query.sort ?? 'featured'] ?? sortMap.featured) : sortMap.featured,
        select: {
          id: true, name: true, slug: true, description: true, sku: true,
          businessPrice: true, currency: true, unit: true, weightGrams: true,
          brand: { select: { id: true, name: true, slug: true } },
          category: { select: { id: true, name: true, slug: true } },
          inventory: { select: { quantity: true } },
          images: {
            orderBy: [{ isMain: 'desc' }, { sortOrder: 'asc' }], take: 1,
            select: { storageKey: true, alt: true, width: true, height: true },
          },
        },
      }),
    ]);
    const data = products.map((product) => {
      const { businessPrice, ...safeProduct } = product;
      return {
      ...safeProduct,
      price: business ? businessPrice.toString() : null,
      priceType: business ? 'business' : null,
      stockStatus: (product.inventory?.quantity ?? 0) > 0 ? 'in_stock' : 'out_of_stock',
      image: product.images[0] ? {
        src: this.imageUrl(product.images[0].storageKey, 'medium', 'webp'),
        alt: product.images[0].alt ?? product.name,
        width: product.images[0].width,
        height: product.images[0].height,
      } : null,
    };
    });
    return buildPaginatedResponse(data, total, page, limit);
  }

  private async descendantProductCounts(rows: Array<{ id: string; parentId: string | null }>) {
    const direct = await this.prisma.product.groupBy({
      by: ['categoryId'],
      where: { isActive: true, categoryId: { not: null } },
      _count: { _all: true },
    });
    const directMap = new Map(direct.map((entry) => [entry.categoryId, entry._count._all]));
    const result = new Map<string, number>();
    const children = new Map<string | null, typeof rows>();
    for (const row of rows) {
      const list = children.get(row.parentId) ?? [];
      list.push(row);
      children.set(row.parentId, list);
    }
    const total = (id: string, seen: Set<string>): number => {
      if (seen.has(id)) return 0;
      seen.add(id);
      return (directMap.get(id) ?? 0) + (children.get(id) ?? []).reduce((sum, child) => sum + total(child.id, seen), 0);
    };
    for (const row of rows) result.set(row.id, total(row.id, new Set()));
    return result;
  }

  private collectDescendants<T extends { id: string; parentId: string | null }>(id: string, rows: T[]): T[] {
    const result: T[] = [];
    const queue = [id];
    const seen = new Set(queue);
    while (queue.length) {
      const parentId = queue.shift()!;
      for (const child of rows.filter((row) => row.parentId === parentId)) {
        if (seen.has(child.id)) continue;
        seen.add(child.id);
        result.push(child);
        queue.push(child.id);
      }
    }
    return result;
  }

  private withImageUrls<T extends { coverImageKey?: string | null; slug?: string }>(row: T) {
    return {
      ...row,
      coverImageUrl: row.coverImageKey ? this.imageUrl(row.coverImageKey, 'medium', 'webp') : null,
      iconKey: row.slug ? CATEGORY_ICON_KEYS[row.slug] ?? null : null,
    };
  }

  private imageUrl(key: string, size: (typeof IMAGE_VARIANTS)[number], format: 'webp' | 'jpg') {
    const base = this.config.get<string>('cdnBaseUrl', '').replace(/\/$/, '');
    return `${base}/${key}_${size}.${format}`;
  }
}
