-- Adds the code-owned, approval-gated draft order proposal tool.
-- Runtime Gate B remains separately disabled unless AI_PLATFORM_V2_GATE_B_ENABLED=true.
INSERT INTO "AiV2ToolDefinition"
  ("id", "version", "name", "inputSchema", "outputSchema", "risk", "outputFields", "handlerKey", "enabled", "createdById", "createdAt")
VALUES
  ('00000000-0000-4000-8000-000000000109', 1, 'prepare_draft_order',
   '{"type":"object","required":["clientId","items"],"properties":{"clientId":{"type":"string","format":"uuid"},"items":{"type":"array","minItems":1,"maxItems":20,"items":{"type":"object","required":["productId","quantity"],"properties":{"productId":{"type":"string","format":"uuid"},"quantity":{"type":"integer","minimum":1,"maximum":10000}},"additionalProperties":false}}},"additionalProperties":false}',
   '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}',
   'WRITE',
   '["clientId","clientName","items.id","items.name","items.sku","items.requestedQuantity","items.unitPrice","items.currency","items.availableQuantity","items.stockObservedAt","items.insufficientStock"]',
   'prepare_draft_order', true, NULL, CURRENT_TIMESTAMP)
ON CONFLICT ("name", "version") DO NOTHING;

INSERT INTO "AiV2ToolRequiredPermission" ("toolId", "toolVersion", "permissionId")
SELECT tool."id", tool."version", permission."id"
FROM (VALUES
  ('orders.create'), ('clients.read'), ('orders.read'),
  ('products.read'), ('pricing.read'), ('inventory.read')
) AS required("permissionCode")
JOIN "AiV2ToolDefinition" AS tool
  ON tool."name" = 'prepare_draft_order' AND tool."version" = 1
JOIN "Permission" AS permission ON permission."code" = required."permissionCode"
ON CONFLICT ("toolId", "toolVersion", "permissionId") DO NOTHING;
