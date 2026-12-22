-- CreateTable
CREATE TABLE "AiV2Conversation" (
    "id" UUID NOT NULL,
    "ownerUserId" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 0,
    "activeRunId" UUID,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiV2Conversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2Message" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "runId" UUID,
    "clientMessageId" UUID,
    "normalizedRequestHash" VARCHAR(64),
    "sequence" INTEGER NOT NULL,
    "role" VARCHAR(24) NOT NULL,
    "content" JSONB NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'COMPLETED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiV2Message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2ConversationContext" (
    "conversationId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "summary" TEXT,
    "activeResultSetIds" JSONB NOT NULL DEFAULT '[]',
    "activeEntityReferenceIds" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "AiV2ConversationContext_pkey" PRIMARY KEY ("conversationId")
);

-- CreateTable
CREATE TABLE "AiV2ResultSet" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "sourceExecutionId" UUID,
    "querySummary" VARCHAR(500) NOT NULL,
    "entityType" VARCHAR(40) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "AiV2ResultSet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2ResultSetItem" (
    "id" UUID NOT NULL,
    "resultSetId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "entityType" VARCHAR(40) NOT NULL,
    "entityId" UUID NOT NULL,
    "safeSnapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiV2ResultSetItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2EntityReference" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "resultSetItemId" UUID,
    "entityType" VARCHAR(40) NOT NULL,
    "entityId" UUID NOT NULL,
    "referenceKey" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "AiV2EntityReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2Run" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "actorUserId" UUID NOT NULL,
    "triggerMessageId" UUID NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'QUEUED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "nextEventSequence" INTEGER NOT NULL DEFAULT 1,
    "providerAlias" VARCHAR(100),
    "modelAlias" VARCHAR(100),
    "instructionVersion" INTEGER,
    "correlationId" UUID NOT NULL,
    "usage" JSONB,
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "errorCode" VARCHAR(80),

    CONSTRAINT "AiV2Run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2RunEvent" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "eventType" VARCHAR(48) NOT NULL,
    "safePayload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiV2RunEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2Task" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'QUEUED',
    "currentStage" VARCHAR(32) NOT NULL DEFAULT 'UNDERSTAND',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseOwner" VARCHAR(120),
    "leaseUntil" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "cancelRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),

    CONSTRAINT "AiV2Task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2TaskStep" (
    "id" UUID NOT NULL,
    "taskId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "stepKey" VARCHAR(120) NOT NULL,
    "plannedToolId" UUID,
    "plannedToolVersion" INTEGER,
    "dependsOn" JSONB NOT NULL DEFAULT '[]',
    "status" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    "attempt" INTEGER NOT NULL DEFAULT 0,
    "idempotencyKey" VARCHAR(180) NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "aiV2ToolDefinitionId" UUID,
    "aiV2ToolDefinitionVersion" INTEGER,

    CONSTRAINT "AiV2TaskStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2ToolDefinition" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "inputSchema" JSONB NOT NULL,
    "outputSchema" JSONB NOT NULL,
    "risk" VARCHAR(24) NOT NULL,
    "outputFields" JSONB NOT NULL,
    "handlerKey" VARCHAR(100) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiV2ToolDefinition_pkey" PRIMARY KEY ("id","version")
);

-- CreateTable
CREATE TABLE "AiV2ToolRequiredPermission" (
    "toolId" UUID NOT NULL,
    "toolVersion" INTEGER NOT NULL,
    "permissionId" UUID NOT NULL,

    CONSTRAINT "AiV2ToolRequiredPermission_pkey" PRIMARY KEY ("toolId","toolVersion","permissionId")
);

-- CreateTable
CREATE TABLE "AiV2ToolExecution" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "taskStepId" UUID,
    "toolId" UUID NOT NULL,
    "toolVersion" INTEGER NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'PENDING',
    "inputSafe" JSONB NOT NULL,
    "outputSafe" JSONB,
    "errorCode" VARCHAR(80),
    "durationMs" INTEGER,
    "idempotencyKey" VARCHAR(180) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AiV2ToolExecution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2Approval" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "toolExecutionId" UUID NOT NULL,
    "requestedByUserId" UUID NOT NULL,
    "decidedByUserId" UUID,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "payloadHash" VARCHAR(64) NOT NULL,
    "payloadSnapshot" JSONB NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiV2Approval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2ProviderConfig" (
    "id" UUID NOT NULL,
    "providerType" VARCHAR(60) NOT NULL,
    "modelAlias" VARCHAR(100) NOT NULL,
    "credentialRef" VARCHAR(255),
    "endpointRef" VARCHAR(255),
    "limits" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiV2ProviderConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2InstructionVersion" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "createdById" UUID NOT NULL,
    "publishedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "AiV2InstructionVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2PolicyVersion" (
    "id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activeAt" TIMESTAMP(3),
    "retiredAt" TIMESTAMP(3),

    CONSTRAINT "AiV2PolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2EvaluationCase" (
    "id" UUID NOT NULL,
    "suite" VARCHAR(100) NOT NULL,
    "version" INTEGER NOT NULL,
    "input" JSONB NOT NULL,
    "expected" JSONB NOT NULL,
    "synthetic" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiV2EvaluationCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2EvaluationRun" (
    "id" UUID NOT NULL,
    "suite" VARCHAR(100) NOT NULL,
    "providerAlias" VARCHAR(100),
    "modelAlias" VARCHAR(100),
    "instructionVersion" INTEGER,
    "status" VARCHAR(32) NOT NULL DEFAULT 'QUEUED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AiV2EvaluationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiV2EvaluationResult" (
    "id" UUID NOT NULL,
    "evaluationCaseId" UUID NOT NULL,
    "evaluationRunId" UUID NOT NULL,
    "actual" JSONB,
    "metrics" JSONB,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiV2EvaluationResult_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Conversation_activeRunId_key" ON "AiV2Conversation"("activeRunId");

-- CreateIndex
CREATE INDEX "AiV2Conversation_ownerUserId_lastMessageAt_idx" ON "AiV2Conversation"("ownerUserId", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "AiV2Conversation_expiresAt_idx" ON "AiV2Conversation"("expiresAt");

-- CreateIndex
CREATE INDEX "AiV2Conversation_ownerUserId_deletedAt_lastMessageAt_idx" ON "AiV2Conversation"("ownerUserId", "deletedAt", "lastMessageAt" DESC);

-- CreateIndex
CREATE INDEX "AiV2Message_conversationId_sequence_idx" ON "AiV2Message"("conversationId", "sequence");

-- CreateIndex
CREATE INDEX "AiV2Message_createdAt_idx" ON "AiV2Message"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Message_conversationId_clientMessageId_key" ON "AiV2Message"("conversationId", "clientMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Message_conversationId_sequence_key" ON "AiV2Message"("conversationId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2ResultSet_sourceExecutionId_key" ON "AiV2ResultSet"("sourceExecutionId");

-- CreateIndex
CREATE INDEX "AiV2ResultSet_conversationId_createdAt_idx" ON "AiV2ResultSet"("conversationId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AiV2ResultSet_expiresAt_idx" ON "AiV2ResultSet"("expiresAt");

-- CreateIndex
CREATE INDEX "AiV2ResultSet_runId_idx" ON "AiV2ResultSet"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2ResultSetItem_resultSetId_position_key" ON "AiV2ResultSetItem"("resultSetId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2ResultSetItem_resultSetId_entityType_entityId_key" ON "AiV2ResultSetItem"("resultSetId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX "AiV2EntityReference_conversationId_entityType_referenceKey_idx" ON "AiV2EntityReference"("conversationId", "entityType", "referenceKey");

-- CreateIndex
CREATE INDEX "AiV2EntityReference_expiresAt_idx" ON "AiV2EntityReference"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Run_triggerMessageId_key" ON "AiV2Run"("triggerMessageId");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Run_correlationId_key" ON "AiV2Run"("correlationId");

-- CreateIndex
CREATE INDEX "AiV2Run_conversationId_createdAt_idx" ON "AiV2Run"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "AiV2Run_status_createdAt_idx" ON "AiV2Run"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Run_actorUserId_idempotencyKey_key" ON "AiV2Run"("actorUserId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "AiV2RunEvent_createdAt_idx" ON "AiV2RunEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2RunEvent_runId_sequence_key" ON "AiV2RunEvent"("runId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Task_runId_key" ON "AiV2Task"("runId");

-- CreateIndex
CREATE INDEX "AiV2Task_status_availableAt_idx" ON "AiV2Task"("status", "availableAt");

-- CreateIndex
CREATE INDEX "AiV2Task_status_leaseUntil_idx" ON "AiV2Task"("status", "leaseUntil");

-- CreateIndex
CREATE INDEX "AiV2TaskStep_taskId_status_idx" ON "AiV2TaskStep"("taskId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2TaskStep_taskId_stepKey_key" ON "AiV2TaskStep"("taskId", "stepKey");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2TaskStep_taskId_sequence_key" ON "AiV2TaskStep"("taskId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2TaskStep_taskId_idempotencyKey_key" ON "AiV2TaskStep"("taskId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "AiV2ToolDefinition_enabled_name_idx" ON "AiV2ToolDefinition"("enabled", "name");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2ToolDefinition_name_version_key" ON "AiV2ToolDefinition"("name", "version");

-- CreateIndex
CREATE INDEX "AiV2ToolRequiredPermission_permissionId_idx" ON "AiV2ToolRequiredPermission"("permissionId");

-- CreateIndex
CREATE INDEX "AiV2ToolExecution_runId_createdAt_idx" ON "AiV2ToolExecution"("runId", "createdAt");

-- CreateIndex
CREATE INDEX "AiV2ToolExecution_toolId_status_createdAt_idx" ON "AiV2ToolExecution"("toolId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "AiV2ToolExecution_taskStepId_idx" ON "AiV2ToolExecution"("taskStepId");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2ToolExecution_runId_idempotencyKey_key" ON "AiV2ToolExecution"("runId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2Approval_toolExecutionId_key" ON "AiV2Approval"("toolExecutionId");

-- CreateIndex
CREATE INDEX "AiV2Approval_status_expiresAt_idx" ON "AiV2Approval"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "AiV2Approval_requestedByUserId_status_idx" ON "AiV2Approval"("requestedByUserId", "status");

-- CreateIndex
CREATE INDEX "AiV2ProviderConfig_enabled_providerType_idx" ON "AiV2ProviderConfig"("enabled", "providerType");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2ProviderConfig_providerType_modelAlias_version_key" ON "AiV2ProviderConfig"("providerType", "modelAlias", "version");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2InstructionVersion_version_key" ON "AiV2InstructionVersion"("version");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2PolicyVersion_version_key" ON "AiV2PolicyVersion"("version");

-- CreateIndex
CREATE INDEX "AiV2PolicyVersion_status_activeAt_idx" ON "AiV2PolicyVersion"("status", "activeAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2EvaluationCase_suite_version_key" ON "AiV2EvaluationCase"("suite", "version");

-- CreateIndex
CREATE INDEX "AiV2EvaluationRun_suite_createdAt_idx" ON "AiV2EvaluationRun"("suite", "createdAt");

-- CreateIndex
CREATE INDEX "AiV2EvaluationRun_status_createdAt_idx" ON "AiV2EvaluationRun"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AiV2EvaluationResult_evaluationRunId_status_idx" ON "AiV2EvaluationResult"("evaluationRunId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AiV2EvaluationResult_evaluationCaseId_evaluationRunId_key" ON "AiV2EvaluationResult"("evaluationCaseId", "evaluationRunId");

-- AddForeignKey
ALTER TABLE "AiV2Conversation" ADD CONSTRAINT "AiV2Conversation_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Conversation" ADD CONSTRAINT "AiV2Conversation_activeRunId_fkey" FOREIGN KEY ("activeRunId") REFERENCES "AiV2Run"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Message" ADD CONSTRAINT "AiV2Message_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Message" ADD CONSTRAINT "AiV2Message_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiV2Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ConversationContext" ADD CONSTRAINT "AiV2ConversationContext_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ResultSet" ADD CONSTRAINT "AiV2ResultSet_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ResultSet" ADD CONSTRAINT "AiV2ResultSet_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiV2Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ResultSet" ADD CONSTRAINT "AiV2ResultSet_sourceExecutionId_fkey" FOREIGN KEY ("sourceExecutionId") REFERENCES "AiV2ToolExecution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ResultSetItem" ADD CONSTRAINT "AiV2ResultSetItem_resultSetId_fkey" FOREIGN KEY ("resultSetId") REFERENCES "AiV2ResultSet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2EntityReference" ADD CONSTRAINT "AiV2EntityReference_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2EntityReference" ADD CONSTRAINT "AiV2EntityReference_resultSetItemId_fkey" FOREIGN KEY ("resultSetItemId") REFERENCES "AiV2ResultSetItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Run" ADD CONSTRAINT "AiV2Run_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Run" ADD CONSTRAINT "AiV2Run_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Run" ADD CONSTRAINT "AiV2Run_triggerMessageId_fkey" FOREIGN KEY ("triggerMessageId") REFERENCES "AiV2Message"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2RunEvent" ADD CONSTRAINT "AiV2RunEvent_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiV2Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Task" ADD CONSTRAINT "AiV2Task_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiV2Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2TaskStep" ADD CONSTRAINT "AiV2TaskStep_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "AiV2Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2TaskStep" ADD CONSTRAINT "AiV2TaskStep_aiV2ToolDefinitionId_aiV2ToolDefinitionVersio_fkey" FOREIGN KEY ("aiV2ToolDefinitionId", "aiV2ToolDefinitionVersion") REFERENCES "AiV2ToolDefinition"("id", "version") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ToolDefinition" ADD CONSTRAINT "AiV2ToolDefinition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ToolRequiredPermission" ADD CONSTRAINT "AiV2ToolRequiredPermission_toolId_toolVersion_fkey" FOREIGN KEY ("toolId", "toolVersion") REFERENCES "AiV2ToolDefinition"("id", "version") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ToolRequiredPermission" ADD CONSTRAINT "AiV2ToolRequiredPermission_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "Permission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ToolExecution" ADD CONSTRAINT "AiV2ToolExecution_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiV2Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ToolExecution" ADD CONSTRAINT "AiV2ToolExecution_taskStepId_fkey" FOREIGN KEY ("taskStepId") REFERENCES "AiV2TaskStep"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ToolExecution" ADD CONSTRAINT "AiV2ToolExecution_toolId_toolVersion_fkey" FOREIGN KEY ("toolId", "toolVersion") REFERENCES "AiV2ToolDefinition"("id", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Approval" ADD CONSTRAINT "AiV2Approval_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiV2Run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Approval" ADD CONSTRAINT "AiV2Approval_toolExecutionId_fkey" FOREIGN KEY ("toolExecutionId") REFERENCES "AiV2ToolExecution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Approval" ADD CONSTRAINT "AiV2Approval_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2Approval" ADD CONSTRAINT "AiV2Approval_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2ProviderConfig" ADD CONSTRAINT "AiV2ProviderConfig_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2InstructionVersion" ADD CONSTRAINT "AiV2InstructionVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2InstructionVersion" ADD CONSTRAINT "AiV2InstructionVersion_publishedById_fkey" FOREIGN KEY ("publishedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2PolicyVersion" ADD CONSTRAINT "AiV2PolicyVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2EvaluationResult" ADD CONSTRAINT "AiV2EvaluationResult_evaluationCaseId_fkey" FOREIGN KEY ("evaluationCaseId") REFERENCES "AiV2EvaluationCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiV2EvaluationResult" ADD CONSTRAINT "AiV2EvaluationResult_evaluationRunId_fkey" FOREIGN KEY ("evaluationRunId") REFERENCES "AiV2EvaluationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Register the approved entitlement in the existing RBAC catalog. OWNER/CTO
-- receive an explicit stored grant, but the AI guard checks that row directly.
INSERT INTO "Permission" ("id", "code", "description", "createdAt", "updatedAt")
VALUES (gen_random_uuid(), 'ai.use', 'Use the shared AI Business Assistant', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO UPDATE SET "description" = EXCLUDED."description";

INSERT INTO "RolePermission" ("roleId", "permissionId")
SELECT role."id", permission."id"
FROM "Role" AS role CROSS JOIN "Permission" AS permission
WHERE role."name" IN ('OWNER', 'CTO') AND permission."code" = 'ai.use'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Safe, read-only tools are registered against code-owned handler keys.
INSERT INTO "AiV2ToolDefinition" ("id", "version", "name", "inputSchema", "outputSchema", "risk", "outputFields", "handlerKey", "enabled", "createdById", "createdAt")
VALUES
('00000000-0000-4000-8000-000000000101', 1, 'search_products', '{"type":"object","properties":{"search":{"type":"string","maxLength":100},"clientType":{"type":"string","enum":["BUSINESS","RETAIL"]},"inStock":{"type":"boolean"},"sortBy":{"type":"string","enum":["name","retailPrice","businessPrice"]},"sortOrder":{"type":"string","enum":["asc","desc"]},"limit":{"type":"integer","minimum":1,"maximum":20}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["id","sku","name","description","brand.name","category.name","isActive","currency","price","priceType","quantity","stockObservedAt"]', 'search_products', true, NULL, CURRENT_TIMESTAMP),
('00000000-0000-4000-8000-000000000102', 1, 'get_product', '{"type":"object","required":["productId"],"properties":{"productId":{"type":"string","format":"uuid"},"clientType":{"type":"string","enum":["BUSINESS","RETAIL"]}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["id","sku","name","description","brand.name","category.name","isActive","currency","price","priceType","quantity","stockObservedAt"]', 'get_product', true, NULL, CURRENT_TIMESTAMP),
('00000000-0000-4000-8000-000000000103', 1, 'search_clients', '{"type":"object","required":["search"],"properties":{"search":{"type":"string","maxLength":100}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["id","type","name","companyName","isActive"]', 'search_clients', true, NULL, CURRENT_TIMESTAMP),
('00000000-0000-4000-8000-000000000107', 1, 'get_client', '{"type":"object","required":["clientId"],"properties":{"clientId":{"type":"string","format":"uuid"}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["id","type","name","companyName","isActive"]', 'get_client', true, NULL, CURRENT_TIMESTAMP),
('00000000-0000-4000-8000-000000000104', 1, 'search_orders', '{"type":"object","properties":{"search":{"type":"string","maxLength":100},"clientId":{"type":"string","format":"uuid"}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["id","orderNumber","status","createdAt","subtotal","discountAmount","totalAmount","currency","items.productId","items.productName","items.sku","items.quantity","items.unitPrice","items.lineTotal"]', 'search_orders', true, NULL, CURRENT_TIMESTAMP),
('00000000-0000-4000-8000-000000000108', 1, 'get_order', '{"type":"object","required":["orderId"],"properties":{"orderId":{"type":"string","format":"uuid"}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["id","orderNumber","status","createdAt","subtotal","discountAmount","totalAmount","currency","items.productId","items.productName","items.sku","items.quantity","items.unitPrice","items.lineTotal"]', 'get_order', true, NULL, CURRENT_TIMESTAMP),
('00000000-0000-4000-8000-000000000105', 1, 'get_client_orders', '{"type":"object","required":["clientId"],"properties":{"clientId":{"type":"string","format":"uuid"}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["id","orderNumber","status","createdAt","subtotal","discountAmount","totalAmount","currency","items.productId","items.productName","items.sku","items.quantity","items.unitPrice","items.lineTotal"]', 'get_client_orders', true, NULL, CURRENT_TIMESTAMP),
('00000000-0000-4000-8000-000000000106', 1, 'get_inventory', '{"type":"object","properties":{"search":{"type":"string","maxLength":100},"productId":{"type":"string","format":"uuid"}},"additionalProperties":false}', '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}', 'READ', '["productId","quantity","observedAt"]', 'get_inventory', true, NULL, CURRENT_TIMESTAMP)
ON CONFLICT ("name", "version") DO NOTHING;

INSERT INTO "AiV2ToolRequiredPermission" ("toolId", "toolVersion", "permissionId")
SELECT tool."id", tool."version", permission."id"
FROM (VALUES
  ('search_products', 'products.read'), ('get_product', 'products.read'),
  ('search_clients', 'clients.read'), ('get_client', 'clients.read'),
  ('search_orders', 'orders.read'), ('get_order', 'orders.read'),
  ('get_client_orders', 'clients.read'), ('get_client_orders', 'orders.read'),
  ('get_inventory', 'inventory.read'), ('get_inventory', 'products.read')
) AS required("toolName", "permissionCode")
JOIN "AiV2ToolDefinition" AS tool ON tool."name" = required."toolName" AND tool."version" = 1
JOIN "Permission" AS permission ON permission."code" = required."permissionCode"
ON CONFLICT ("toolId", "toolVersion", "permissionId") DO NOTHING;

