-- Quem criou a API key (dono ou admin). Chaves anteriores ficam NULL (sem alteração de dados).
ALTER TABLE "api_keys" ADD COLUMN IF NOT EXISTS "created_by_user_id" TEXT;
