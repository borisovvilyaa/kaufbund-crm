CREATE TABLE "AiV2FilePage" (
  "messageId" UUID NOT NULL REFERENCES "AiV2Message"("id") ON DELETE CASCADE,
  "page" INTEGER NOT NULL,
  "pages" INTEGER NOT NULL,
  "body" TEXT NOT NULL,
  PRIMARY KEY ("messageId", "page")
);
INSERT INTO "AiV2ToolDefinition"
  ("id","version","name","inputSchema","outputSchema","risk","outputFields","handlerKey","enabled","createdAt")
VALUES (gen_random_uuid(),1,'read_attachment',
  '{"type":"object","properties":{"message":{"type":"integer"},"page":{"type":"integer"}},"required":["message","page"],"additionalProperties":false}',
  '{"type":"object","properties":{"items":{"type":"array"}}}',
  'READ','["page","pages","body"]','read_attachment',true,CURRENT_TIMESTAMP);
