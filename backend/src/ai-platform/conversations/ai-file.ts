import type { StorageEngine } from 'multer';
import { BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { extname } from 'node:path';

export const FILE_LIMIT = 100 * 1024 ** 2;
export function fileInfo(file: Express.Multer.File) {
  if (file.size > FILE_LIMIT)
    throw new PayloadTooLargeException('Maximum file size is 100 MB');
  const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8');
  const name = (decoded.includes('�') ? file.originalname : decoded)
    .replace(/[\p{C}]/gu, '')
    .trim();
  const format = extname(name).slice(1).toLowerCase();
  if (
    !file.size ||
    name.length > 255 ||
    !['csv', 'tsv', 'txt', 'md', 'json', 'xlsx', 'docx', 'pdf'].includes(format)
  ) {
    throw new BadRequestException(
      'Attach a non-empty CSV, TSV, XLSX, TXT, MD, JSON, DOCX or PDF file',
    );
  }
  return { name, format };
}

export async function extractPages(data: Buffer, format: string) {
  const child = spawn(
    process.execPath,
    ['--max-old-space-size=512', 'scripts/ai-extract.mjs', format],
    {
      env: {},
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 45000,
      killSignal: 'SIGKILL',
    },
  );
  const closed = once(child, 'close');
  child.stdin.on('error', () => {}); // Parser can exit before the upload is consumed.
  child.stdin.end(data);
  const pages: string[] = [];
  let size = 0,
    pending = '',
    readable = false;
  for await (const chunk of child.stdout.setEncoding('utf8')) {
    size += Buffer.byteLength(chunk);
    if (size > FILE_LIMIT || chunk.includes('\0')) {
      child.kill('SIGKILL');
      break;
    }
    readable ||= /\S/.test(chunk);
    pending += chunk;
    while (pending.length > 6000) {
      const newline = pending.lastIndexOf('\n', 5999);
      const end =
        newline >= 3000
          ? newline + 1
          : /[\uD800-\uDBFF]/.test(pending[5999])
            ? 5999
            : 6000;
      pages.push(pending.slice(0, end));
      pending = pending.slice(end);
    }
  }
  const [code] = await closed;
  if (size > FILE_LIMIT)
    throw new PayloadTooLargeException('Extracted text exceeds 100 MB');
  if (code !== 0 || !readable)
    throw new BadRequestException(
      'Cannot read this file. Use UTF-8 text, a valid Office document or a PDF with selectable text.',
    );
  if (pending) pages.push(pending);
  return pages;
}

// Limit the whole request even when Content-Length is absent.
const received = new WeakMap<object, number>();
export const attachmentStorage: StorageEngine = {
  _handleFile(req, file, done) {
    const chunks: Buffer[] = [];
    let size = 0;
    file.stream.on('data', (chunk: Buffer) => {
      const total = (received.get(req) ?? 0) + chunk.length;
      received.set(req, total);
      if (total <= FILE_LIMIT) {
        size += chunk.length;
        chunks.push(chunk);
      }
    });
    file.stream.once('end', () => {
      if ((received.get(req) ?? 0) > FILE_LIMIT) return done(new PayloadTooLargeException('Maximum total file size is 100 MB'));
      done(null, {size, buffer: Buffer.concat(chunks, size)});
    });
  },
  _removeFile(_req, file, done) {
    file.buffer = Buffer.alloc(0);
    done(null);
  },
};
