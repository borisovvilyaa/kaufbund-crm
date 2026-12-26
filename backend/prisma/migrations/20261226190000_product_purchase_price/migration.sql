ALTER TABLE "Product" ADD COLUMN "purchasePrice" DECIMAL(12,2),
  ADD CONSTRAINT "Product_purchasePrice_nonnegative" CHECK ("purchasePrice" >= 0);
