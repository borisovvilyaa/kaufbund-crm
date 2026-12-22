ALTER TABLE "Order"
ADD COLUMN "customerPoNumber" VARCHAR(100),
ADD COLUMN "paymentTerms" VARCHAR(120),
ADD COLUMN "requestedDeliveryDate" DATE,
ADD COLUMN "internalNotes" TEXT;
