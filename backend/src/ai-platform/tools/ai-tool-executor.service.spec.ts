import { describe, expect, it, vi } from 'vitest';
import { AiToolExecutorService } from './ai-tool-executor.service.js';

describe('AiToolExecutorService contracts', () => {
  it('rejects execution steps beyond the maximum parent runtime ceiling', async () => {
    const registry = { getEnabled: vi.fn() };
    const service = new AiToolExecutorService(
      registry as never,
      {} as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.execute({
        runId: 'run-1',
        taskId: 'task-1',
        userId: 'user-1',
        name: 'search_products',
        input: {},
        sequence: 41,
      }),
    ).rejects.toThrow('execution step limit exceeded');
    expect(registry.getEnabled).not.toHaveBeenCalled();
  });

  it('validates input against the code-owned JSON schema before authorization or execution', async () => {
    const handler = {
      inputSchema: {
        type: 'object' as const,
        properties: { search: { type: 'string' as const } },
        additionalProperties: false,
      },
      validate: vi.fn((value) => value),
      requiredPermissions: [],
      execute: vi.fn(),
    };
    const registry = {
      getEnabled: vi.fn().mockResolvedValue({
        definition: { id: 'tool-1', version: 1, risk: 'READ', permissions: [] },
        handler,
      }),
    };
    const authorization = { recordRunPermissions: vi.fn(), assertPermissions: vi.fn() };
    const service = new AiToolExecutorService(
      registry as never,
      authorization as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.execute({
        runId: 'run-1',
        taskId: 'task-1',
        userId: 'user-1',
        name: 'search_products',
        input: { search: 'item', id: 'model-invented-id' },
        sequence: 1,
      }),
    ).rejects.toThrow('unsupported field id');
    expect(handler.validate).not.toHaveBeenCalled();
    expect(authorization.assertPermissions).not.toHaveBeenCalled();
  });

  it('blocks write-risk tools at the execution boundary when Gate B is closed', async () => {
    const handler = { execute: vi.fn() };
    const registry = {
      getEnabled: vi.fn().mockResolvedValue({
        definition: { id: 'tool-write', version: 1, name: 'prepare_draft_order', risk: 'WRITE', permissions: [] },
        handler,
      }),
    };
    const authorization = { recordRunPermissions: vi.fn(), assertPermissions: vi.fn() };
    const availability = { gateBEnabled: vi.fn().mockReturnValue(false) };
    const service = new AiToolExecutorService(
      registry as never,
      authorization as never,
      {} as never,
      {} as never,
      availability as never,
    );

    await expect(service.execute({
      runId: 'run-1', taskId: 'task-1', userId: 'user-1',
      name: 'prepare_draft_order', input: {}, sequence: 1,
    })).rejects.toThrow('AI_WRITE_TOOL_DISABLED');
    expect(authorization.assertPermissions).not.toHaveBeenCalled();
    expect(handler.execute).not.toHaveBeenCalled();
  });
});
