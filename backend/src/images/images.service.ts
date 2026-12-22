import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { deferBusinessCommit, PrismaService } from '../prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import { StorageService } from '../storage/storage.service.js';
import type {
  ProductImageResponse,
  UploadImageResult,
} from './dto/product-image-response.dto.js';
import type { UpdateProductImageDto } from './dto/update-product-image.dto.js';
import { ImageProcessorService } from './image-processor.service.js';
import {
  PRODUCT_SKU_PROVIDER,
  type ProductSkuProvider,
} from './product-sku.provider.js';

const MAX_FILES = 10;
const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const VARIANT_NAMES = ['thumb', 'medium', 'large'] as const;

@Injectable()
export class ImagesService {
  private readonly logger = new Logger(ImagesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly processor: ImageProcessorService,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    @Inject(PRODUCT_SKU_PROVIDER)
    private readonly skuProvider: ProductSkuProvider,
  ) {}

  async list(productId: string): Promise<ProductImageResponse[]> {
    await this.assertProductExists(productId);
    const rows = await this.prisma.productImage.findMany({
      where: { productId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map((row) => this.toResponse(row));
  }

  async uploadMany(
    productId: string,
    files: Express.Multer.File[],
    actorId: string,
  ): Promise<UploadImageResult[]> {
    await this.assertProductExists(productId);

    if (!files?.length) {
      throw new BadRequestException('At least one file is required');
    }
    if (files.length > MAX_FILES) {
      throw new BadRequestException(`Maximum ${MAX_FILES} files per request`);
    }

    const skuRaw = await this.skuProvider.getSkuByProductId(productId);
    if (!skuRaw) {
      throw new NotFoundException('Product SKU not found');
    }
    const sku = this.sanitizeSku(skuRaw);

    const results: UploadImageResult[] = [];

    // Process sequentially to keep memory bounded; variants run in parallel inside processor.
    for (const file of files) {
      results.push(await this.uploadOne(productId, sku, file));
    }

    const createdFiles = results
      .filter((result) => result.status === 'created')
      .map((result) => result.filename);
    if (createdFiles.length) {
      await this.logImageEvent(productId, actorId, 'product.image.add', {
        imageCount: createdFiles.length,
        files: createdFiles,
      });
    }

    return results;
  }

  async update(
    productId: string,
    imageId: string,
    dto: UpdateProductImageDto,
    actorId: string,
  ): Promise<ProductImageResponse> {
    const image = await this.findOwned(productId, imageId);

    const updated = await this.prisma.$transaction(async (tx) => {
      if (dto.isMain === true) {
        await tx.productImage.updateMany({
          where: { productId, isMain: true },
          data: { isMain: false },
        });
      }

      await tx.productImage.update({
        where: { id: image.id },
        data: {
          alt: dto.alt === undefined ? undefined : dto.alt,
          sortOrder: dto.sortOrder,
          isMain: dto.isMain === true ? true : dto.isMain === false ? false : undefined,
        },
      });

      return tx.productImage.findFirst({
        where: { id: image.id, productId, ...(dto.isMain === true ? { isMain: true } : {}) },
      });
    });

    if (!updated) {
      throw new BadRequestException('The product photo update was not persisted');
    }

    const mainChanged = dto.isMain !== undefined && dto.isMain !== image.isMain;
    const altChanged = dto.alt !== undefined && dto.alt !== image.alt;
    if (mainChanged || altChanged) {
      await this.logImageEvent(
        productId,
        actorId,
        mainChanged ? 'product.image.main' : 'product.image.update',
        {
          imageId,
          alt: updated.alt,
          isMain: updated.isMain,
        },
      );
    }

    // Ensure at least one main remains.
    if (dto.isMain === false && image.isMain) {
      await this.promoteFirstMain(productId);
      const refreshed = await this.findOwned(productId, imageId);
      return this.toResponse(refreshed);
    }

    return this.toResponse(updated);
  }

  async reorder(productId: string, ids: string[], actorId: string): Promise<ProductImageResponse[]> {
    await this.assertProductExists(productId);

    const existing = await this.prisma.productImage.findMany({
      where: { productId },
      select: { id: true, sortOrder: true },
    });
    const existingIds = new Set(existing.map((e) => e.id));

    if (ids.length !== existingIds.size || ids.some((id) => !existingIds.has(id))) {
      throw new BadRequestException(
        'Reorder ids must match all images of this product exactly',
      );
    }

    const currentOrder = [...existing].sort((a, b) => a.sortOrder - b.sortOrder).map((image) => image.id);
    const orderChanged = ids.some((id, index) => id !== currentOrder[index]);

    await this.prisma.$transaction(
      ids.map((id, index) =>
        this.prisma.productImage.update({
          where: { id },
          data: { sortOrder: index },
        }),
      ),
    );

    if (orderChanged) {
      await this.logImageEvent(productId, actorId, 'product.image.reorder', {
        imageCount: ids.length,
      });
    }

    return this.list(productId);
  }

  async remove(productId: string, imageId: string, actorId: string): Promise<void> {
    const image = await this.findOwned(productId, imageId);
    const keys = this.variantKeys(image.storageKey);

    await this.prisma.$transaction(async (tx) => {
      await tx.productImage.delete({ where: { id: image.id } });

      if (image.isMain) {
        const next = await tx.productImage.findFirst({
          where: { productId },
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
        if (next) {
          await tx.productImage.update({
            where: { id: next.id },
            data: { isMain: true },
          });
        }
      }
    });

    await this.logImageEvent(productId, actorId, 'product.image.delete', {
      imageId,
      alt: image.alt,
      wasMain: image.isMain,
    });

    try {
      const cleanup = () => this.storage.deleteMany(keys);
      if (!deferBusinessCommit(cleanup)) await cleanup();
    } catch (err) {
      this.logger.error(
        `DB record deleted but S3 cleanup failed for ${image.storageKey}`,
      );
      throw err;
    }
  }

  private async logImageEvent(
    productId: string,
    actorId: string,
    action: string,
    metadata: Record<string, unknown>,
  ) {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { name: true },
    });
    await this.audit.log({
      userId: actorId,
      action,
      entityType: 'Product',
      entityId: productId,
      metadata: { name: product?.name ?? 'Product', ...metadata },
    });
  }

  private async uploadOne(
    productId: string,
    sku: string,
    file: Express.Multer.File,
  ): Promise<UploadImageResult> {
    const filename = file.originalname || 'upload';

    try {
      this.validateFile(file);

      const hash = this.processor.computeHash(file.buffer);
      const existing = await this.prisma.productImage.findUnique({
        where: { productId_hash: { productId, hash } },
      });
      if (existing) {
        return {
          status: 'duplicate',
          filename,
          image: this.toResponse(existing),
        };
      }

      const processed = await this.processor.process(file.buffer);
      // Drop original buffer reference as soon as variants exist.
      (file as { buffer?: Buffer }).buffer = undefined as unknown as Buffer;

      const uuid = randomUUID();
      const storageKey = `products/${sku}/${uuid}`;
      const uploadedKeys: string[] = [];

      try {
        for (const variant of processed.variants) {
          const webpKey = `${storageKey}_${variant.name}.webp`;
          const jpegKey = `${storageKey}_${variant.name}.jpg`;
          await this.storage.put({
            key: webpKey,
            body: variant.webp,
            contentType: 'image/webp',
          });
          uploadedKeys.push(webpKey);
          await this.storage.put({
            key: jpegKey,
            body: variant.jpeg,
            contentType: 'image/jpeg',
          });
          uploadedKeys.push(jpegKey);
        }

        const imageCount = await this.prisma.productImage.count({
          where: { productId },
        });
        const maxSort = await this.prisma.productImage.aggregate({
          where: { productId },
          _max: { sortOrder: true },
        });
        const sortOrder = (maxSort._max.sortOrder ?? -1) + 1;
        const isMain = imageCount === 0;

        const created = await this.prisma.$transaction(async (tx) => {
          if (isMain) {
            await tx.productImage.updateMany({
              where: { productId, isMain: true },
              data: { isMain: false },
            });
          }

          return tx.productImage.create({
            data: {
              productId,
              storageKey,
              sortOrder,
              isMain,
              alt: null,
              width: processed.largeWidth,
              height: processed.largeHeight,
              sizeBytes: processed.largeWebpSize,
              hash: processed.hash,
            },
          });
        });

        return {
          status: 'created',
          filename,
          image: this.toResponse(created),
        };
      } catch (err) {
        await this.safeDeleteKeys(uploadedKeys);

        if (
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002'
        ) {
          const dup = await this.prisma.productImage.findUnique({
            where: { productId_hash: { productId, hash: processed.hash } },
          });
          if (dup) {
            return {
              status: 'duplicate',
              filename,
              image: this.toResponse(dup),
            };
          }
        }

        throw err;
      }
    } catch (err) {
      const message = err instanceof BadRequestException ? err.message : 'Failed to process image';
      this.logger.warn({ event: 'image_upload_failed', category: err instanceof Error ? err.name : 'Unknown' });
      return { status: 'failed', filename, error: message };
    }
  }

  private validateFile(file: Express.Multer.File): void {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Empty file');
    }
    if (file.size > MAX_BYTES || file.buffer.byteLength > MAX_BYTES) {
      throw new BadRequestException('File exceeds 20 MB limit');
    }
    if (!ALLOWED_MIME.has(file.mimetype)) {
      throw new BadRequestException(
        'Declared mime type must be image/jpeg, image/png or image/webp',
      );
    }
  }

  private sanitizeSku(sku: string): string {
    const sanitized = sku
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '');
    if (!sanitized) {
      throw new BadRequestException('Product SKU is invalid for storage keys');
    }
    return sanitized;
  }

  private variantKeys(storageKey: string): string[] {
    const keys: string[] = [];
    for (const name of VARIANT_NAMES) {
      keys.push(`${storageKey}_${name}.webp`, `${storageKey}_${name}.jpg`);
    }
    return keys;
  }

  private cdnUrl(key: string): string {
    const base = this.config.get<string>('cdnBaseUrl', '');
    if (!base) {
      return `/${key}`;
    }
    return `${base}/${key}`;
  }

  private toResponse(row: {
    id: string;
    productId: string;
    storageKey: string;
    sortOrder: number;
    isMain: boolean;
    alt: string | null;
    width: number;
    height: number;
    sizeBytes: number;
    hash: string;
    createdAt: Date;
  }): ProductImageResponse {
    const urls = {
      thumb: {
        webp: this.cdnUrl(`${row.storageKey}_thumb.webp`),
        jpeg: this.cdnUrl(`${row.storageKey}_thumb.jpg`),
      },
      medium: {
        webp: this.cdnUrl(`${row.storageKey}_medium.webp`),
        jpeg: this.cdnUrl(`${row.storageKey}_medium.jpg`),
      },
      large: {
        webp: this.cdnUrl(`${row.storageKey}_large.webp`),
        jpeg: this.cdnUrl(`${row.storageKey}_large.jpg`),
      },
    };

    return {
      id: row.id,
      productId: row.productId,
      storageKey: row.storageKey,
      sortOrder: row.sortOrder,
      isMain: row.isMain,
      alt: row.alt,
      width: row.width,
      height: row.height,
      sizeBytes: row.sizeBytes,
      hash: row.hash,
      createdAt: row.createdAt,
      urls,
    };
  }

  private async findOwned(productId: string, imageId: string) {
    const image = await this.prisma.productImage.findFirst({
      where: { id: imageId, productId },
    });
    if (!image) {
      throw new NotFoundException('Product image not found');
    }
    return image;
  }

  private async assertProductExists(productId: string) {
    const sku = await this.skuProvider.getSkuByProductId(productId);
    if (!sku) {
      throw new NotFoundException('Product not found');
    }
  }

  private async promoteFirstMain(productId: string) {
    await this.prisma.$transaction(async (tx) => {
      const hasMain = await tx.productImage.findFirst({
        where: { productId, isMain: true },
      });
      if (hasMain) return;

      const first = await tx.productImage.findFirst({
        where: { productId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
      if (first) {
        await tx.productImage.update({
          where: { id: first.id },
          data: { isMain: true },
        });
      }
    });
  }

  private async safeDeleteKeys(keys: string[]) {
    if (!keys.length) return;
    try {
      await this.storage.deleteMany(keys);
    } catch {
      this.logger.error(`Failed to roll back ${keys.length} uploaded objects`);
    }
  }
}
