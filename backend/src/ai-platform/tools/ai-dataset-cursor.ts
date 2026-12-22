import { BadRequestException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import type { DatasetPosition } from '../../common/dto/dataset-page.js';
import { canonicalJson } from './ai-canonical-json.js';

const developmentKey = randomBytes(32);
const aad = (tool: string, userId: string, filters: Record<string, unknown>, grants: readonly string[]) =>
  Buffer.from(canonicalJson({ tool, userId, filters, grants: [...grants].sort() }));

function encryptionKey() {
  const secret = process.env.AI_V2_DATASET_CURSOR_SECRET || process.env.JWT_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') throw new Error('AI dataset cursor secret unavailable');
    return developmentKey;
  }
  return createHash('sha256').update('mks-ai-dataset-cursor-v1\0').update(secret).digest();
}

export function encodeDatasetCursor(
  tool: string,
  userId: string,
  filters: Record<string, unknown>,
  grants: readonly string[],
  position: DatasetPosition,
) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), nonce);
  cipher.setAAD(aad(tool, userId, filters, grants));
  const data = Buffer.concat([cipher.update(JSON.stringify(position)), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64url');
}

export function decodeDatasetCursor(
  tool: string,
  userId: string,
  filters: Record<string, unknown>,
  grants: readonly string[],
  token: unknown,
): DatasetPosition | null {
  if (token === undefined) return null;
  if (typeof token !== 'string' || token.length > 1024) throw new BadRequestException('Invalid dataset cursor');
  try {
    const bytes = Buffer.from(token, 'base64url');
    if (bytes.length <= 28 || token !== bytes.toString('base64url')) throw new Error('Invalid format');
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), bytes.subarray(0, 12));
    decipher.setAAD(aad(tool, userId, filters, grants));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()) as DatasetPosition;
  } catch {
    throw new BadRequestException('Invalid dataset cursor. Use the same tool and filters, or restart the scan.');
  }
}
