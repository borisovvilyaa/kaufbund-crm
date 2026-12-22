ALTER TABLE "Client" ADD COLUMN "passwordHash" VARCHAR(255);
CREATE INDEX "Client_email_idx" ON "Client"("email");
