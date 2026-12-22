import { workspaceAction } from './ai-workspace-action.js';
import { workloadProfile } from './ai-execution-efficiency.js';

it('keeps only editable note content from a proposal', () => {
  expect(
    workspaceAction({ action: 'memory', body: '  Hello ', shared: true }),
  ).toEqual({ action: 'memory', body: 'Hello' });
  expect(
    workspaceAction({ action: 'memory', body: ' '.repeat(5) }),
  ).toBeUndefined();
  expect(
    workspaceAction({ action: 'memory', body: 'x'.repeat(501) }),
  ).toBeUndefined();
});

it('limits proposals to supported reports and valid UTC schedule values', () => {
  const valid = {
    action: 'schedule',
    report: 'stock',
    minute: 0,
    threshold: 0,
    hour: 0,
    weekday: 0,
  };
  expect(workspaceAction(valid)).toEqual(valid);
  for (const patch of [
    { hour: 24 },
    { hour: 1.5 },
    { weekday: 7 },
    { report: 'write' },
  ]) {
    expect(workspaceAction({ ...valid, ...patch })).toBeUndefined();
  }
});

it('sizes requests using context and selection volume', () => {
  expect(workloadProfile('hello', 0, 0)).toBe('Fast');
  expect(workloadProfile('hello', 1, 0)).toBe('Standard');
  expect(workloadProfile('hello', 0, 10)).toBe('Advanced');
});
