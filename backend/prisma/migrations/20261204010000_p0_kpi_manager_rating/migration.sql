-- P0-10: manager rating on KPIs. A KPI has no final result until a manager
-- rates it; NULL means "pending manager rating". Existing KPIs keep NULL,
-- so their quarter score is pending until rated (never 0, never
-- auto-completed).
ALTER TABLE "Kpi" ADD COLUMN "managerRatingPercent" DOUBLE PRECISION;
ALTER TABLE "Kpi" ADD COLUMN "managerRatedAt" TIMESTAMPTZ(3);
