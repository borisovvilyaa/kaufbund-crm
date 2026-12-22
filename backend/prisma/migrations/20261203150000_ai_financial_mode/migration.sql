CREATE TYPE "AiFinancialControlMode" AS ENUM ('MANAGED', 'PROVIDER_ONLY');
ALTER TABLE "AiV2BudgetPolicy" ADD COLUMN "financialMode" "AiFinancialControlMode" NOT NULL DEFAULT 'MANAGED';
ALTER TABLE "AiV2BudgetReservation" ADD COLUMN "financialMode" "AiFinancialControlMode" NOT NULL DEFAULT 'MANAGED';
