ALTER TABLE "AiV2BudgetPolicy"
  ADD COLUMN "globalTotalLimitUsd" DECIMAL(14, 6) NOT NULL DEFAULT 5,
  ADD COLUMN "priorSpentUsd" DECIMAL(14, 6),
  ADD CONSTRAINT "AiV2BudgetPolicy_total_budget_valid"
    CHECK ("globalTotalLimitUsd" > 0 AND ("priorSpentUsd" IS NULL OR "priorSpentUsd" >= 0));
