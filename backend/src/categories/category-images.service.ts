import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ImageProcessorService } from '../images/image-processor.service.js';
import { deferBusinessCommit, PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';

const VARIANTS = ['thumb', 'medium', 'large'] as const;
const MAX_BYTES = 20 * 1024 * 1024;

@Injectable()
export class CategoryImagesService {
  private readonly logger = new Logger(CategoryImagesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly processor: ImageProcessorService,
    private readonly config: ConfigService,
  ) {}

  async upload(categoryId: string, file?: Express.Multer.File) {
    if (!file?.buffer?.length) throw new BadRequestException('Image file is required');
    if (file.size > MAX_BYTES) throw new BadRequestException('Image must be 20 MB or smaller');
    const category = await this.prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) throw new NotFoundException('Category not found');

    const processed = await this.processor.process(file.buffer);
    const key = `categories/${categoryId}/cover/${randomUUID()}`;
    const uploaded: string[] = [];
    try {
      for (const variant of processed.variants) {
        for (const format of ['webp', 'jpg'] as const) {
          const suffix = `${key}_${variant.name}.${format}`;
          const body = format === 'webp' ? variant.webp : variant.jpeg;
          await this.storage.put({
            key: suffix,
            body,
            contentType: format === 'webp' ? 'image/webp' : 'image/jpeg',
          });
          uploaded.push(suffix);
        }
      }

    } catch (error) {
      await this.storage.deleteMany(uploaded).catch(() => {
        this.logger.warn(`Failed to clean up category upload ${key}`);
      });
      throw error;
    }

    const previous = category.coverImageKey;
    let updated;
    try {
      updated = await this.prisma.category.update({
        where: { id: categoryId },
        data: { coverImageKey: key },
      });
    } catch (error) {
      await this.storage.deleteMany(uploaded).catch(() => {
        this.logger.warn(`Failed to clean up category upload ${key}`);
      });
      throw error;
    }
    if (previous) {
      await this.removeKeys(previous).catch(() => {
        this.logger.warn(`Failed to remove previous category image ${previous}`);
      });
    }
    return { category: updated, kind: 'cover', storageKey: key, urls: this.urls(key) };
  }

  async remove(categoryId: string) {
    const category = await this.prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) throw new NotFoundException('Category not found');
    const key = category.coverImageKey;
    if (!key) return { id: categoryId, kind: 'cover', deleted: false };
    await this.prisma.category.update({ where: { id: categoryId }, data: { coverImageKey: null } });
    const cleanup = () => this.removeKeys(key);
    if (!deferBusinessCommit(cleanup)) await cleanup();
    return { id: categoryId, kind: 'cover', deleted: true };
  }

  private async removeKeys(key: string) {
    await this.storage.deleteMany(VARIANTS.flatMap((name) => [
      `${key}_${name}.webp`,
      `${key}_${name}.jpg`,
    ]));
  }

  private urls(key: string) {
    const base = this.config.get<string>('cdnBaseUrl', '').replace(/\/$/, '');
    const url = (size: (typeof VARIANTS)[number], extension: 'webp' | 'jpg') =>
      `${base}/${key}_${size}.${extension}`;
    return {
      thumb: { webp: url('thumb', 'webp'), jpeg: url('thumb', 'jpg') },
      medium: { webp: url('medium', 'webp'), jpeg: url('medium', 'jpg') },
      large: { webp: url('large', 'webp'), jpeg: url('large', 'jpg') },
    };
  }
}
