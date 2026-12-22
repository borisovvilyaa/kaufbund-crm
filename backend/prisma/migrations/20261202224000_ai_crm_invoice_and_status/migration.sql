UPDATE "AiV2ToolDefinition"
SET "inputSchema" = jsonb_set(
  "inputSchema", '{properties,recordStatus}',
  '{"type":"string","enum":["active","inactive","all"]}'::jsonb
)
WHERE "name" IN ('search_products', 'search_clients');

INSERT INTO "AiV2ToolDefinition"
  ("id","version","name","inputSchema","outputSchema","risk","outputFields","handlerKey","enabled","createdAt")
VALUES (
  gen_random_uuid(), 1, 'crm_order_invoice',
  '{"type":"object","properties":{"orderId":{"type":"string","format":"uuid"}},"required":["orderId"],"additionalProperties":false}'::jsonb,
  '{"type":"object","properties":{"items":{"type":"array"},"summary":{"type":"string"}}}'::jsonb,
  'READ', '["items","summary"]'::jsonb, 'crm_order_invoice', true, CURRENT_TIMESTAMP
)
ON CONFLICT ("name","version") DO NOTHING;

INSERT INTO "AiV2ToolRequiredPermission" ("toolId", "toolVersion", "permissionId")
SELECT tool."id", tool."version", permission."id"
FROM "AiV2ToolDefinition" AS tool
JOIN "Permission" AS permission ON permission."code" = 'orders.read'
WHERE tool."name" = 'crm_order_invoice' AND tool."version" = 1
ON CONFLICT DO NOTHING;
