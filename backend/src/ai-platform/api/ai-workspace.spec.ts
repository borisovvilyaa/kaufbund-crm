import { nextDigest } from './ai-workspace.controller.js';
it('handles calendar boundaries without replaying the current scheduled minute', () => {
  const now = new Date('2026-12-27T09:15:00Z');
  expect(nextDigest(now, 9, 0, 15).toISOString()).toBe(
    '2027-01-03T09:15:00.000Z',
  );
  expect(nextDigest(now, 9, null, 16).toISOString()).toBe(
    '2026-12-27T09:16:00.000Z',
  );
  expect(nextDigest(now, 9, null, 15).toISOString()).toBe(
    '2026-12-28T09:15:00.000Z',
  );
});
