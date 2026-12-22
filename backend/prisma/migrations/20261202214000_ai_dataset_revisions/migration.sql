-- Every committed change invalidates tokens for affected tables. A revision
-- row is specific to its database writer, so unrelated CRM transactions do
-- not contend for a table-wide revision lock.
CREATE TABLE "AiDatasetRevision" (
  "tableName" text NOT NULL,
  "writerPid" integer NOT NULL,
  "revision" bigint NOT NULL DEFAULT 0,
  PRIMARY KEY ("tableName", "writerPid")
);

CREATE FUNCTION ai_record_dataset_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  INSERT INTO "AiDatasetRevision" ("tableName", "writerPid", "revision")
  VALUES (TG_TABLE_NAME, pg_backend_pid(), 1)
  ON CONFLICT ("tableName", "writerPid")
  DO UPDATE SET "revision" = "AiDatasetRevision"."revision" + 1;
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  source_table text;
BEGIN
  FOREACH source_table IN ARRAY ARRAY['Product', 'Brand', 'Category', 'Inventory', 'Client', 'Order', 'OrderItem'] LOOP
    EXECUTE format(
      'CREATE TRIGGER ai_dataset_revision AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION ai_record_dataset_revision()',
      source_table
    );
  END LOOP;
END;
$$;

-- Synchronize discovery metadata without changing enabled flags or grants.
UPDATE "AiV2ToolDefinition"
SET "inputSchema" = jsonb_set(
  "inputSchema", '{properties}',
  ("inputSchema"->'properties') ||
  '{"cursor":{"type":"string","minLength":1,"maxLength":1024},
    "limit":{"type":"integer","minimum":1,"maximum":100}}'::jsonb ||
  CASE WHEN "name" = 'search_orders' THEN '{"aggregate":{"type":"boolean"}}'::jsonb ELSE '{}'::jsonb END
), "outputSchema" = jsonb_set(
  "outputSchema", '{properties}',
  ("outputSchema"->'properties') ||
  '{"completeness":{"type":"object","properties":{
    "nextCursor":{"type":"string","nullable":true},
    "isComplete":{"type":"boolean"},
    "recordsLoaded":{"type":"integer"}
  }}}'::jsonb
)
WHERE "name" IN ('search_products', 'search_clients', 'search_orders', 'get_client_orders', 'get_inventory');

UPDATE "AiV2ToolDefinition"
SET "inputSchema" = jsonb_set("inputSchema", '{required}', '[]'::jsonb)
WHERE "name" = 'search_clients';

ALTER TABLE "AiV2ConversationContext"
ADD COLUMN "datasetContinuations" jsonb NOT NULL DEFAULT '[]'::jsonb;
