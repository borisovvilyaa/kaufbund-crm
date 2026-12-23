const LOCAL_DATABASE_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function assertSafeDemoDatabase(options: {
  databaseUrl: string | undefined;
  nodeEnv: string | undefined;
  allowDockerDatabaseHost: string | undefined;
}) {
  if (options.nodeEnv === 'production') {
    throw new Error('The demo seed refuses to run when NODE_ENV is production.');
  }
  if (!options.databaseUrl) {
    throw new Error('DATABASE_URL is required to load demo data.');
  }

  let database: URL;
  try {
    database = new URL(options.databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection URL.');
  }

  if (!['postgres:', 'postgresql:'].includes(database.protocol)) {
    throw new Error('The demo seed only supports PostgreSQL databases.');
  }

  const hostname = database.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (LOCAL_DATABASE_HOSTS.has(hostname)) return;
  if (hostname === 'postgres' && options.allowDockerDatabaseHost === 'true') return;

  throw new Error(
    'The demo seed only runs against localhost. For Docker Compose, set ALLOW_DOCKER_DATABASE_HOST=true explicitly.',
  );
}
