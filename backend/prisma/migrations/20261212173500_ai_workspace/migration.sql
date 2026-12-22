CREATE TABLE "AiWorkspaceNote" (
 "id" UUID PRIMARY KEY, "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "shared" BOOLEAN NOT NULL DEFAULT false, "body" VARCHAR(500) NOT NULL,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "AiWorkspaceNote_ownerId_idx" ON "AiWorkspaceNote"("ownerId");
CREATE TABLE "AiDigest" (
 "id" UUID PRIMARY KEY, "ownerId" UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
 "kind" TEXT NOT NULL, "hour" INTEGER NOT NULL, "weekday" INTEGER,
 "enabled" BOOLEAN NOT NULL DEFAULT true, "nextAt" TIMESTAMP(3) NOT NULL,
 "lastAt" TIMESTAMP(3), "history" JSONB NOT NULL DEFAULT '[]',
 UNIQUE ("ownerId","kind")
);
CREATE INDEX "AiDigest_enabled_nextAt_idx" ON "AiDigest"("enabled","nextAt");
