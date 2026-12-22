import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  Injectable,
  InternalServerErrorException,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface PutObjectInput {
  key: string;
  body: Buffer;
  contentType: string;
  cacheControl?: string;
}

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private client!: S3Client;
  private bucket!: string;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const accessKeyId = this.config.get<string>('s3.accessKeyId', '');
    const secretAccessKey = this.config.get<string>('s3.secretAccessKey', '');
    this.bucket = this.config.getOrThrow<string>('s3.bucket');

    if (!accessKeyId || !secretAccessKey) {
      this.logger.warn(
        'S3 credentials are empty — media uploads will fail until configured',
      );
    }

    const endpoint = this.config.get<string | undefined>('s3.endpoint');
    this.client = new S3Client({
      region: this.config.getOrThrow<string>('s3.region'),
      endpoint: endpoint || undefined,
      forcePathStyle: this.config.get<boolean>('s3.forcePathStyle', false),
      credentials:
        accessKeyId && secretAccessKey
          ? { accessKeyId, secretAccessKey }
          : undefined,
    });
  }

  /** PutObject only — never set ACL (bucket has ACLs disabled). */
  async put(input: PutObjectInput): Promise<void> {
    if (!this.isAllowedMediaKey(input.key)) {
      throw new InternalServerErrorException('Invalid storage key prefix');
    }

    const accessKeyId = this.config.get<string>('s3.accessKeyId', '');
    const secretAccessKey = this.config.get<string>('s3.secretAccessKey', '');
    if (!accessKeyId || !secretAccessKey) {
      throw new InternalServerErrorException(
        'S3 credentials are not configured (S3_ACCESS_KEY_ID / S3_SECRET_ACCESS_KEY)',
      );
    }

    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: input.key,
          Body: input.body,
          ContentType: input.contentType,
          CacheControl:
            input.cacheControl ?? 'public, max-age=31536000, immutable',
        }),
      );
    } catch (err) {
      const detail =
        err instanceof Error ? err.message : typeof err === 'string' ? err : '';
      this.logger.error(
        `PutObject failed for key=${input.key}${detail ? `: ${detail}` : ''}`,
      );
      throw new InternalServerErrorException('Failed to upload media object');
    }
  }

  async delete(key: string): Promise<void> {
    if (!this.isAllowedMediaKey(key)) {
      throw new InternalServerErrorException('Invalid storage key prefix');
    }

    try {
      await this.client.send(
        new DeleteObjectCommand({
          Bucket: this.bucket,
          Key: key,
        }),
      );
    } catch {
      this.logger.error(`DeleteObject failed for key=${key}`);
      throw new InternalServerErrorException('Failed to delete media object');
    }
  }

  /** DeleteObjects in batches of 1000. Ignores empty input. */
  async deleteMany(keys: string[]): Promise<void> {
    const unique = [...new Set(keys)].filter((key) => this.isAllowedMediaKey(key));
    if (unique.length === 0) return;

    try {
      for (let i = 0; i < unique.length; i += 1000) {
        const chunk = unique.slice(i, i + 1000);
        await this.client.send(
          new DeleteObjectsCommand({
            Bucket: this.bucket,
            Delete: {
              Objects: chunk.map((Key) => ({ Key })),
              Quiet: true,
            },
          }),
        );
      }
    } catch {
      this.logger.error(`DeleteObjects failed for ${unique.length} keys`);
      throw new InternalServerErrorException('Failed to delete media objects');
    }
  }

  private isAllowedMediaKey(key: string): boolean {
    // Media variants have a file extension (for example, `_thumb.webp`).
    // Permit a single extension while still rejecting dot segments/traversal.
    return /^(products|categories)\/[a-zA-Z0-9/_-]+\.[a-zA-Z0-9]+$/.test(key);
  }
}
