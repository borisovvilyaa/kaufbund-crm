import {
  Controller,
  Body,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { AiPermissionsGuard } from '../authorization/ai-permissions.guard.js';
import { RequireAiPermissions } from '../authorization/ai-permissions.decorator.js';
import { AiApprovalService } from '../approvals/ai-approval.service.js';
import { ApproveDraftOrderDto } from '../dto/approve-draft-order.dto.js';

@Controller('ai/v2/approvals')
@UseGuards(AiPermissionsGuard)
@RequireAiPermissions()
export class AiApprovalsController {
  constructor(private readonly approvals: AiApprovalService) {}

  @Post(':approvalId/approve')
  approve(
    @CurrentUser() user: AuthUser,
    @Param('approvalId', new ParseUUIDPipe()) approvalId: string,
    @Body() dto: ApproveDraftOrderDto,
  ) {
    return this.approvals.approve(approvalId, user.id, dto);
  }

  @Post(':approvalId/undo')
  undo(@CurrentUser() user: AuthUser, @Param('approvalId', new ParseUUIDPipe()) id:string, @Body() dto:ApproveDraftOrderDto) {
    return this.approvals.undo(id,user.id,dto);
  }

  @Post(':approvalId/reject')
  reject(
    @CurrentUser() user: AuthUser,
    @Param('approvalId', new ParseUUIDPipe()) approvalId: string,
    @Body() dto: ApproveDraftOrderDto,
  ) {
    return this.approvals.reject(approvalId, user.id, dto);
  }
}
