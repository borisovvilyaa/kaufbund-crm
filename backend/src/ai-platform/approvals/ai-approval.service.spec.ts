import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '../tools/ai-canonical-json.js';
import { AiApprovalService } from './ai-approval.service.js';

describe('AiApprovalService deployment gate', () => {
  const snapshot = {
    clientId: 'synthetic-client',
    items: [{ productId: 'synthetic-product', quantity: 1 }],
    proposalItems: [{ id: 'synthetic-product', unitPrice: '1.00', availableQuantity: 3 }],
  };
  const fromDatabase = {
    items: [{ quantity: 1, productId: 'synthetic-product' }],
    clientId: 'synthetic-client',
    proposalItems: [{ id: 'synthetic-product', unitPrice: '1.00', availableQuantity: 3 }],
  };

  it.each([
    { encoding: 'legacy', stored: snapshot, serialized: JSON.stringify(snapshot) },
    { encoding: 'canonical', stored: fromDatabase, serialized: canonicalJson(snapshot) },
  ])('checks deployment policy for a $encoding approval before any mutation', async ({ stored, serialized }) => {
    const payloadHash = createHash('sha256').update(serialized).digest('hex');
    const approvalId = 'synthetic-approval';
    const userId = 'synthetic-user';
    const prisma = {
      aiV2Approval: {
        findFirst: vi.fn().mockResolvedValue({
          id: approvalId,
          version: 1,
          status: 'PENDING',
          payloadHash,
          payloadSnapshot: stored,
          requestedByUserId: userId,
          decidedByUserId: null,
          expiresAt: new Date(Date.now() + 60_000),
          toolExecutionId: 'synthetic-execution',
          execution: { tool: { name: 'prepare_draft_order', enabled: true } },
        }),
        updateMany: vi.fn(),
      },
      aiV2ToolExecution: { update: vi.fn() },
      $transaction: vi.fn(),
    };
    const auth = { validateUserById: vi.fn().mockResolvedValue({ isActive: true, accountType: 'ADMIN' }) };
    const authorization = { recordRunPermissions: vi.fn(), assertPermissions: vi.fn().mockResolvedValue(undefined) };
    const orders = { createFromAssistant: vi.fn(), findAssistantOrder: vi.fn() };
    const availability = { gateBEnabled: vi.fn().mockReturnValue(false) };
    const service = new AiApprovalService(
      prisma as never,
      auth as never,
      authorization as never,
      orders as never,
      {} as never,
      {} as never,
      availability as never,
    );

    await expect(service.approve(approvalId, userId, { version: 1, payloadHash })).rejects.toBeInstanceOf(ConflictException);
    expect(availability.gateBEnabled).toHaveBeenCalledOnce();
    expect(orders.createFromAssistant).not.toHaveBeenCalled();
    expect(prisma.aiV2Approval.updateMany).not.toHaveBeenCalled();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
