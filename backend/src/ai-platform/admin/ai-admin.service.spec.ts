import { describe, expect, it, vi } from 'vitest';
import { AiAdminService } from './ai-admin.service.js';

describe('AiAdminService configuration writes', () => {
  it('persists instruction drafts and the audit entry in one transaction', async () => {
    const draft = {
      id: 'instruction-1',
      version: 1,
      status: 'DRAFT',
      createdAt: new Date(),
    };
    const tx = {
      aiV2InstructionVersion: { create: vi.fn().mockResolvedValue(draft) },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      aiV2InstructionVersion: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = new AiAdminService(
      prisma as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.createInstructionDraft('actor-1', '  safe draft  '),
    ).resolves.toEqual(draft);
    expect(tx.aiV2InstructionVersion.create).toHaveBeenCalledWith({
      data: {
        version: 1,
        content: 'safe draft',
        status: 'DRAFT',
        createdById: 'actor-1',
      },
      select: { id: true, version: true, status: true, createdAt: true },
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'ai.instruction.draft.create',
          entityId: draft.id,
        }),
      }),
    );
  });

  it('rejects provider secrets in policy drafts before any write', async () => {
    const prisma = { aiV2PolicyVersion: { findFirst: vi.fn() } };
    const service = new AiAdminService(
      prisma as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.createPolicyDraft('actor-1', {
        providers: [{ apiKey: 'must-not-be-stored' }],
      }),
    ).rejects.toThrow('sensitive key');
    expect(prisma.aiV2PolicyVersion.findFirst).not.toHaveBeenCalled();
  });

  it('creates a new version of a code-owned tool rather than changing its handler', async () => {
    const current = {
      id: 'tool-1',
      version: 1,
      name: 'search_products',
      inputSchema: { type: 'object' },
      outputSchema: { type: 'object' },
      risk: 'READ',
      outputFields: ['id'],
      handlerKey: 'search_products',
      enabled: false,
      permissions: [{ permissionId: 'perm-1' }],
    };
    const tx = {
      aiV2ToolDefinition: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        create: vi.fn().mockResolvedValue({}),
      },
      auditLog: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      aiV2ToolDefinition: { findFirst: vi.fn().mockResolvedValue(current) },
      $transaction: vi.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = new AiAdminService(
      prisma as never,
      {} as never,
      {} as never,
    );

    await expect(
      service.setToolEnabled('actor-1', 'search_products', true),
    ).resolves.toEqual({
      name: 'search_products',
      version: 2,
      enabled: true,
    });
    expect(tx.aiV2ToolDefinition.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          id: 'tool-1',
          version: 2,
          name: 'search_products',
          handlerKey: 'search_products',
          enabled: true,
          permissions: { create: [{ permissionId: 'perm-1' }] },
        }),
      }),
    );
    expect(tx.auditLog.create).toHaveBeenCalled();
  });
});
