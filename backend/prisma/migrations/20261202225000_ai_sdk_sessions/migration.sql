CREATE TABLE "AiV2SdkSession" (
  "conversationId" UUID PRIMARY KEY REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE,
  "scope" VARCHAR(64) NOT NULL,
  "items" JSONB NOT NULL DEFAULT '[]',
  "checkpoint" JSONB,
  "checkpointRunId" UUID REFERENCES "AiV2Run"("id") ON DELETE SET NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AiV2SdkSession_checkpointRunId_idx" ON "AiV2SdkSession"("checkpointRunId");
CREATE INDEX "AiV2SdkSession_expiresAt_idx" ON "AiV2SdkSession"("expiresAt");
