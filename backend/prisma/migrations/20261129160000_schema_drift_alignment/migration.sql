-- Alinha a base de dados com schema.prisma.
-- Só metadados (defaults e nomes de índices) e índices aditivos: nenhuma linha é alterada.

-- Defaults que o schema declara e a base não tinha.
ALTER TABLE "paid_ads_guardrails"
  ALTER COLUMN "max_daily_budget_micros" SET DEFAULT 50000000,
  ALTER COLUMN "max_monthly_spend_micros" SET DEFAULT 1500000000;

ALTER TABLE "paid_ads_meta_insights"
  ALTER COLUMN "impressions" SET DEFAULT 0,
  ALTER COLUMN "clicks" SET DEFAULT 0,
  ALTER COLUMN "spend_cents" SET DEFAULT 0,
  ALTER COLUMN "conversions" SET DEFAULT 0,
  ALTER COLUMN "ctr" SET DEFAULT 0;

-- Índices declarados no schema e ausentes na base.
CREATE INDEX IF NOT EXISTS "conversion_sync_jobs_user_id_status_idx"
  ON "conversion_sync_jobs"("user_id", "status");

CREATE INDEX IF NOT EXISTS "custom_domains_user_id_idx"
  ON "custom_domains"("user_id");

-- Mesmo índice, nome truncado de forma diferente pelo Postgres (63 caracteres).
ALTER INDEX IF EXISTS "ad_platform_cost_daily_user_id_platform_date_level_entity_key_k"
  RENAME TO "ad_platform_cost_daily_user_id_platform_date_level_entity_k_key";
