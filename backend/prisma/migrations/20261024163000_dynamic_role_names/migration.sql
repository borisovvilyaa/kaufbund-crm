-- Roles are managed as records; allow custom names beyond OWNER and WORKER.
ALTER TABLE "Role"
  ALTER COLUMN "name" TYPE TEXT USING "name"::TEXT;

DROP TYPE "RoleName";
