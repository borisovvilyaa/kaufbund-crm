import { describe, expect, it, vi } from 'vitest';
import { HealthController } from './health.controller.js';

describe('readiness', () => {
  it('returns 503 on time, shares a stalled probe and checks again after recovery', async () => {
    vi.useFakeTimers();
    try {
      let recover!: () => void;
      const query = vi.fn().mockReturnValueOnce(new Promise<void>(resolve => { recover = resolve; }))
        .mockResolvedValue([]);
      const health = new HealthController({ $queryRaw: query } as never);
      const failures = Promise.all([health.readiness(), health.readiness()].map(probe =>
        expect(probe).rejects.toMatchObject({ status: 503 })));
      await vi.advanceTimersByTimeAsync(2000);
      await failures;
      expect(query).toHaveBeenCalledTimes(1);
      expect(health.liveness()).toEqual({ status: 'ok' });
      recover();
      await vi.advanceTimersByTimeAsync(0);
      await expect(health.readiness()).resolves.toEqual({ status: 'ok' });
      expect(query).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
