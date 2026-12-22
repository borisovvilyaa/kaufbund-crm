import { describe, expect, it, vi } from 'vitest';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { AiBusinessToolsService } from './ai-business-tools.service.js';
import { AiToolExecutorService } from './ai-tool-executor.service.js';
import { AiToolRegistryService } from './ai-tool-registry.service.js';

describe('AI tool execution integration (synthetic domain data)', () => {
  it('recomputes a cached paginated read when its saved output predates the current contract', async () => {
    const productId = '10000000-0000-4000-8000-000000000009';
    const products = {
      findAiReadable: vi.fn().mockResolvedValue({
        data: [
          {
            id: productId,
            sku: 'SYN-CACHED',
            name: 'Cached contract product',
            isActive: true,
            currency: 'USD',
            brand: null,
            category: null,
            inventory: null,
          },
        ],
        meta: { total: 3, page: 1, limit: 1, totalPages: 3 },
        dataset: { revision: '1:1:1:1', status: 'PAGE', next: {
          anchor: productId, revision: '1:1:1:1', page: 1, loaded: 1, total: 3,
        } },
      }),
    };
    const businessTools = new AiBusinessToolsService(
      products as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const prisma = {
      aiV2ToolDefinition: {
        findFirst: vi
          .fn()
          .mockResolvedValue({
            id: 'tool-search-products',
            version: 1,
            risk: 'READ',
            handlerKey: 'search_products',
            permissions: [],
          }),
      },
      aiV2TaskStep: {
        findFirst: vi.fn().mockResolvedValue({ id: 'step-cached' }),
        update: vi.fn().mockResolvedValue({}),
      },
      aiV2ToolExecution: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'execution-cached',
          status: 'SUCCEEDED',
          outputSafe: {
            kind: 'products',
            items: [
              {
                id: productId,
                sku: 'SYN-CACHED',
                name: 'Cached contract product',
                isActive: true,
              },
            ],
            summary: 'Old cached response',
            totalCount: 3,
            completeness: {
              page: 1,
              pageSize: 1,
              returnedCount: 1,
              totalCount: 3,
              hasMore: true,
              isComplete: false,
              appliedFilters: {},
              sort: { field: 'name', direction: 'asc' },
            },
          },
        }),
        update: vi.fn().mockResolvedValue({}),
      },
      $transaction: vi.fn(async (operations: Promise<unknown>[]) =>
        Promise.all(operations),
      ),
    };
    const registry = new AiToolRegistryService(prisma as never, businessTools);
    registry.onModuleInit();
    const events = { append: vi.fn().mockResolvedValue(undefined) };
    const executor = new AiToolExecutorService(
      registry,
      {
        recordRunPermissions: vi.fn(), assertPermissions: vi
          .fn()
          .mockResolvedValue([PERMISSIONS.PRODUCTS_READ]),
      } as never,
      events as never,
      prisma as never,
    );

    const result = await executor.execute({
      runId: 'run-cached',
      taskId: 'task-cached',
      userId: 'user-synthetic',
      name: 'search_products',
      input: { search: 'cached', limit: 1 },
      sequence: 1,
    });

    expect(products.findAiReadable).toHaveBeenCalledTimes(1);
    expect(result.executionId).toBe('execution-cached');
    expect(result.output.completeness).toMatchObject({
      status: 'PAGE',
      pagesVisited: 1,
    });
    expect(prisma.aiV2ToolExecution.update).toHaveBeenCalled();
  });

  it('passes schema, permission, domain, output and persistence boundaries for a paginated search', async () => {
    const productId = '10000000-0000-4000-8000-000000000001';
    const products = {
      findAiReadable: vi.fn().mockResolvedValue({
        data: [
          {
            id: productId,
            sku: 'SYN-001',
            name: 'Synthetic product',
            description: null,
            isActive: true,
            currency: 'USD',
            brand: null,
            category: null,
            inventory: null,
          },
        ],
        meta: { total: 3, page: 1, limit: 1, totalPages: 3 },
        dataset: { revision: '1:1:1:1', status: 'PAGE', next: {
          anchor: productId, revision: '1:1:1:1', page: 1, loaded: 1, total: 3,
        } },
      }),
    };
    const businessTools = new AiBusinessToolsService(
      products as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
    );
    const taskStep = { id: 'step-1' };
    const execution = {
      id: 'execution-1',
      status: 'RUNNING',
      outputSafe: null,
    };
    const prisma = {
      aiV2ToolDefinition: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'tool-search-products',
          version: 1,
          risk: 'READ',
          handlerKey: 'search_products',
          permissions: [],
        }),
      },
      aiV2TaskStep: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(taskStep),
        update: vi.fn().mockResolvedValue({}),
      },
      aiV2ToolExecution: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(execution),
        update: vi.fn().mockResolvedValue({}),
      },
      $transaction: vi.fn(async (operations: Promise<unknown>[]) =>
        Promise.all(operations),
      ),
    };
    const registry = new AiToolRegistryService(prisma as never, businessTools);
    registry.onModuleInit();
    const authorization = {
      recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue([PERMISSIONS.PRODUCTS_READ]),
    };
    const events = { append: vi.fn().mockResolvedValue(undefined) };
    const executor = new AiToolExecutorService(
      registry,
      authorization as never,
      events as never,
      prisma as never,
    );

    const result = await executor.execute({
      runId: 'run-synthetic',
      taskId: 'task-synthetic',
      userId: 'user-synthetic',
      name: 'search_products',
      input: { search: 'Synthetic', limit: 1 },
      sequence: 1,
    });

    expect(authorization.assertPermissions).toHaveBeenCalledWith(
      'user-synthetic',
      [PERMISSIONS.PRODUCTS_READ],
    );
    expect(products.findAiReadable).toHaveBeenCalledWith(
      expect.objectContaining({ dataset: { position: null, limit: 1 }, search: 'Synthetic' }),
    );
    expect(result.output).toMatchObject({
      items: [{ id: productId, sku: 'SYN-001' }],
      totalCount: 3,
      completeness: {
        returnedCount: 1,
        totalCount: 3,
        hasMore: true,
        isComplete: false,
        pagesVisited: 1,
        recordsLoaded: 1,
        status: 'PAGE',
        observedAt: expect.any(String),
      },
    });
    expect(prisma.aiV2ToolExecution.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'execution-1' },
        data: expect.objectContaining({ status: 'SUCCEEDED' }),
      }),
    );
  });
});
