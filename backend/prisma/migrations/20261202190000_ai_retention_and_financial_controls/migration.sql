-- Additive AI V2 retention and financial-control records only.
-- Does not modify business tables, assign permissions, or seed/configure limits.

ALTER TABLE "AiV2RunEvent"
  ADD COLUMN IF NOT EXISTS "contentRedacted" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "AiV2ToolExecution"
  ADD COLUMN IF NOT EXISTS "contentRedacted" BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS "AiV2RunEvent_contentRedacted_createdAt_idx"
  ON "AiV2RunEvent"("contentRedacted", "createdAt");
CREATE INDEX IF NOT EXISTS "AiV2ToolExecution_contentRedacted_createdAt_idx"
  ON "AiV2ToolExecution"("contentRedacted", "createdAt");

CREATE INDEX IF NOT EXISTS "AiV2Conversation_deletedAt_lastMessageAt_idx"
  ON "AiV2Conversation"("deletedAt", "lastMessageAt");

CREATE TABLE IF NOT EXISTS "AiV2RetentionHold" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "conversationId" UUID NOT NULL,
  "reasonCode" VARCHAR(40) NOT NULL,
  "isActive" BOOLEAN NOT NULL DEFAULT TRUE,
  "expiresAt" TIMESTAMPTZ,
  "createdByUserId" UUID,
  "releasedByUserId" UUID,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "releasedAt" TIMESTAMPTZ,
  CONSTRAINT "AiV2RetentionHold_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiV2RetentionHold_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AiV2RetentionHold_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AiV2RetentionHold_releasedByUserId_fkey" FOREIGN KEY ("releasedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AiV2RetentionHold_conversationId_isActive_idx"
  ON "AiV2RetentionHold"("conversationId", "isActive");
CREATE INDEX IF NOT EXISTS "AiV2RetentionHold_isActive_expiresAt_idx"
  ON "AiV2RetentionHold"("isActive", "expiresAt");
CREATE UNIQUE INDEX IF NOT EXISTS "AiV2RetentionHold_one_active_per_conversation_idx"
  ON "AiV2RetentionHold"("conversationId") WHERE "isActive" = TRUE;

CREATE TABLE IF NOT EXISTS "AiV2RetentionEvent" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "action" VARCHAR(48) NOT NULL,
  "counts" JSONB NOT NULL,
  "dryRun" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "AiV2RetentionEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AiV2RetentionEvent_createdAt_idx"
  ON "AiV2RetentionEvent"("createdAt");
CREATE INDEX IF NOT EXISTS "AiV2RetentionEvent_expiresAt_idx"
  ON "AiV2RetentionEvent"("expiresAt");

CREATE TABLE IF NOT EXISTS "AiV2BudgetPolicy" (
  "id" VARCHAR(32) NOT NULL DEFAULT 'global',
  "enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "selectedModel" VARCHAR(100),
  "globalDailyLimitUsd" DECIMAL(14,6),
  "globalMonthlyLimitUsd" DECIMAL(14,6),
  "perRunLimitUsd" DECIMAL(14,6),
  "perUserDailyLimitUsd" DECIMAL(14,6),
  "maxInputTokens" INTEGER NOT NULL DEFAULT 12000,
  "maxOutputTokens" INTEGER NOT NULL DEFAULT 900,
  "maxToolCalls" INTEGER NOT NULL DEFAULT 5,
  "updatedById" UUID NOT NULL,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiV2BudgetPolicy_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiV2BudgetPolicy_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE IF NOT EXISTS "AiV2ProviderModel" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "modelAlias" VARCHAR(100) NOT NULL,
  "inputCostPerMillionUsd" DECIMAL(14,6) NOT NULL,
  "outputCostPerMillionUsd" DECIMAL(14,6) NOT NULL,
  "pricingVerifiedAt" TIMESTAMPTZ NOT NULL,
  "pricingVerifiedById" UUID NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiV2ProviderModel_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiV2ProviderModel_modelAlias_key" UNIQUE ("modelAlias"),
  CONSTRAINT "AiV2ProviderModel_pricingVerifiedById_fkey" FOREIGN KEY ("pricingVerifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AiV2ProviderModel_enabled_modelAlias_idx"
  ON "AiV2ProviderModel"("enabled", "modelAlias");
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'AiV2BudgetPolicy_selectedModel_fkey'
  ) THEN
    ALTER TABLE "AiV2BudgetPolicy"
      ADD CONSTRAINT "AiV2BudgetPolicy_selectedModel_fkey"
      FOREIGN KEY ("selectedModel") REFERENCES "AiV2ProviderModel"("modelAlias") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "AiV2BudgetWindow" (
  "id" VARCHAR(160) NOT NULL,
  "scope" VARCHAR(16) NOT NULL,
  "period" VARCHAR(8) NOT NULL,
  "startsAt" TIMESTAMPTZ(3) NOT NULL,
  "limitUsd" DECIMAL(14,6) NOT NULL,
  "reservedUsd" DECIMAL(14,6) NOT NULL DEFAULT 0,
  "spentUsd" DECIMAL(14,6) NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiV2BudgetWindow_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "AiV2BudgetWindow_scope_period_startsAt_idx"
  ON "AiV2BudgetWindow"("scope", "period", "startsAt");

CREATE TABLE IF NOT EXISTS "AiV2BudgetReservation" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "runId" UUID,
  "actorUserId" UUID NOT NULL,
  "modelAlias" VARCHAR(100) NOT NULL,
  "dailyWindowId" VARCHAR(160) NOT NULL,
  "monthlyWindowId" VARCHAR(160) NOT NULL,
  "userWindowId" VARCHAR(160),
  "limitUsd" DECIMAL(14,6) NOT NULL,
  "reservedUsd" DECIMAL(14,6) NOT NULL,
  "actualUsd" DECIMAL(14,6) NOT NULL DEFAULT 0,
  "inputCostPerMillionUsd" DECIMAL(14,6) NOT NULL,
  "outputCostPerMillionUsd" DECIMAL(14,6) NOT NULL,
  "maxInputTokens" INTEGER NOT NULL,
  "maxOutputTokens" INTEGER NOT NULL,
  "maxToolCalls" INTEGER NOT NULL,
  "modelCalls" INTEGER NOT NULL DEFAULT 0,
  "status" VARCHAR(20) NOT NULL DEFAULT 'RESERVED',
  "inputTokens" BIGINT NOT NULL DEFAULT 0,
  "outputTokens" BIGINT NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "settledAt" TIMESTAMPTZ,
  CONSTRAINT "AiV2BudgetReservation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiV2BudgetReservation_runId_key" UNIQUE ("runId"),
  CONSTRAINT "AiV2BudgetReservation_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AiV2Run"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AiV2BudgetReservation_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AiV2BudgetReservation_actorUserId_createdAt_idx"
  ON "AiV2BudgetReservation"("actorUserId", "createdAt");
CREATE INDEX IF NOT EXISTS "AiV2BudgetReservation_status_updatedAt_idx"
  ON "AiV2BudgetReservation"("status", "updatedAt");

CREATE TABLE IF NOT EXISTS "AiV2BudgetCharge" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reservationId" UUID NOT NULL,
  "responseId" VARCHAR(100) NOT NULL,
  "amountUsd" DECIMAL(14,6) NOT NULL,
  "inputTokens" BIGINT NOT NULL,
  "outputTokens" BIGINT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiV2BudgetCharge_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiV2BudgetCharge_responseId_key" UNIQUE ("responseId"),
  CONSTRAINT "AiV2BudgetCharge_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "AiV2BudgetReservation"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "AiV2BudgetCharge_reservationId_createdAt_idx"
  ON "AiV2BudgetCharge"("reservationId", "createdAt");
