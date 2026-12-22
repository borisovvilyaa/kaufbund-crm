import { describe, expect, it, vi } from 'vitest';
import { ImagesService } from './images.service.js';

describe('ImagesService.update main photo', () => {
  it('persists the selected photo as the only main photo', async () => {
    const productId = '8f30b6f8-3c49-43c8-8722-54c7509829a0';
    const firstId = '0eb1f8b3-e3fc-4fab-9545-871415841b19';
    const secondId = '4a607f6c-29d3-474c-9297-1cdb9f581c07';
    const images = [
      {
        id: firstId,
        productId,
        storageKey: 'products/item/first',
        sortOrder: 0,
        isMain: true,
        alt: null,
        width: 100,
        height: 100,
        sizeBytes: 1000,
        hash: 'first-hash',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
      },
      {
        id: secondId,
        productId,
        storageKey: 'products/item/second',
        sortOrder: 1,
        isMain: false,
        alt: null,
        width: 100,
        height: 100,
        sizeBytes: 1000,
        hash: 'second-hash',
        createdAt: new Date('2026-01-02T00:00:00.000Z'),
      },
    ];

    const matches = (image: (typeof images)[number], where: Record<string, unknown>) =>
      Object.entries(where).every(([key, value]) => image[key as keyof typeof image] === value);
    const tx = {
      productImage: {
        findFirst: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
          images.find((image) => matches(image, where)) ?? null,
        ),
        updateMany: vi.fn(async ({ where, data }: {
          where: Record<string, unknown>
          data: Partial<(typeof images)[number]>
        }) => {
          let count = 0;
          for (const image of images) {
            if (!matches(image, where)) continue;
            Object.assign(image, data);
            count += 1;
          }
          return { count };
        }),
        update: vi.fn(async ({ where, data }: {
          where: { id: string }
          data: Partial<(typeof images)[number]>
        }) => {
          const image = images.find((item) => item.id === where.id)!;
          Object.assign(image, data);
          return image;
        }),
        findMany: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
          images.filter((image) => matches(image, where)),
        ),
      },
    };
    const prisma = {
      product: {
        findUnique: vi.fn().mockResolvedValue({ name: 'Test product' }),
      },
      productImage: {
        findFirst: tx.productImage.findFirst,
        findMany: tx.productImage.findMany,
      },
      $transaction: vi.fn(async (callback: (client: typeof tx) => unknown) => callback(tx)),
    };
    const config = { get: vi.fn(() => 'https://cdn.example.test') };
    const service = new ImagesService(
      prisma as never,
      {} as never,
      {} as never,
      config as never,
      { log: vi.fn().mockResolvedValue(undefined) } as never,
      { getSkuByProductId: vi.fn().mockResolvedValue('item') } as never,
    );

    const updated = await service.update(productId, secondId, { isMain: true }, 'user-id');
    const persistedImages = await service.list(productId);

    expect(updated.isMain).toBe(true);
    expect(persistedImages.filter((image) => image.isMain).map((image) => image.id))
      .toEqual([secondId]);
    expect(tx.productImage.updateMany).toHaveBeenCalledWith({
      where: { productId, isMain: true },
      data: { isMain: false },
    });
    expect(tx.productImage.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: secondId },
      data: expect.objectContaining({ isMain: true }),
    }));
  });

  it('does not report success if the selected photo is not persisted as main', async () => {
    const image = {
      id: '4a607f6c-29d3-474c-9297-1cdb9f581c07',
      productId: '8f30b6f8-3c49-43c8-8722-54c7509829a0',
      storageKey: 'products/item/second',
      sortOrder: 1,
      isMain: false,
      alt: null,
      width: 100,
      height: 100,
      sizeBytes: 1000,
      hash: 'second-hash',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    };
    const prisma = {
      productImage: {
        findFirst: vi.fn().mockResolvedValue(image),
      },
      $transaction: vi.fn(async (callback: (client: unknown) => unknown) => callback({
        productImage: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          update: vi.fn().mockResolvedValue({ ...image, isMain: true }),
          // Simulate a failed persistence/read-after-write confirmation.
          findFirst: vi.fn().mockResolvedValue(null),
        },
      })),
    };
    const service = new ImagesService(
      prisma as never,
      {} as never,
      {} as never,
      { get: vi.fn(() => 'https://cdn.example.test') } as never,
      { log: vi.fn().mockResolvedValue(undefined) } as never,
      {} as never,
    );

    await expect(service.update(image.productId, image.id, { isMain: true }, 'user-id'))
      .rejects.toThrow('The product photo update was not persisted');
  });
});
