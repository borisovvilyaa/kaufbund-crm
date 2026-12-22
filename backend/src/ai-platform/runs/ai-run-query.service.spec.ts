import {previews} from './ai-live-text.js';
import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AiRunQueryService } from './ai-run-query.service.js';

describe('AiRunQueryService owner scope', () => {
  it('loads a run only through a non-deleted conversation owned by the caller', async () => {
    const findFirst = vi.fn().mockResolvedValue({
      id: 'run-1',
      status: 'COMPLETED',
      createdAt: new Date(),
      startedAt: new Date(),
      finishedAt: new Date(),
      errorCode: null,
      correlationId: 'corr-1',
      task: null,
      messages: [],
    });
    const service = new AiRunQueryService({ aiV2Run: { findFirst } } as never, {} as never, {} as never);

    await service.get('owner-1', 'run-1');

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'run-1',
          conversation: { ownerUserId: 'owner-1', deletedAt: null },
        },
      }),
    );
  });

  it('closes an open stream before reading another batch after AI access is revoked', async () => {
    vi.useFakeTimers();
    try {
      const assertPermissions = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('revoked'));
      const findMany = vi.fn().mockResolvedValue([]);
      const service = new AiRunQueryService({
        aiV2Run: { findFirst: vi.fn().mockResolvedValue({ id: 'run' }) },
        aiV2RunEvent: { findMany },
      } as never, {} as never, { assertPermissions } as never);
      const stream = await service.events('owner', 'run');
      const error = vi.fn();
      const next = vi.fn();
      const subscription = stream.subscribe({ error, next });
      await vi.advanceTimersByTimeAsync(1);
      previews.set('run','Live answer');
      await vi.advanceTimersByTimeAsync(80);
      expect(next).toHaveBeenCalledWith({type:'answer.preview',data:{runId:'run',text:'Live answer'}});
      await vi.advanceTimersByTimeAsync(500);
      expect(findMany).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledTimes(1);
      expect(subscription.closed).toBe(true);
    } finally {
      previews.delete('run');
      vi.useRealTimers();
    }
  });

  it('does not start an event stream for another user’s run', async () => {
    const findFirst = vi.fn().mockResolvedValue(null);
    const service = new AiRunQueryService({ aiV2Run: { findFirst } } as never, {} as never, {} as never);

    await expect(service.events('owner-2', 'run-1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 'run-1',
        conversation: { ownerUserId: 'owner-2', deletedAt: null },
      },
      select: { id: true, conversationId: true },
    });
  });
});

describe('AiRunQueryService cancellation', () => {
  it('requests running cancellation when the worker claims a queued task first', async () => {
    const run = { status: 'QUEUED', conversationId: 'conversation', triggerMessageId: 'message', task: { id: 'task', status: 'QUEUED' } };
    const updatePending = vi.fn().mockResolvedValue({ count: 0 });
    const updateRunning = vi.fn().mockResolvedValue({ count: 1 });
    const updateRun = vi.fn();
    const updateConversation = vi.fn();
    const append = vi.fn();
    const tx = {
      aiV2Task: { updateMany: updatePending },
      aiV2Run: { updateMany: updateRun },
      aiV2Conversation: { updateMany: updateConversation },
    };
    const service = new AiRunQueryService({
      aiV2Run: { findFirst: vi.fn().mockResolvedValue(run) },
      aiV2Task: { updateMany: updateRunning },
      $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
    } as never, { append } as never, {} as never);

    await expect(service.cancel('owner', 'run')).resolves.toEqual({
      runId: 'run', status: 'RUNNING', cancellationRequested: true,
    });
    expect(updateRun).not.toHaveBeenCalled();
    expect(updateConversation).not.toHaveBeenCalled();
    expect(updateRunning).toHaveBeenCalledWith({
      where: { id: 'task', status: 'RUNNING', cancelRequestedAt: null },
      data: { cancelRequestedAt: expect.any(Date) },
    });
    expect(append).toHaveBeenCalledExactlyOnceWith('run', 'agent.status', { status: 'CANCEL_REQUESTED' });
  });
});
