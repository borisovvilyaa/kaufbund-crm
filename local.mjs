import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('.', import.meta.url)));
const mode = process.argv[2];
const envFile = 'backend/.env';
function npm(cwd, ...args) {
  const result = spawnSync(
    process.execPath,
    [process.env.npm_execpath, ...args],
    { cwd, stdio: 'inherit' },
  );
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (mode === 'setup') {
  if (!existsSync(envFile)) {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error(
        'Set DATABASE_URL to a fresh local PostgreSQL database. See README.md.',
      );
    }
    writeFileSync(
      envFile,
      [
        'DATABASE_URL=' + JSON.stringify(url),
        'JWT_SECRET=' + randomBytes(48).toString('hex'),
        'PORT=35897',
        'CORS_ORIGINS=http://127.0.0.1:35898',
        'AI_PLATFORM_V2_ENABLED=false',
        '',
      ].join('\n'),
      { flag: 'wx', mode: 0o600 },
    );
  }
  const config = parseEnv(readFileSync(envFile, 'utf8'));
  if (
    !['localhost', '127.0.0.1'].includes(new URL(config.DATABASE_URL).hostname)
  )
    throw new Error('Only local databases are supported.');
  if (
    process.env.DATABASE_URL &&
    process.env.DATABASE_URL !== config.DATABASE_URL
  )
    throw new Error('DATABASE_URL conflicts with backend/.env');
  process.env.DATABASE_URL = config.DATABASE_URL;
  npm('backend', 'ci');
  npm('backend', 'run', 'prisma:generate');
  npm('backend', 'run', 'build');
  npm('admin', 'ci');
  npm('admin', 'run', 'build');
  npm('backend', 'run', 'db:setup');
} else if (mode === 'start') {
  if (!existsSync(envFile)) throw new Error('Run npm run setup first.');
  const config = parseEnv(readFileSync(envFile, 'utf8'));
  const api = spawn(process.execPath, ['dist/main.js'], {
    cwd: 'backend',
    stdio: 'inherit',
    env: { ...process.env, ...config, NODE_ENV: 'development', PORT: '35897' },
  });
  const ui = spawn(process.execPath, ['.output/server/index.mjs'], {
    cwd: 'admin',
    stdio: 'inherit',
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: '35898',
      NUXT_HOST: '127.0.0.1',
      NITRO_HOST: '127.0.0.1',
      NITRO_PORT: '35898',
      NUXT_PUBLIC_API_BASE: '/api',
      NUXT_API_INTERNAL_BASE: 'http://127.0.0.1:35897/api',
    },
  });
  function stop() {
    for (const child of [api, ui])
      if (child.exitCode === null && !child.killed) child.kill();
  }
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, stop);
  for (const child of [api, ui])
    child.once('exit', (code) => {
      if (code) process.exitCode = code;
      stop();
    });
} else if (mode === 'demo') {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The demo seed refuses to run when NODE_ENV is production.');
  }
  if (!existsSync(envFile)) throw new Error('Run npm run setup first.');
  const config = parseEnv(readFileSync(envFile, 'utf8'));
  if (!config.DATABASE_URL) throw new Error('DATABASE_URL is missing from backend/.env.');
  const database = new URL(config.DATABASE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(database.hostname)) {
    throw new Error('The local demo command only supports a localhost database.');
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL !== config.DATABASE_URL) {
    throw new Error('DATABASE_URL conflicts with backend/.env');
  }
  process.env.DATABASE_URL = config.DATABASE_URL;
  npm('backend', 'run', 'demo');
}
