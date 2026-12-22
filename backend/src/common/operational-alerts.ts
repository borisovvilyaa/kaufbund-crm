import { stat } from 'node:fs/promises';

let failureAt = 0;
export function recordServerFailure() {
  const now = Date.now();
  if (now - failureAt > 300000) failureAt = now;
}

export async function activeAlerts() {
  const alerts: { key: string; createdAt: string; description: string }[] = [];
  if (failureAt && Date.now() - failureAt < 300000) {
    alerts.push({ key:'api', createdAt:new Date(failureAt).toISOString(), description:'A server error was recorded. Review the API logs.' });
  }
  if (process.env.CRM_MONITORING !== '1') return alerts;
  for (const [file, description, ttl] of [
    ['current-alert','Resource pressure or API readiness failure. Check the monitor logs.',0],
    ['backup-failed','Database backup or restore verification failed.',0],
    ['monitor-ok','Monitoring has stopped reporting.',180000],
    ['backup-ok','No verified database backup in the last 25 hours.',90000000],
  ] as const) {
    try {
      const info = await stat('/run/crm-status/'+file);
      if (!ttl || Date.now()-info.mtimeMs > ttl) alerts.push({key:file, description, createdAt:info.mtime.toISOString()});
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (ttl && process.uptime()>180) alerts.push({key:file,description,createdAt:new Date(Date.now()-process.uptime()*1000).toISOString()});
    }
  }
  return alerts;
}
