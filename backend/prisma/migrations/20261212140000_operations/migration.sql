ALTER TABLE "Inventory" ADD COLUMN "minimum" INTEGER CHECK ("minimum" >= 0);
CREATE TABLE "DeliveryAddress" (
 "id" UUID PRIMARY KEY, "clientId" UUID NOT NULL REFERENCES "Client"("id") ON DELETE CASCADE,
 "address" TEXT NOT NULL, UNIQUE ("clientId","address")
);
CREATE TABLE "ClientRate" (
 "clientId" UUID NOT NULL REFERENCES "Client"("id") ON DELETE CASCADE,
 "productId" UUID NOT NULL REFERENCES "Product"("id") ON DELETE CASCADE,
 "amount" DECIMAL(12,2) NOT NULL CHECK ("amount" >= 0),
 "percent" BOOLEAN NOT NULL DEFAULT false, CHECK (NOT "percent" OR "amount" <= 100),
 PRIMARY KEY ("clientId","productId")
);
