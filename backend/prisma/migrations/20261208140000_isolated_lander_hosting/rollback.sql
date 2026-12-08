DROP TABLE IF EXISTS "isolated_lander_snapshots";
ALTER TABLE "custom_domains" DROP COLUMN IF EXISTS "hosting_mode";
DROP TYPE IF EXISTS "DomainHostingMode";
