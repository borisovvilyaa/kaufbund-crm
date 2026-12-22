-- Version 2 exposes the code-owned status filter for client order history.
-- Disable version 1 so rolling Admin tool toggles cannot fall back to it.
UPDATE "AiV2ToolDefinition"
SET "enabled" = false
WHERE "name" = 'get_client_orders' AND "version" = 1;

INSERT INTO "AiV2ToolDefinition"
  ("id", "version", "name", "inputSchema", "outputSchema", "risk", "outputFields", "handlerKey", "enabled", "createdById", "createdAt")
VALUES
  ('00000000-0000-4000-8000-000000000105', 2, 'get_client_orders',
   '{"type":"object","required":["clientId"],"properties":{"clientId":{"type":"string","format":"uuid"},"status":{"type":"string","enum":["DRAFT","CONFIRMED","CANCELLED","COMPLETED"]}},"additionalProperties":false}',
   '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}',
   'READ',
   '["id","orderNumber","status","createdAt","subtotal","discountAmount","totalAmount","currency","items.productId","items.productName","items.sku","items.quantity","items.unitPrice","items.lineTotal"]',
   'get_client_orders', true, NULL, CURRENT_TIMESTAMP)
ON CONFLICT ("name", "version") DO NOTHING;

INSERT INTO "AiV2ToolRequiredPermission" ("toolId", "toolVersion", "permissionId")
SELECT tool."id", 2, required."permissionId"
FROM "AiV2ToolRequiredPermission" AS required
JOIN "AiV2ToolDefinition" AS tool ON tool."id" = required."toolId" AND tool."version" = 1
WHERE tool."name" = 'get_client_orders'
ON CONFLICT ("toolId", "toolVersion", "permissionId") DO NOTHING;
