import { AiWorkspaceController, DigestService } from './api/ai-workspace.controller.js';
import { BrandsModule } from '../brands/brands.module.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { ImagesModule } from '../images/images.module.js';
import { PermissionsModule } from '../permissions/permissions.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { UsersModule } from '../users/users.module.js';
import { AiCrmToolsService } from './tools/ai-crm-tools.service.js';
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module.js';
import { ClientsModule } from '../clients/clients.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { OrdersModule } from '../orders/orders.module.js';
import { ProductsModule } from '../products/products.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { AiPlatformAvailabilityService } from './ai-platform-availability.service.js';
import { AiConversationsController } from './api/ai-conversations.controller.js';
import { AiRunsController } from './api/ai-runs.controller.js';
import { AiAdminController } from './api/ai-admin.controller.js';
import { AiRuntimeSettingsService } from './admin/ai-runtime-settings.service.js';
import { AiAdminService } from './admin/ai-admin.service.js';
import { AiAuthorizationService } from './authorization/ai-authorization.service.js';
import { AiPermissionsGuard } from './authorization/ai-permissions.guard.js';
import { AiContextService } from './context/ai-context.service.js';
import { AiConversationService } from './conversations/ai-conversation.service.js';
import { AiRunEventService } from './observability/ai-run-event.service.js';
import { AiRunQueryService } from './runs/ai-run-query.service.js';
import { AiApprovalsController } from './api/ai-approvals.controller.js';
import { AiApprovalService } from './approvals/ai-approval.service.js';
import { AiOrchestratorService } from './orchestration/ai-orchestrator.service.js';
import { AiAgentContextBuilderService } from './orchestration/ai-agent-context-builder.service.js';
import { AiAgentRuntimeService } from './orchestration/ai-agent-runtime.service.js';
import { AI_AGENT_PROVIDER } from './providers/ai-agent-provider.interface.js';
import { OpenAiResponsesProvider } from './providers/openai-responses.provider.js';
import { SyntheticAgentProvider } from './providers/synthetic-agent.provider.js';
import { AiTaskWorkerService } from './tasks/ai-task-worker.service.js';
import { AiCommercialProposalService } from './tools/ai-commercial-proposal.service.js';
import { AiWorkingObjectsService } from './tools/ai-working-objects.service.js';
import { AiBusinessToolsService } from './tools/ai-business-tools.service.js';
import { AiToolExecutorService } from './tools/ai-tool-executor.service.js';
import { AiToolRegistryService } from './tools/ai-tool-registry.service.js';
import { AiRetentionService } from './retention/ai-retention.service.js';
import { AiFinancialControlService } from './finance/ai-financial-control.service.js';

@Module({
  imports: [
    AuthModule,
    ProductsModule,
    ClientsModule,
    OrdersModule,
    InventoryModule,
    PricingModule,
    BrandsModule,
    CategoriesModule,
    ImagesModule,
    PermissionsModule,
    SettingsModule,
    UsersModule,
  ],
  controllers: [
    AiWorkspaceController,
    AiConversationsController,
    AiRunsController,
    AiAdminController,
    AiApprovalsController,
  ],
  providers: [
    DigestService,
    AiPlatformAvailabilityService,
    AiAdminService,
    AiRuntimeSettingsService,
    AiRetentionService,
    AiFinancialControlService,
    AiAuthorizationService,
    AiPermissionsGuard,
    AiConversationService,
    AiContextService,
    AiRunEventService,
    AiRunQueryService,
    AiApprovalService,
    AiAgentContextBuilderService,
    AiAgentRuntimeService,
    AiOrchestratorService,
    AiTaskWorkerService,
    AiBusinessToolsService,
    AiCrmToolsService,
    AiWorkingObjectsService,
    AiCommercialProposalService,
    AiToolRegistryService,
    AiToolExecutorService,
    OpenAiResponsesProvider,
    SyntheticAgentProvider,
    {
      provide: AI_AGENT_PROVIDER,
      inject: [ConfigService, OpenAiResponsesProvider, SyntheticAgentProvider],
      useFactory: (config: ConfigService, openai: OpenAiResponsesProvider, synthetic: SyntheticAgentProvider) => {
        const selected = config.get<string>('aiPlatformV2.provider', 'openai');
        if (selected === 'openai') return openai;
        if (selected === 'synthetic' && config.get<string>('nodeEnv') !== 'production') return synthetic;
        if (selected !== 'synthetic') {
          throw new Error('Unsupported AI V2 provider; no implicit fallback is available');
        }
        throw new Error('Synthetic AI V2 provider is forbidden in production');
      },
    },
  ],
  exports: [AiConversationService, AiContextService, AiAuthorizationService],
})
export class AiPlatformModule {}
