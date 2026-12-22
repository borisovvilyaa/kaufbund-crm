CREATE TYPE "OfflinePaymentMethod" AS ENUM ('CHECK', 'CASH', 'CARD');

ALTER TABLE "Order"
  ALTER COLUMN "createdById" DROP NOT NULL,
  ALTER COLUMN "updatedById" DROP NOT NULL,
  ADD COLUMN "paymentMethod" "OfflinePaymentMethod";
