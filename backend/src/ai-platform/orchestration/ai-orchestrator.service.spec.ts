import { ServiceUnavailableException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AiOrchestratorService } from './ai-orchestrator.service.js';

describe('AI run termination', () => {
  it('records uncertain provider billing as a failed run without scheduling a retry', async () => {
    const tx = {
      aiV2Task: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      aiV2Run: { findUnique: vi.fn().mockResolvedValue({ nextEventSequence: 4 }), update: vi.fn() },
      aiV2Conversation: { updateMany: vi.fn() },
      aiV2RunEvent: { create: vi.fn() },
    };
    const prisma = { $transaction: (work: (client: typeof tx) => Promise<void>) => work(tx) };
    const orchestrator = new AiOrchestratorService(prisma as never, {} as never, {} as never);
    await orchestrator.failOrRetry({
      taskId: 'task', runId: 'run', conversationId: 'conversation', leaseOwner: 'worker',
      leaseVersion: 1, attempt: 1, error: new ServiceUnavailableException('AI_PROVIDER_OUTCOME_UNKNOWN'),
    });
    expect(tx.aiV2Task.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED', finishedAt: expect.any(Date) }),
    }));
    expect(tx.aiV2Run.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED', errorCode: 'AI_PROVIDER_OUTCOME_UNKNOWN' }),
    }));
  });
});
