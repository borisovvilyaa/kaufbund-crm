ALTER TABLE "AiV2BudgetPolicy"
  ADD COLUMN "parallelReads" INTEGER NOT NULL DEFAULT 2,
  ADD CONSTRAINT "AiV2BudgetPolicy_parallelReads_bounds" CHECK ("parallelReads" BETWEEN 1 AND 4);
