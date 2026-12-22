export const reportKinds = ['sales', 'stock', 'customers', 'dormant'] as const;
export type WorkspaceAction =
  | { action: 'memory'; body: string }
  | {
      action: 'schedule';
      report: (typeof reportKinds)[number];
      hour: number;
      minute: number;
      threshold: number;
      weekday: number | null;
    };

// These are untrusted drafts. Only the authenticated workspace endpoints apply them.
export const workspaceActionSchema = {
  anyOf: [
    { type: 'null' },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['schedule'] },
        report: { type: 'string', enum: [...reportKinds] },
        minute: { type: 'integer', minimum: 0, maximum: 59 },
        threshold: { type: 'integer', minimum: 0, maximum: 1000000 },
        hour: { type: 'integer', minimum: 0, maximum: 23 },
        weekday: {
          anyOf: [
            { type: 'integer', minimum: 0, maximum: 6 },
            { type: 'null' },
          ],
        },
      },
      required: ['action', 'report', 'hour', 'minute', 'threshold', 'weekday'],
    },
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['memory'] },
        body: { type: 'string', maxLength: 500 },
      },
      required: ['action', 'body'],
    },
  ],
};

export function workspaceAction(value: unknown): WorkspaceAction | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  if (
    row.action === 'memory' &&
    typeof row.body === 'string' &&
    row.body.trim() &&
    row.body.length <= 500
  )
    return { action: 'memory', body: row.body.trim() };
  const report = reportKinds.find((k) => k === row.report);
  const { hour, weekday, minute = 0, threshold = 0 } = row;
  if (
    typeof minute !== 'number' ||
    !Number.isInteger(minute) ||
    minute < 0 ||
    minute > 59 ||
    typeof threshold !== 'number' ||
    !Number.isInteger(threshold) ||
    threshold < 0 ||
    threshold > 1000000
  )
    return;
  if (
    row.action === 'schedule' &&
    report &&
    typeof hour === 'number' &&
    Number.isInteger(hour) &&
    hour >= 0 &&
    hour < 24 &&
    (weekday === null ||
      (typeof weekday === 'number' &&
        Number.isInteger(weekday) &&
        weekday >= 0 &&
        weekday <= 6))
  ) {
    return { action: 'schedule', report, hour, weekday, minute, threshold };
  }
}
