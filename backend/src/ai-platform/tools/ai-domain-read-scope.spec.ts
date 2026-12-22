import { describe, expect, it, vi } from 'vitest';
import { ClientsService } from '../../clients/clients.service.js';
import { ProductsService } from '../../products/products.service.js';

describe('AI domain read scopes', () => {
  it('searches clients only by approved name fields and selects only the allowlist', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      client: { count: vi.fn().mockResolvedValue(0), findMany },
      $transaction: vi.fn((operations: Promise<unknown>[]) =>
        Promise.all(operations),
      ),
    };
    const service = new ClientsService(prisma as never, {} as never);

    await service.findAiReadable({
      page: 1,
      limit: 20,
      search: 'Northstar',
      isActive: true,
    });

    expect(prisma.client.count).toHaveBeenCalledWith({
      where: {
        isActive: true,
        OR: [
          { name: { contains: 'Northstar', mode: 'insensitive' } },
          { companyName: { contains: 'Northstar', mode: 'insensitive' } },
        ],
      },
    });
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      select: {
        id: true,
        type: true,
        name: true,
        companyName: true,
        isActive: true,
      },
    });
    expect(JSON.stringify(findMany.mock.calls[0]?.[0])).not.toMatch(
      /email|phone|address|taxId|notes/i,
    );
  });

  it('excludes product barcode from AI matching and selects only approved result data', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      product: { count: vi.fn().mockResolvedValue(0), findMany },
      $transaction: vi.fn((operations: Promise<unknown>[]) =>
        Promise.all(operations),
      ),
    };
    const service = new ProductsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.findAiReadable({
      page: 1,
      limit: 20,
      search: 'SKU-1',
      inStock: true,
    });

    expect(prisma.product.count).toHaveBeenCalledWith({
      where: {
        isActive: true,
        OR: [
          { name: { contains: 'SKU-1', mode: 'insensitive' } },
          { sku: { contains: 'SKU-1', mode: 'insensitive' } },
          {
            brand: { is: { name: { contains: 'SKU-1', mode: 'insensitive' } } },
          },
        ],
        inventory: { quantity: { gt: 0 } },
      },
    });
    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      select: {
        id: true,
        sku: true,
        name: true,
        description: true,
        isActive: true,
        retailPrice: true,
        businessPrice: true,
        currency: true,
        inventory: { select: { quantity: true } },
      },
    });
    expect(JSON.stringify(findMany.mock.calls[0]?.[0])).not.toMatch(
      /barcode|images|taxId/i,
    );
  });

  it('loads an AI product by ID using the same restricted projection', async () => {
    const findUnique = vi.fn().mockResolvedValue({ id: 'product-1' });
    const service = new ProductsService(
      { product: { findUnique } } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.findAiReadableOne('product-1');

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'product-1' },
        select: expect.objectContaining({
          id: true,
          name: true,
          sku: true,
          inventory: { select: { quantity: true } },
        }),
      }),
    );
    expect(JSON.stringify(findUnique.mock.calls[0]?.[0])).not.toMatch(
      /barcode|images|taxId/i,
    );
  });

  it('sorts AI product results by live inventory quantity when requested', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const prisma = {
      product: { count: vi.fn().mockResolvedValue(0), findMany },
      $transaction: vi.fn((operations: Promise<unknown>[]) =>
        Promise.all(operations),
      ),
    };
    const service = new ProductsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await service.findAiReadable({
      page: 1,
      limit: 10,
      sortBy: 'stockQuantity',
      sortOrder: 'desc',
    });

    expect(findMany.mock.calls[0]?.[0]).toMatchObject({
      orderBy: [
        { inventory: { quantity: 'desc' } },
        { name: 'asc' },
        { id: 'asc' },
      ],
    });
  });
});
