import { describe, expect, it, vi } from 'vitest';
import { AiTaskWorkerService } from './ai-task-worker.service.js';

describe('AiTaskWorkerService', () => {
  it('does not claim a task when another poll is active', async () => {
    const worker = new AiTaskWorkerService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isEnabled: () => true } as never,
    );
    (worker as unknown as { busy: boolean }).busy = true;
    const recover = vi.spyOn(
      worker as unknown as { recoverExpiredLease: () => Promise<void> },
      'recoverExpiredLease',
    );
    await worker.poll();
    expect(recover).not.toHaveBeenCalled();
  });

  it('releases its polling lock after a database error', async () => {
    const prisma = {
      aiV2Task: {
        findMany: vi.fn().mockRejectedValue(new Error('database unavailable')),
      },
    };
    const worker = new AiTaskWorkerService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      { isEnabled: () => true } as never,
    );
    await worker.poll();
    expect((worker as unknown as { busy: boolean }).busy).toBe(false);
  });

  it('moves an expired lease to RECOVERY_PENDING with a version fence after restart', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      aiV2Task: {
        findMany: vi
          .fn()
          .mockResolvedValue([{ id: 'task-1', runId: 'run-1', version: 7 }]),
        updateMany,
        findFirst: vi.fn().mockResolvedValue(null),
      },
    };
    const events = { append: vi.fn().mockResolvedValue(undefined) };
    const worker = new AiTaskWorkerService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      events as never,
      { isEnabled: () => true } as never,
    );

    await worker.poll();

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'task-1',
          status: 'RUNNING',
          version: 7,
        }),
        data: expect.objectContaining({
          status: 'RECOVERY_PENDING',
          leaseOwner: null,
          leaseUntil: null,
        }),
      }),
    );
    expect(events.append).toHaveBeenCalledWith('run-1', 'task.updated', {
      taskId: 'task-1',
      status: 'RECOVERY_PENDING',
    });
  });
});
