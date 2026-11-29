-- Confirmação de e-mail (aditiva).
-- Contas que já existiam consideram-se verificadas: não bloquear quem já usa a aplicação.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verified_at" TIMESTAMP(3);
UPDATE "users" SET "email_verified_at" = COALESCE("created_at", CURRENT_TIMESTAMP) WHERE "email_verified_at" IS NULL;
