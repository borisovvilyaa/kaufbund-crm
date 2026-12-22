import {
  Controller,
  Get,
  Headers,
  Param,
  Post,
  ParseUUIDPipe,
  Sse,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { AiPermissionsGuard } from '../authorization/ai-permissions.guard.js';
import { AllowAiDuringShutdown, RequireAiPermissions } from '../authorization/ai-permissions.decorator.js';
import { AiRunQueryService } from '../runs/ai-run-query.service.js';

@Controller('ai/v2/runs')
@UseGuards(AiPermissionsGuard)
@RequireAiPermissions()
export class AiRunsController {
  constructor(private readonly runs: AiRunQueryService) {}

  @Get(':runId')
  get(
    @CurrentUser() user: AuthUser,
    @Param('runId', new ParseUUIDPipe()) runId: string,
  ) {
    return this.runs.get(user.id, runId);
  }

  @Post(':runId/cancel')
  @AllowAiDuringShutdown()
  cancel(
    @CurrentUser() user: AuthUser,
    @Param('runId', new ParseUUIDPipe()) runId: string,
  ) {
    return this.runs.cancel(user.id, runId);
  }

  @Sse(':runId/events')
  events(
    @CurrentUser() user: AuthUser,
    @Param('runId', new ParseUUIDPipe()) runId: string,
    @Headers('last-event-id') lastEventId?: string,
  ) {
    return this.runs.events(user.id, runId, lastEventId);
  }
}
