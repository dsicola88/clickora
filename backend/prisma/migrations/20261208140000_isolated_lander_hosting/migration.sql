-- Hosting isolado (Cloudflare) opt-in — não altera domínios Vercel existentes.

CREATE TYPE "DomainHostingMode" AS ENUM ('shared_edge', 'isolated_cf');

ALTER TABLE "custom_domains"
  ADD COLUMN "hosting_mode" "DomainHostingMode" NOT NULL DEFAULT 'shared_edge';

CREATE TABLE "isolated_lander_snapshots" (
  "id" TEXT NOT NULL,
  "custom_domain_id" TEXT NOT NULL,
  "presell_id" TEXT NOT NULL,
  "path_key" VARCHAR(180) NOT NULL,
  "storage_key" VARCHAR(512),
  "html_hash" VARCHAR(64) NOT NULL,
  "html_body" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "isolated_lander_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "isolated_lander_snapshots_custom_domain_id_path_key_key"
  ON "isolated_lander_snapshots"("custom_domain_id", "path_key");

CREATE INDEX "isolated_lander_snapshots_presell_id_idx"
  ON "isolated_lander_snapshots"("presell_id");

ALTER TABLE "isolated_lander_snapshots"
  ADD CONSTRAINT "isolated_lander_snapshots_custom_domain_id_fkey"
  FOREIGN KEY ("custom_domain_id") REFERENCES "custom_domains"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "isolated_lander_snapshots"
  ADD CONSTRAINT "isolated_lander_snapshots_presell_id_fkey"
  FOREIGN KEY ("presell_id") REFERENCES "presell_pages"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
