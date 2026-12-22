import { BadRequestException, ValidationPipe, type ValidationError } from '@nestjs/common';

export class ApiValidationPipe extends ValidationPipe {
  override createExceptionFactory() {
    return (errors: ValidationError[] = []) => {
      const budget = { remaining: this.maxErrorMessagesLength, isExceeded: false };
      const boundedErrors = this.limitValidationErrors(errors, budget);
      const message = this.flattenValidationErrors(boundedErrors);
      const fieldErrors = this.groupValidationErrors(
        boundedErrors, '', Object.create(null) as Record<string, string[]>,
      );
      if (budget.isExceeded) message.push('Further validation errors were omitted');
      return new BadRequestException({
        error: 'Bad Request',
        message,
        code: 'VALIDATION_ERROR',
        fieldErrors,
      });
    };
  }
}
