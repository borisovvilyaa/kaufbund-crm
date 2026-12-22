import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule, type SwaggerDocumentOptions } from '@nestjs/swagger';
import { ApiErrorDto } from './common/dto/api-error.dto.js';

export function createApiDocument(app: INestApplication, options?: SwaggerDocumentOptions) {
  const config = new DocumentBuilder()
    .setTitle('Store Management API')
    .setDescription('Backend API for store management')
    .setVersion('1.0')
    .addBearerAuth()
    .addGlobalResponse({ status: 'default', description: 'API error', type: ApiErrorDto })
    .build();

  return SwaggerModule.createDocument(app, config, options);
}
