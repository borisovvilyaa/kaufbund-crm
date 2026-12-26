import { readFile } from 'node:fs/promises';
import { describe, it, expect } from 'vitest';
import PDFDocument from 'pdfkit';
import { buffer } from 'node:stream/consumers';
import { extractPages, fileInfo, FILE_LIMIT } from './ai-file.js';

describe('AI attachments', () => {
  it('accepts 100 MiB and rejects empty, larger or unsupported uploads', () => {
    const file = (size: number, originalname = 'goods.xlsx') =>
      ({ size, originalname }) as Express.Multer.File;
    expect(fileInfo(file(FILE_LIMIT)).format).toBe('xlsx');
    expect(() => fileInfo(file(FILE_LIMIT + 1))).toThrow();
    expect(() => fileInfo(file(0))).toThrow();
    expect(() => fileInfo(file(1, 'data.exe'))).toThrow();
  });
  it('preserves CSV rows, unicode and the final page', async () => {
    const csv = 'SKU,Количество\n' + 'A-12,7\n'.repeat(2000) + 'Z,2';
    const pages = await extractPages(Buffer.from(csv), 'csv');
    expect(pages.length).toBeGreaterThan(1);
    expect(pages[0].endsWith('\n')).toBe(true);
    expect(pages.join('')).toBe(csv);
  });
  it('reads XLSX shared strings and keeps missing columns aligned', async () => {
    const data = await readFile('test/fixtures/ai/stock.xlsx');
    expect((await extractPages(data, 'xlsx')).join('')).toContain(
      'Артикул\t\t42',
    );
  });
  it('reads PDF text', async () => {
    const pdf = new PDFDocument();
    const bytes = buffer(pdf);
    pdf.text('SKU-123');
    pdf.end();
    expect((await extractPages(await bytes, 'pdf')).join('')).toContain(
      'SKU-123',
    );
  });
  it.each(['xlsx', 'docx', 'json', 'pdf', 'txt'])(
    'rejects invalid %s content',
    async (format) => {
      await expect(
        extractPages(Buffer.from([0, 255, 255]), format),
      ).rejects.toThrow();
    },
  );
});
