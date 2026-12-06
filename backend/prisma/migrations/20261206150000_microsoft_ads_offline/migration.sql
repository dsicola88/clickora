-- Microsoft Advertising: OAuth + offline conversions (msclkid).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "microsoft_ads_refresh_token" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "microsoft_ads_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "microsoft_ads_account_id" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "microsoft_ads_customer_id" TEXT;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "microsoft_ads_conversion_name" TEXT;

ALTER TABLE "conversions" ADD COLUMN IF NOT EXISTS "microsoft_ads_sync" TEXT;
ALTER TABLE "conversions" ADD COLUMN IF NOT EXISTS "microsoft_ads_synced_at" TIMESTAMP(3);
ALTER TABLE "conversions" ADD COLUMN IF NOT EXISTS "microsoft_ads_sync_detail" JSONB;
