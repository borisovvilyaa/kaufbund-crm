-- Version 3 exposes the bounded full-history mode and optional createdAt range.
-- The runtime owns validation, page limits and completeness decisions.

-- A fresh install applies migrations before the application seed. Ensure only
-- the existing RBAC permission catalog entries needed by enabled AI tools
-- exist, without granting them to any role or user.
INSERT INTO "Permission" ("id", "code", "description", "createdAt", "updatedAt")
VALUES
  (gen_random_uuid(), 'products.read', 'View products, categories and brands', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'clients.read', 'View clients', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'orders.read', 'View orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'orders.create', 'Create orders', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'inventory.read', 'View inventory', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'pricing.read', 'View product prices', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

UPDATE "AiV2ToolDefinition"
SET "enabled" = false
WHERE ("name", "version") IN (('get_client_orders', 2), ('get_inventory', 1));

INSERT INTO "AiV2ToolDefinition"
  ("id", "version", "name", "inputSchema", "outputSchema", "risk", "outputFields", "handlerKey", "enabled", "createdById", "createdAt")
VALUES
  ('00000000-0000-4000-8000-000000000109', 3, 'get_client_orders',
   '{"type":"object","required":["clientId"],"properties":{"clientId":{"type":"string","format":"uuid"},"status":{"type":"string","enum":["DRAFT","CONFIRMED","CANCELLED","COMPLETED"]},"completeHistory":{"type":"boolean"},"dateFrom":{"type":"string","maxLength":40},"dateTo":{"type":"string","maxLength":40}},"additionalProperties":false}',
   '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}',
   'READ',
   '["id","orderNumber","status","createdAt","subtotal","discountAmount","totalAmount","currency","items.productId","items.productName","items.sku","items.quantity","items.unitPrice","items.lineTotal"]',
   'get_client_orders', true, NULL, CURRENT_TIMESTAMP),
  ('00000000-0000-4000-8000-000000000110', 2, 'get_inventory',
   '{"type":"object","properties":{"search":{"type":"string","maxLength":100},"productId":{"type":"string","format":"uuid"},"completeResults":{"type":"boolean"}},"additionalProperties":false}',
   '{"type":"object","required":["items"],"properties":{"items":{"type":"array"}},"additionalProperties":false}',
   'READ', '["productId","quantity","observedAt"]', 'get_inventory', true, NULL, CURRENT_TIMESTAMP)
ON CONFLICT ("name", "version") DO NOTHING;

-- Keep tool grants in the project's existing Permission catalog. These rows
-- describe required grants only; they do not grant any user or role access.
INSERT INTO "AiV2ToolRequiredPermission" ("toolId", "toolVersion", "permissionId")
SELECT tool."id", tool."version", permission."id"
FROM (VALUES
  ('search_products', 'products.read'),
  ('get_product', 'products.read'),
  ('search_clients', 'clients.read'),
  ('get_client', 'clients.read'),
  ('search_orders', 'orders.read'),
  ('get_order', 'orders.read'),
  ('get_client_orders', 'clients.read'),
  ('get_client_orders', 'orders.read'),
  ('get_inventory', 'inventory.read'),
  ('get_inventory', 'products.read'),
  ('prepare_draft_order', 'orders.create'),
  ('prepare_draft_order', 'clients.read'),
  ('prepare_draft_order', 'orders.read'),
  ('prepare_draft_order', 'products.read'),
  ('prepare_draft_order', 'pricing.read'),
  ('prepare_draft_order', 'inventory.read')
) AS required("toolName", "permissionCode")
JOIN "AiV2ToolDefinition" AS tool
  ON tool."name" = required."toolName" AND tool."enabled" = true
JOIN "Permission" AS permission ON permission."code" = required."permissionCode"
ON CONFLICT ("toolId", "toolVersion", "permissionId") DO NOTHING;
