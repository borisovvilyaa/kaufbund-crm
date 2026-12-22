import {
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Body,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { AuthUser } from '../../auth/types/auth-user.type.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import { PERMISSIONS } from '../../common/constants/permissions.js';
import { AiPermissionsGuard } from '../authorization/ai-permissions.guard.js';
import { RequireAiPermissions } from '../authorization/ai-permissions.decorator.js';
import { AiRuntimeSettingsService } from '../admin/ai-runtime-settings.service.js';
import { AiAdminService } from '../admin/ai-admin.service.js';
import { CreateInstructionDraftDto } from '../dto/create-instruction-draft.dto.js';
import { CreatePolicyDraftDto } from '../dto/create-policy-draft.dto.js';
import { SetToolEnabledDto } from '../dto/set-tool-enabled.dto.js';
import { AiRetentionService } from '../retention/ai-retention.service.js';
import { CreateRetentionHoldDto } from '../dto/create-retention-hold.dto.js';
import { AiFinancialControlService } from '../finance/ai-financial-control.service.js';
import { UpdateAiDefaultModelDto, UpdateAiFinancialModeDto, UpdateAiBudgetPolicyDto } from '../dto/update-ai-budget-policy.dto.js';
import { UpsertAiProviderModelDto } from '../dto/upsert-ai-provider-model.dto.js';
import { ReconcileAiBudgetDto } from '../dto/reconcile-ai-budget.dto.js';
import { OpenAiResponsesProvider } from '../providers/openai-responses.provider.js';

@Controller('ai/v2/admin')
@UseGuards(AiPermissionsGuard)
@RequireAiPermissions(PERMISSIONS.AI_ADMIN)
export class AiAdminController {
  constructor(
    private readonly admin: AiAdminService,
    private readonly retention: AiRetentionService,
    private readonly finance: AiFinancialControlService,
    private readonly openAi: OpenAiResponsesProvider,
    private readonly runtimeSettings: AiRuntimeSettingsService,
  ) {}

  @Get('runtime-settings')
  getRuntimeSettings() {
    return this.runtimeSettings.view();
  }

  @Patch('runtime-settings')
  updateRuntimeSettings(@CurrentUser() user: AuthUser, @Body() input: unknown) {
    return this.runtimeSettings.update(user.id, input);
  }

  @Get('overview')
  overview(@CurrentUser() user: AuthUser) {
    return this.admin.overview(user.id);
  }

  @Get('tools')
  tools() {
    return this.admin.tools();
  }

  @Patch('tools/:name/enabled')
  setToolEnabled(
    @CurrentUser() user: AuthUser,
    @Param('name') name: string,
    @Body() dto: SetToolEnabledDto,
  ) {
    return this.admin.setToolEnabled(user.id, name, dto.enabled);
  }

  @Get('providers')
  providers() {
    return this.admin.providers();
  }

  @Get('instructions')
  instructions() {
    return this.admin.instructionVersions();
  }

  @Post('instructions')
  createInstructionDraft(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateInstructionDraftDto,
  ) {
    return this.admin.createInstructionDraft(user.id, dto.content);
  }

  @Get('policies')
  policies() {
    return this.admin.policyVersions();
  }

  @Post('policies')
  createPolicyDraft(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreatePolicyDraftDto,
  ) {
    return this.admin.createPolicyDraft(user.id, dto.config);
  }

  @Get('approvals')
  approvals(@CurrentUser() user: AuthUser) {
    return this.admin.approvals(user.id);
  }

  @Get('tasks')
  tasks(@CurrentUser() user: AuthUser, @Query('limit') limit?: string) {
    return this.admin.tasks(user.id, Number(limit ?? 50));
  }

  @Get('runs')
  runs(@CurrentUser() user: AuthUser, @Query('limit') limit?: string) {
    return this.admin.runs(user.id, Number(limit ?? 50));
  }

  @Get('runs/:runId/trace')
  trace(
    @CurrentUser() user: AuthUser,
    @Param('runId', new ParseUUIDPipe()) runId: string,
  ) {
    return this.admin.trace(user.id, runId);
  }

  @Get('evaluations')
  evaluations(@CurrentUser() user: AuthUser) {
    return this.admin.evaluations(user.id);
  }

  @Get('finance')
  financeOverview() {
    return this.finance.ownerOverview();
  }

  @Get('finance/execution-metrics')
  executionMetrics() {
    return this.finance.executionMetrics();
  }

  @Patch('finance/mode')
  updateFinanceMode(@CurrentUser() user: AuthUser, @Body() dto: UpdateAiFinancialModeDto) {
    return this.finance.updateMode(user.id, dto.financialMode);
  }

  @Patch('finance/model')
  updateDefaultModel(@CurrentUser() user: AuthUser, @Body() dto: UpdateAiDefaultModelDto) {
    return this.finance.updateDefaultModel(user.id, dto.selectedModel);
  }

  @Patch('finance/policy')
  updateFinancePolicy(@CurrentUser() user: AuthUser, @Body() dto: UpdateAiBudgetPolicyDto) {
    return this.finance.updatePolicy(user.id, dto);
  }

  @Post('finance/models')
  upsertProviderModel(@CurrentUser() user: AuthUser, @Body() dto: UpsertAiProviderModelDto) {
    return this.openAi.verifyModelAvailable(dto.modelAlias)
      .then(() => this.finance.upsertModel(user.id, dto));
  }

  @Get('finance/reservations')
  financeReservations(@Query('status') status?: string) {
    return this.finance.reservations(status === 'SETTLED');
  }

  @Post('finance/reservations/:id/reconcile')
  reconcileReservation(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ReconcileAiBudgetDto) {
    return this.finance.reconcileUnknown(id, user.id, dto.actualUsd, dto.evidenceReference);
  }

  @Post('finance/reservations/:id/adjust')
  adjustReservation(@CurrentUser() user: AuthUser, @Param('id', new ParseUUIDPipe()) id: string, @Body() dto: ReconcileAiBudgetDto) {
    return this.finance.adjustSettled(id, user.id, dto.actualUsd, dto.evidenceReference);
  }

  @Get('retention/events')
  retentionEvents() {
    return this.retention.recentEvents();
  }

  @Post('retention/dry-run')
  retentionDryRun() {
    return this.retention.dryRun();
  }

  @Post('retention/run')
  retentionRun() {
    return this.retention.runCleanup(false);
  }

  @Post('retention/holds')
  createRetentionHold(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateRetentionHoldDto,
  ) {
    return this.admin.createRetentionHold(user.id, dto);
  }

  @Post('retention/holds/:conversationId/release')
  releaseRetentionHold(
    @CurrentUser() user: AuthUser,
    @Param('conversationId', new ParseUUIDPipe()) conversationId: string,
  ) {
    return this.admin.releaseRetentionHold(user.id, conversationId);
  }
}
