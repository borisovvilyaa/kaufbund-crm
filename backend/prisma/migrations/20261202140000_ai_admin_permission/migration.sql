INSERT INTO "Permission" ("id", "code", "description", "createdAt", "updatedAt")
VALUES (
  gen_random_uuid(),
  'ai.manage',
  'Manage AI platform settings and operational metrics',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("code") DO NOTHING;
