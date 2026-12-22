ALTER TABLE "Order"
ADD COLUMN "assistantIdempotencyKey" TEXT;

CREATE UNIQUE INDEX "Order_assistantIdempotencyKey_key"
ON "Order"("assistantIdempotencyKey");
