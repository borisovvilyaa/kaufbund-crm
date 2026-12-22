import { invoiceNumberFromOrder } from './invoice-number.js';
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../prisma/prisma.service.js';

type PdfDoc = PDFKit.PDFDocument;

@Injectable()
export class InvoiceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async buildPdf(orderId: string): Promise<{ buffer: Buffer; filename: string }> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        client: true,
        items: {
          include: {
            product: {
              include: { brand: true },
            },
          },
        },
      },
    });

    if (!order) {
      throw new NotFoundException('Order not found');
    }

    const companyName =
      this.config.get<string>('company.name') || 'CRM';
    const companyAddress =
      this.config.get<string>('company.address') ||
      'Wholesale & retail store management';
    const companyPhone = this.formatPhone(this.config.get<string>('company.phone') || '');

    const accountNo = await this.accountNumberForClient(order.clientId);
    const draft = order.status === 'DRAFT';
    const invoiceNo = invoiceNumberFromOrder(order.orderNumber);
    const created = new Date(order.createdAt);
    const dateStr = created.toLocaleDateString('en-US', {
      month: '2-digit',
      day: '2-digit',
      year: '2-digit',
    });
    const client = order.client;
    const zipCode = client.zipCode?.trim().replace(/^(\d{5})-\d{4}$/, '$1');
    const cityLine = [
      client.city?.trim(),
      [client.state?.trim(), zipCode].filter(Boolean).join(' '),
    ].filter(Boolean).join(', ');
    const legacyAddress = client.address?.trim();
    const streetLine = [client.streetAddress?.trim(), client.unit?.trim()]
      .filter(Boolean)
      .join(', ') || legacyAddress;

    const currency = order.currency;
    const subtotal = Number(order.subtotal);
    const discount = Number(order.discountAmount);
    const total = Number(order.totalAmount);

    const buffer = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'LETTER',
        margin: 36,
        info: {
          Title: `Invoice ${invoiceNo}`,
          Author: companyName,
        },
      });
      const chunks: Buffer[] = [];
      doc.on('data', (c) => chunks.push(c as Buffer));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const left = doc.page.margins.left;
      const right = doc.page.width - doc.page.margins.right;
      const pageWidth = right - left;
      const bottomLimit = doc.page.height - 90;

      // ── Header: company left / invoice meta right ─────────────────────
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000');
      this.text(doc, companyName, left, 36, { width: 280 });

      let companyY = 54;
      const companyAddressLines = companyAddress.split(/\s*\|\s*/).filter(Boolean);
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#222');
      for (const line of companyAddressLines) {
        this.text(doc, line, left, companyY, { width: 280 });
        companyY += 13;
      }
      if (companyPhone) {
        doc.font('Helvetica').fontSize(10).fillColor('#222');
        this.text(doc, companyPhone, left, companyY, { width: 280 });
      }

      const metaW = 240;
      const metaX = right - metaW;
      doc.font('Helvetica-Bold').fontSize(16).fillColor('#000');
      this.text(doc, draft ? 'Draft invoice' : 'Invoice', metaX, 36, { width: 140, align: 'left' });
      doc.font('Helvetica').fontSize(8).fillColor('#444');
      this.text(doc, 'Page 1', right - 70, 36, { width: 70, align: 'right' });

      this.drawBoxedTriple(doc, metaX, 58, metaW, 40, [
        ['Account No.', String(accountNo)],
        ['Date', dateStr],
        ['Invoice', invoiceNo],
      ]);
      // ── Sold To ──────────────────────────────────────────────────────
      let y = 130;
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
      this.text(doc, 'Sold To', left, y);
      y += 14;
      const soldToName = order.client.companyName || order.client.name;
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#000');
      this.text(doc, soldToName, left, y, { width: 320 });
      y += 13;
      doc.font('Helvetica').fontSize(10).fillColor('#000');
      if (streetLine) {
        this.text(doc, streetLine, left, y, { width: 320 });
        y += 13;
      }
      if (cityLine) {
        this.text(doc, cityLine, left, y, { width: 320 });
        y += 13;
      }

      // ── Line items table ──────────────────────────────────────────────
      y = Math.max(y + 22, 210);

      // ── Line items table (fits exactly in pageWidth) ──────────────────
      // Ratios roughly match wholesale invoice: SKU | Description | Qty | Price | Extended
      const widths = this.columnWidths(pageWidth, [0.14, 0.48, 0.10, 0.14, 0.14]);
      const headers = ['Item', 'Description', 'Qty', 'Price', 'Extended'];
      const aligns: Array<'left' | 'right'> = [
        'left',
        'left',
        'right',
        'right',
        'right',
      ];

      y = this.drawTableHeader(doc, left, y, widths, headers, aligns);

      for (const item of order.items) {
        // Product names often already carry the package size (for example 250g),
        // while weightGrams can describe a different physical/net weight. Avoid
        // printing two conflicting weights on the invoice description.
        const nameHasWeight = /\b\d+(?:[.,]\d+)?\s*(?:g|gr|kg|г|кг)\b/iu.test(item.productName);
        const weightLabel =
          !nameHasWeight && item.weightGrams != null
            ? ` (${item.weightGrams} g)`
            : !nameHasWeight && item.product?.weightGrams != null
              ? ` (${item.product.weightGrams} g)`
              : '';
        const cells = [
          item.product?.brand?.name ?? '',
          `${item.productName.toUpperCase()}${weightLabel}`,
          String(item.quantity),
          this.money(item.unitPrice),
          this.money(item.lineTotal),
        ];
        const rowH = this.measureRowHeight(doc, widths, cells, aligns);
        if (y + rowH > bottomLimit - 120) {
          doc.addPage();
          y = 36;
          y = this.drawTableHeader(doc, left, y, widths, headers, aligns);
        }
        y = this.drawTableRow(doc, left, y, widths, cells, aligns, rowH);
      }

      // ── Payment box + totals ─────────────────────────────────────────
      y += 20;
      const paymentW = 110;
      const paymentH = 26;
      doc.rect(left, y, paymentW, paymentH).stroke('#666');
      doc.font('Helvetica').fontSize(10).fillColor('#000');
      this.text(doc, 'Account', left, y + 8, {
        width: paymentW,
        align: 'center',
      });

      const totalsW = 180;
      const totalsX = right - totalsW;
      const totals: Array<[string, string, boolean]> = [
        ['Freight', this.money(0), false],
        ['Sub Total', this.money(subtotal), false],
      ];
      if (discount > 0) {
        totals.push(['Discount', `-${this.money(discount)}`, false]);
      }
      totals.push(
        ['Tax', this.money(0), false],
        ['Total', this.money(total), true],
      );
      if (!draft) totals.push(
        ['Tendered', this.money(total), false],
        ['Change', this.money(0), false],
      );

      let ty = y;
      for (const [label, value, bold] of totals) {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10).fillColor('#000');
        this.text(doc, label, totalsX, ty, { width: 90 });
        this.text(doc, value, totalsX + 90, ty, { width: 90, align: 'right' });
        ty += 14;
      }

      doc.font('Helvetica').fontSize(7).fillColor('#555');
      this.text(
        doc,
        `Currency: ${currency}. ${draft ? 'Draft only. This document does not confirm payment.' : 'This document is a sales invoice for customer records.'}`,
        left,
        Math.max(ty, y + paymentH) + 16,
        { width: pageWidth * 0.55 },
      );

      // ── Signature ────────────────────────────────────────────────────
      const sigY = doc.page.height - 56;
      doc.moveTo(left, sigY).lineTo(left + 240, sigY).stroke('#666');
      doc.font('Helvetica').fontSize(9).fillColor('#000');
      this.text(doc, 'Received By', left, sigY + 6);

      doc.end();
    });

    return {
      buffer,
      filename: `invoice-${invoiceNo}.pdf`,
    };
  }

  private async accountNumberForClient(clientId: string): Promise<string> {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { createdAt: true },
    });
    if (!client) return '0000';
    const seq = await this.prisma.client.count({
      where: { createdAt: { lte: client.createdAt } },
    });
    return String(1000 + seq);
  }

  private money(value: unknown): string {
    return Number(value).toFixed(2);
  }

  private formatPhone(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    const national = digits.length === 11 && digits.startsWith('1')
      ? digits.slice(1)
      : digits;
    if (national.length !== 10) return phone;
    return `(${national.slice(0, 3)})${national.slice(3, 6)}-${national.slice(6)}`;
  }

  /** Absolute text that never advances the document cursor. */
  private text(
    doc: PdfDoc,
    value: string,
    x: number,
    y: number,
    opts: PDFKit.Mixins.TextOptions = {},
  ) {
    doc.text(value, x, y, { ...opts, lineBreak: false });
  }

  private columnWidths(total: number, ratios: number[]): number[] {
    const raw = ratios.map((r) => Math.floor(total * r));
    const sum = raw.reduce((a, b) => a + b, 0);
    raw[raw.length - 1] += total - sum;
    return raw;
  }

  private drawBoxedTriple(
    doc: PdfDoc,
    x: number,
    y: number,
    width: number,
    height: number,
    cells: Array<[string, string]>,
  ) {
    const col = width / 3;
    doc.rect(x, y, width, height).stroke('#666');
    doc.moveTo(x, y + 16).lineTo(x + width, y + 16).stroke('#999');
    for (let i = 1; i < 3; i++) {
      doc.moveTo(x + i * col, y).lineTo(x + i * col, y + height).stroke('#999');
    }

    doc.font('Helvetica-Bold').fontSize(7).fillColor('#333');
    cells.forEach(([label], i) => {
      this.text(doc, label, x + i * col + 2, y + 4, {
        width: col - 4,
        align: 'center',
      });
    });

    doc.font('Helvetica').fontSize(10).fillColor('#000');
    cells.forEach(([, value], i) => {
      this.text(doc, value || '—', x + i * col + 2, y + 22, {
        width: col - 4,
        align: 'center',
      });
    });
  }

  private drawTableHeader(
    doc: PdfDoc,
    x: number,
    y: number,
    widths: number[],
    headers: string[],
    aligns: Array<'left' | 'right'>,
  ): number {
    const h = 18;
    this.drawRowBorder(doc, x, y, widths, h);
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#000');
    this.fillRowCells(doc, x, y + 5, widths, headers, aligns, 2);
    return y + h;
  }

  private drawTableRow(
    doc: PdfDoc,
    x: number,
    y: number,
    widths: number[],
    cells: string[],
    aligns: Array<'left' | 'right'>,
    height: number,
  ): number {
    this.drawRowBorder(doc, x, y, widths, height);
    doc.font('Helvetica').fontSize(8).fillColor('#000');
    this.fillRowCells(doc, x, y + 4, widths, cells, aligns, 3);
    return y + height;
  }

  private drawRowBorder(
    doc: PdfDoc,
    x: number,
    y: number,
    widths: number[],
    height: number,
  ) {
    const total = widths.reduce((a, b) => a + b, 0);
    doc.rect(x, y, total, height).stroke('#999');
    let cx = x;
    for (let i = 0; i < widths.length - 1; i++) {
      cx += widths[i];
      doc.moveTo(cx, y).lineTo(cx, y + height).stroke('#ccc');
    }
  }

  private fillRowCells(
    doc: PdfDoc,
    x: number,
    y: number,
    widths: number[],
    cells: string[],
    aligns: Array<'left' | 'right'>,
    pad: number,
  ) {
    let cx = x;
    cells.forEach((value, i) => {
      this.text(doc, value, cx + pad, y, {
        width: widths[i] - pad * 2,
        align: aligns[i],
        height: 40,
        ellipsis: true,
      });
      cx += widths[i];
    });
  }

  private measureRowHeight(
    doc: PdfDoc,
    widths: number[],
    cells: string[],
    _aligns: Array<'left' | 'right'>,
  ): number {
    doc.font('Helvetica').fontSize(8);
    const descH = doc.heightOfString(cells[1] || '', {
      width: widths[1] - 6,
    });
    return Math.max(18, Math.ceil(descH) + 8);
  }
}
