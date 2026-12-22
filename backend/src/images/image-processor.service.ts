import {
  Injectable,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

export type ImageVariantName = 'thumb' | 'medium' | 'large';

export interface ProcessedVariant {
  name: ImageVariantName;
  webp: Buffer;
  jpeg: Buffer;
  width: number;
  height: number;
}

export interface ProcessedImage {
  hash: string;
  variants: ProcessedVariant[];
  largeWidth: number;
  largeHeight: number;
  largeWebpSize: number;
}

const ALLOWED_FORMATS = new Set(['jpeg', 'png', 'webp']);
const VARIANT_SIZES: Array<{ name: ImageVariantName; size: number }> = [
  { name: 'thumb', size: 300 },
  { name: 'medium', size: 800 },
  { name: 'large', size: 1600 },
];

@Injectable()
export class ImageProcessorService {
  constructor() {
    // Limit libvips threads to avoid memory spikes under concurrent uploads.
    sharp.concurrency(2);
  }

  computeHash(buffer: Buffer): string {
    return createHash('sha256').update(buffer).digest('hex');
  }

  async process(buffer: Buffer): Promise<ProcessedImage> {
    const hash = this.computeHash(buffer);

    let pipeline = sharp(buffer, { failOn: 'none' }).rotate();
    const meta = await pipeline.metadata();

    if (!meta.format || !ALLOWED_FORMATS.has(meta.format)) {
      throw new UnsupportedMediaTypeException(
        'Only JPEG, PNG and WebP images are allowed',
      );
    }

    // Rebuild pipeline after metadata (rotate already applied above via clone path).
    pipeline = sharp(buffer, { failOn: 'none' }).rotate();

    const variants = await Promise.all(
      VARIANT_SIZES.map(async ({ name, size }) => {
        const resized = pipeline.clone().resize({
          width: size,
          height: size,
          fit: 'inside',
          withoutEnlargement: true,
        });

        const [webp, jpeg, info] = await Promise.all([
          resized
            .clone()
            .webp({ quality: 80 })
            .toBuffer(),
          resized
            .clone()
            .jpeg({ quality: 82, mozjpeg: true })
            .toBuffer(),
          resized.clone().toBuffer({ resolveWithObject: true }),
        ]);

        return {
          name,
          webp,
          jpeg,
          width: info.info.width,
          height: info.info.height,
        } satisfies ProcessedVariant;
      }),
    );

    const large = variants.find((v) => v.name === 'large');
    if (!large) {
      throw new UnsupportedMediaTypeException('Failed to build large variant');
    }

    return {
      hash,
      variants,
      largeWidth: large.width,
      largeHeight: large.height,
      largeWebpSize: large.webp.byteLength,
    };
  }
}
