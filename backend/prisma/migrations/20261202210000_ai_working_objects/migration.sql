CREATE TABLE "AiV2WorkingObject" (
  "conversationId" UUID NOT NULL REFERENCES "AiV2Conversation"("id") ON DELETE CASCADE,
  "key" VARCHAR(64) NOT NULL,
  "version" INTEGER NOT NULL,
  "value" JSONB NOT NULL,
  "permissions" JSONB NOT NULL,
  "lastExecutionId" UUID NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("conversationId", "key")
);
CREATE INDEX "AiV2WorkingObject_expiresAt_idx" ON "AiV2WorkingObject" ("expiresAt");

INSERT INTO "AiV2ToolDefinition"
  ("id","version","name","inputSchema","outputSchema","risk","outputFields","handlerKey","enabled","createdAt")
VALUES ('00000000-0000-4000-8000-000000000110',1,'working_objects',
  '{"type":"object","properties":{"action":{"enum":["list","read","write"]},"key":{"type":"string"},"expectedVersion":{"type":"integer"},"valueJson":{"type":"string"}}}'::jsonb,
  '{"type":"object","properties":{"items":{"type":"array"}}}'::jsonb,
  'STATE','["key","version","valueJson","code"]'::jsonb,'working_objects',true,CURRENT_TIMESTAMP)
ON CONFLICT ("name","version") DO NOTHING;

INSERT INTO "AiV2ToolDefinition"
  ("id","version","name","inputSchema","outputSchema","risk","outputFields","handlerKey","enabled","createdAt")
VALUES ('00000000-0000-4000-8000-000000000111',1,'append_draft_order_note',
  '{"type":"object","properties":{"orderRef":{"type":"string"},"note":{"type":"string","maxLength":500}}}'::jsonb,
  '{"type":"object","properties":{"items":{"type":"array"}}}'::jsonb,
  'WRITE','["id","orderNumber","status","noteAdded"]'::jsonb,'append_draft_order_note',true,CURRENT_TIMESTAMP)
ON CONFLICT ("name","version") DO NOTHING;
