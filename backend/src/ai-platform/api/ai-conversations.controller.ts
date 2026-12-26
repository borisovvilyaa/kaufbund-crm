import { defer, finalize } from 'rxjs';
import type { NestInterceptor } from '@nestjs/common';
import { ServiceUnavailableException } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { FILE_LIMIT, attachmentStorage } from '../conversations/ai-file.js';
import {
  UploadedFiles,
  UseInterceptors,
  Body,
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { AiPermissionsGuard } from '../authorization/ai-permissions.guard.js';
import { RequireAiPermissions } from '../authorization/ai-permissions.decorator.js';
import { AiConversationService } from '../conversations/ai-conversation.service.js';
import { CreateConversationDto } from '../dto/create-conversation.dto.js';
import { ListConversationsDto } from '../dto/list-conversations.dto.js';
import { RenameConversationDto } from '../dto/rename-conversation.dto.js';
import { SendMessageDto } from '../dto/send-message.dto.js';

// Bound memory used by multipart buffering and parser processes per API instance.
let uploads = 0;
const uploadCapacity: NestInterceptor = {
  intercept(context, next) {
    if (!context.switchToHttp().getRequest().is('multipart/form-data'))
      return next.handle();
    if (uploads >= 2)
      throw new ServiceUnavailableException(
        'File processing busy. Please retry shortly.',
      );
    uploads++;
    return defer(() => next.handle()).pipe(
      finalize(() => {
        uploads--;
      }),
    );
  },
};

@Controller('ai/v2/conversations')
@UseGuards(AiPermissionsGuard)
@RequireAiPermissions()
export class AiConversationsController {
  constructor(private readonly conversations: AiConversationService) {}

  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateConversationDto) {
    return this.conversations.create(user.id, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: ListConversationsDto) {
    return this.conversations.list(user.id, query);
  }

  @Get(':conversationId')
  get(
    @CurrentUser() user: AuthUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Query('before') before?: string,
  ) {
    const beforeSequence = before === undefined ? undefined : Number(before);
    if (
      beforeSequence !== undefined &&
      (!Number.isSafeInteger(beforeSequence) || beforeSequence < 1)
    ) {
      throw new BadRequestException(
        'before must be a positive sequence number',
      );
    }
    return this.conversations.get(user.id, conversationId, beforeSequence);
  }

  @Post(':conversationId/messages')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @UseInterceptors(
    uploadCapacity,
    FilesInterceptor('file', 10, {
      storage: attachmentStorage,
      limits: {
        fileSize: FILE_LIMIT + 1,
        files: 10,
        fields: 30,
        fieldSize: 50000,
      },
    }),
  )
  sendMessage(
    @CurrentUser() user: AuthUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Body() dto: SendMessageDto,
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    return this.conversations.acceptMessage(user.id, conversationId, dto, files);
  }

  @Patch(':conversationId')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  rename(
    @CurrentUser() user: AuthUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
    @Body() dto: RenameConversationDto,
  ) {
    return this.conversations.rename(user.id, conversationId, dto);
  }

  @Delete(':conversationId')
  requestDelete(
    @CurrentUser() user: AuthUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
  ) {
    return this.conversations.requestDelete(user.id, conversationId);
  }
}
