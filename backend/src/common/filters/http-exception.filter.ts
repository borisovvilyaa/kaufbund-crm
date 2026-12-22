import { recordServerFailure } from '../operational-alerts.js';
import { randomUUID } from 'node:crypto';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message: string | string[] = 'Internal server error';
    let code: string | undefined;
    let fieldErrors: Record<string, string[]> | undefined;
    let error = 'Internal Server Error';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
        error = exception.name;
      } else if (typeof body === 'object' && body !== null) {
        const obj = body as Record<string, unknown>;
        message = (obj.message as string | string[]) ?? message;
        if (typeof obj.code === 'string') code = obj.code;
        fieldErrors = obj.fieldErrors as typeof fieldErrors;
        error = (obj.error as string) ?? exception.name;
      }
    } else if (exception instanceof Error) {
      message = 'Internal server error';
    }

    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      error = 'Too Many Requests';
      message = 'Слишком много запросов. Подождите немного и повторите.';
    }

    const responseRequestId = response.getHeader('X-Request-Id');
    const requestId = typeof responseRequestId === 'string' ? responseRequestId : randomUUID();
    response.setHeader('X-Request-Id', requestId);
    if (status >= 500) {
      recordServerFailure();
      this.logger.error({ status, requestId, exception: exception instanceof Error ? exception.name : undefined });
    }

    response.status(status).json({
      statusCode: status,
      error,
      message,
      code: code ?? (Array.isArray(message) ? 'VALIDATION_ERROR' : HttpStatus[status] ?? `HTTP_${status}`),
      fieldErrors: fieldErrors ?? {},
      requestId,
      timestamp: new Date().toISOString(),
    });
  }
}
