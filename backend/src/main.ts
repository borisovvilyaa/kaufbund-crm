import { randomUUID } from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule } from '@nestjs/swagger';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { ApiValidationPipe } from './common/dto/api-validation.pipe.js';
import { createApiDocument } from './api-document.js';
import { AppModule } from './app.module.js';

async function bootstrap() {
  if (
    process.env.AI_V2_ISOLATED_BETA === '1' ||
    process.env.AI_V2_OPENAI_ISOLATED_TEST === '1'
  ) {
    throw new Error(
      'Synthetic AI markers are only allowed through the isolated beta/test entrypoint.',
    );
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ['error', 'warn', 'log'],
  });

  const config = app.get(ConfigService);
  const prefix = config.get<string>('apiPrefix', 'api');
  const port = config.get<number>('port', 3000);
  const host = config.get<string>('host', '127.0.0.1');
  const bodyLimit = config.get<string>('bodyLimit', '1mb');
  const corsOrigins = config.get<string[]>('corsOrigins', ['*']);
  const isProduction = config.get<string>('nodeEnv') === 'production';
  const jwtSecret = config.getOrThrow<string>('jwt.secret');
  const contentSecurityPolicy = [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `img-src 'self' data: blob:${isProduction ? '' : ' http:'} https:`,
    "style-src 'self' 'unsafe-inline' https:",
    `script-src 'self'${isProduction ? '' : " 'unsafe-inline'"}`,
    "font-src 'self' data: https:",
    "connect-src 'self'",
  ].join('; ');

  if (
    isProduction &&
    (jwtSecret === 'dev-secret-change-me' || jwtSecret.length < 32)
  ) {
    throw new Error('JWT_SECRET must be explicitly configured with at least 32 characters in production.');
  }

  if (corsOrigins.includes('*')) {
    throw new Error(
      'CORS_ORIGINS must list explicit trusted origins; wildcard CORS is disabled.',
    );
  }

  app.setGlobalPrefix(prefix);
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Request-Id', randomUUID());
    response.setHeader('Content-Security-Policy', contentSecurityPolicy);
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.useBodyParser('json', { limit: bodyLimit });

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  });

  // Cookie-authenticated state changes must come from the trusted admin origin.
  app.use((request: Request, _response: Response, next: NextFunction) => {
    const method = request.method.toUpperCase();
    const changesState = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);
    const hasSessionCookie = request.headers.cookie
      ?.split(';')
      .some((part: string) => part.trim().startsWith('mks_admin_session='));
    const origin = request.headers.origin;

    if (
      changesState &&
      hasSessionCookie &&
      (!origin || !corsOrigins.includes(origin))
    ) {
      next(new ForbiddenException('Untrusted request origin'));
      return;
    }

    // Browser login is also restricted when an Origin header is present.
    if (
      request.path.endsWith('/auth/login') &&
      origin &&
      !corsOrigins.includes(origin)
    ) {
      next(new ForbiddenException('Untrusted request origin'));
      return;
    }
    next();
  });

  app.useGlobalPipes(
    new ApiValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  if (!isProduction) {
    const document = createApiDocument(app);
    SwaggerModule.setup(`${prefix}/docs`, app, document);
  }

  app.enableShutdownHooks();
  await app.listen(port, host);
  console.log(`API listening on http://localhost:${port}/${prefix}`);
  if (!isProduction)
    console.log(`Swagger: http://localhost:${port}/${prefix}/docs`);
}

await bootstrap();
