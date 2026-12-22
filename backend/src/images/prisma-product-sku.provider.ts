import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ProductSkuProvider } from './product-sku.provider.js';

@Injectable()
export class PrismaProductSkuProvider implements ProductSkuProvider {
  constructor(private readonly prisma: PrismaService) {}

  async getSkuByProductId(productId: string): Promise<string | null> {
    const product = await this.prisma.product.findUnique({
      where: { id: productId },
      select: { sku: true },
    });
    return product?.sku ?? null;
  }
}
