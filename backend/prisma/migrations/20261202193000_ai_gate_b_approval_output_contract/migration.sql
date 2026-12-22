-- Adds the canonical approval-card contract to the existing draft proposal tool.
-- Does not enable Gate B or execute a business mutation.
UPDATE "AiV2ToolDefinition"
SET
  "outputSchema" = '{
    "type":"object",
    "required":["items"],
    "properties":{
      "items":{"type":"array"},
      "approval":{
        "type":"object",
        "required":["id","status","version","payloadHash","expiresAt"],
        "properties":{
          "id":{"type":"string","format":"uuid"},
          "status":{"type":"string","enum":["PENDING"]},
          "version":{"type":"integer","minimum":0},
          "payloadHash":{"type":"string","minLength":64,"maxLength":64},
          "expiresAt":{"type":"string"}
        },
        "additionalProperties":false
      }
    },
    "additionalProperties":false
  }'::jsonb,
  "outputFields" = '["clientId","clientName","items.id","items.name","items.sku","items.requestedQuantity","items.unitPrice","items.currency","items.availableQuantity","items.stockObservedAt","items.insufficientStock","approval.id","approval.status","approval.expiresAt"]'::jsonb
WHERE "name" = 'prepare_draft_order' AND "version" = 1;
