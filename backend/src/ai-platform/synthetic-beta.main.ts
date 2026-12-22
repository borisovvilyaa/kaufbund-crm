import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from '../app.module.js';

const betaUserId = '70000000-0000-4000-8000-000000000001';

function assertSyntheticEnvironment() {
  const url = new URL(process.env.DATABASE_URL ?? 'http://invalid.local');
  const allowedUsers = (process.env.AI_V2_PRIVATE_BETA_USER_IDS ?? '')
    .split(',')
    .map((id) => id.trim());
  if (
    process.env.AI_V2_ISOLATED_BETA !== '1' || process.env.NODE_ENV !== 'test' ||
    process.env.AI_PLATFORM_V2_ENABLED !== 'true' ||
    process.env.AI_PLATFORM_V2_PRODUCTION_ALLOWED !== 'false' ||
    process.env.AI_PLATFORM_V2_GATE_B_ENABLED !== 'false' ||
    process.env.AI_V2_RETENTION_APPROVED !== 'false' ||
    process.env.AI_V2_OPENAI_BUSINESS_DATA_ENABLED !== 'false' ||
    process.env.AI_V2_PROVIDER !== 'openai' || !process.env.OPENAI_API_KEY ||
    !(process.env.AI_V2_OPENAI_MODEL || process.env.OPENAI_MODEL) ||
    url.protocol !== 'postgresql:' || url.hostname !== '127.0.0.1' ||
    url.port !== '55433' || url.pathname !== '/ai_v2_private_beta' ||
    url.username !== 'ai_v2_private_beta' || url.password !== 'ai_v2_private_beta_only' ||
    !allowedUsers.includes(betaUserId)
  ) {
    throw new Error('Refusing private-beta boot outside the synthetic OpenAI/disposable-PostgreSQL environment.');
  }
}

assertSyntheticEnvironment();
const app = await NestFactory.create<NestExpressApplication>(AppModule, {
  logger: ['error', 'warn', 'log'],
});
const config = app.get(ConfigService);
if (config.get<boolean>('aiPlatformV2.gateBEnabled', false)) {
  throw new Error('Refusing synthetic beta boot while Gate B is enabled.');
}
if (!config.get<boolean>('aiPlatformV2.isolatedSyntheticBetaEgress', false)) {
  throw new Error('Refusing synthetic beta boot without the exact disposable-database egress gate.');
}
app.setGlobalPrefix('api');
app.enableCors({ origin: 'http://127.0.0.1:3101', credentials: true });
app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
await app.listen(3100, '127.0.0.1');
process.stdout.write('Synthetic private beta API ready at http://127.0.0.1:3100/api\n');
process.stdout.write('Synthetic test account: ai-beta-test@local.invalid / Synthetic-Beta-Only-2026!\n');

let shuttingDown = false;
const shutdown = async () => {
  if (shuttingDown) return;
  shuttingDown = true;
  await app.close();
};
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
