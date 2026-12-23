-- Primeira vez que o domínio ficou online (DNS + SSL + HTTP). Nulo = ainda a ativar.
ALTER TABLE "custom_domains" ADD COLUMN IF NOT EXISTS "live_at" TIMESTAMP(3);

-- Domínios que já responderam em HTTPS não voltam a contar como «a ativar».
UPDATE "custom_domains"
SET "live_at" = COALESCE("https_ready_checked_at", "verified_at", CURRENT_TIMESTAMP)
WHERE "live_at" IS NULL
  AND "status" = 'verified'
  AND ("health_status" = 'healthy' OR "https_reachable_cached" = true);
