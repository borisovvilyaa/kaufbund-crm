import { ConflictException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AiConversationService } from './ai-conversation.service.js';

const run = {
  id: 'run-1',
  status: 'COMPLETED',
  task: { id: 'task-1' },
};

describe('AiConversationService message idempotency', () => {
  it('uses the saved approval and execution result when replaying a proposal', async () => {
    const approvalId = '51000000-0000-4000-8000-000000000001';
    const preview = { tool: 'crm_delete_products', items: [{ productId: 'product-1' }] };
    const prisma = {
      aiV2Conversation: { findFirst: vi.fn().mockResolvedValue({ id: 'conversation-1' }) },
      aiV2Message: { findMany: vi.fn().mockResolvedValue([{ id: 'message-1', content: {
        approval: { id: approvalId, status: 'PENDING', version: 0, preview },
      } }]) },
      aiV2Approval: { findMany: vi.fn().mockResolvedValue([{ id: approvalId, status: 'APPROVED',
        version: 1, expiresAt: new Date(Date.now() - 1000), execution: {
          status: 'SUCCEEDED', outputSafe: { items: [{ id: 'product-1' }], summary: 'Applied.' },
        } }]) },
    };
    const result = await new AiConversationService(prisma as never, { assertPermissions: vi.fn() } as never).get('owner-1', 'conversation-1');
    expect(result.messages[0]?.content).toMatchObject({ approval: {
      id: approvalId, status: 'APPROVED', completed: true, version: 1, preview,
      result: { summary: 'Applied.' },
    } });
    expect(prisma.aiV2Approval.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ requestedByUserId: 'owner-1', run: { conversationId: 'conversation-1' } }),
    }));
  });

  it('hides a deleted conversation immediately and requests cancellation of its active run', async () => {
    const tx = {
      aiV2Conversation: {
        findFirst: vi.fn().mockResolvedValue({ id: 'c1', activeRunId: 'run-1', version: 3 }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      aiV2Task: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const prisma = { $transaction: vi.fn((callback: (transaction: typeof tx) => unknown) => callback(tx)) };
    const service = new AiConversationService(prisma as never, { assertPermissions: vi.fn() } as never);

    await expect(service.requestDelete('owner-1', 'c1')).resolves.toEqual({ deleted: true, cancellationPending: true });
    expect(tx.aiV2Conversation.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ ownerUserId: 'owner-1', deletedAt: null, version: 3 }),
      data: expect.objectContaining({ status: 'DELETE_REQUESTED', deletedAt: expect.any(Date) }),
    }));
    expect(tx.aiV2Task.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { runId: 'run-1', status: 'RUNNING' },
      data: { cancelRequestedAt: expect.any(Date) },
    }));
  });

  it('creates the trigger message before the run and links it after the run exists', async () => {
    const messageCreate = vi.fn().mockResolvedValue({});
    const runCreate = vi.fn().mockResolvedValue({});
    const messageUpdate = vi.fn().mockResolvedValue({});
    const tx = {
      aiV2Conversation: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'c1',
          version: 0,
          activeRunId: null,
        }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        update: vi.fn().mockResolvedValue({}),
      },
      aiV2Message: {
        findUnique: vi.fn().mockResolvedValue(null),
        findFirst: vi.fn().mockResolvedValue(null),
        create: messageCreate,
        update: messageUpdate,
      },
      aiV2Run: {
        create: runCreate,
        update: vi.fn().mockResolvedValue({}),
      },
      aiV2Task: { create: vi.fn().mockResolvedValue({}) },
      aiV2RunEvent: { create: vi.fn().mockResolvedValue({}) },
    };
    const prisma = {
      aiV2Conversation: {
        findFirst: vi.fn().mockResolvedValue({ id: 'c1' }),
      },
      aiV2Message: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn((callback: (transaction: typeof tx) => unknown) =>
        callback(tx),
      ),
    };
    const service = new AiConversationService(prisma as never, { assertPermissions: vi.fn() } as never);

    const accepted = await service.acceptMessage('u1', 'c1', {
      clientMessageId: 'e6a0a5f0-7528-41c9-a2a0-49f7fa0c28df',
      text: 'Find products',
    });

    expect(accepted).toMatchObject({ status: 'QUEUED', duplicate: false });
    expect(messageCreate.mock.calls[0]?.[0].data).not.toHaveProperty('runId');
    expect(runCreate.mock.invocationCallOrder[0]).toBeGreaterThan(
      messageCreate.mock.invocationCallOrder[0]!,
    );
    expect(messageUpdate).toHaveBeenCalledWith({
      where: { id: expect.any(String) },
      data: { runId: expect.any(String) },
    });
    expect(messageUpdate.mock.invocationCallOrder[0]).toBeGreaterThan(
      runCreate.mock.invocationCallOrder[0]!,
    );
  });

  it('returns the original run for the same owner, message ID, and normalized request', async () => {
    const prisma = {
      aiV2Message: {
        findFirst: vi.fn().mockResolvedValue({
          normalizedRequestHash: '4e1d',
          triggeredRun: { ...run, task: run.task },
        }),
      },
    };
    const service = new AiConversationService(prisma as never, { assertPermissions: vi.fn() } as never);
    const crypto = await import('node:crypto');
    const hash = crypto
      .createHash('sha256')
      .update('Find products')
      .digest('hex');
    prisma.aiV2Message.findFirst.mockResolvedValue({
      normalizedRequestHash: hash,
      triggeredRun: run,
    });
    const result = await service.acceptMessage('u1', 'c1', {
      clientMessageId: 'e6a0a5f0-7528-41c9-a2a0-49f7fa0c28df',
      text: '  Find products  ',
    });
    expect(result).toMatchObject({
      runId: 'run-1',
      taskId: 'task-1',
      duplicate: true,
    });
    expect(prisma.aiV2Message.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          conversationId: 'c1',
          conversation: { ownerUserId: 'u1', deletedAt: null },
        }),
      }),
    );
  });

  it('rejects a reused clientMessageId with a different normalized request', async () => {
    const prisma = {
      aiV2Message: {
        findFirst: vi.fn().mockResolvedValue({
          normalizedRequestHash: 'other',
          triggeredRun: run,
        }),
      },
    };
    const service = new AiConversationService(prisma as never, { assertPermissions: vi.fn() } as never);
    await expect(
      service.acceptMessage('u1', 'c1', {
        clientMessageId: 'e6a0a5f0-7528-41c9-a2a0-49f7fa0c28df',
        text: 'Find products',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});
