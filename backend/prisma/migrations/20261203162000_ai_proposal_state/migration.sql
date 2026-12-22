ALTER TABLE "AiV2WorkingObject" ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]';
INSERT INTO "AiV2ToolDefinition" ("id","version","name","inputSchema","outputSchema","risk","outputFields","handlerKey","enabled","createdAt")
VALUES ('00000000-0000-4000-8000-000000000190',1,'commercial_proposal',
  '{"type":"object","required":["key","expectedVersion","clientRef","items","rationale"],"additionalProperties":false,"properties":{"key":{"type":"string"},"expectedVersion":{"type":"integer"},"clientRef":{"type":"string"},"items":{"type":"array","items":{"type":"object","required":["productRef","quantity"],"properties":{"productRef":{"type":"string"},"quantity":{"type":"integer"}}}},"budgetAmount":{"type":"number"},"budgetCurrency":{"type":"string"},"minimumDistinct":{"type":"integer"},"rationale":{"type":"string"}}}'::jsonb,
  '{"type":"object","required":["kind","items","summary"],"properties":{"kind":{"const":"help"},"items":{"type":"array"},"summary":{"type":"string"},"analysis":{"type":"object"}}}'::jsonb,
  'STATE','["key","version","code"]'::jsonb,'commercial_proposal',true,CURRENT_TIMESTAMP)
ON CONFLICT ("name","version") DO NOTHING;
