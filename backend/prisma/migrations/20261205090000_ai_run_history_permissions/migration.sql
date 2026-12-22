-- NULL marks executions created before permission snapshots were supported.
ALTER TABLE "AiV2Run" ADD COLUMN "historyPermissions" JSONB;
