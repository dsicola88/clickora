-- Apagar uma presell deixa de apagar as conversões (receita e reembolsos ficam no histórico).
-- Passa de ON DELETE CASCADE para ON DELETE SET NULL: presell_id já é opcional.
ALTER TABLE "conversions" DROP CONSTRAINT IF EXISTS "conversions_presell_id_fkey";
ALTER TABLE "conversions" ADD CONSTRAINT "conversions_presell_id_fkey"
  FOREIGN KEY ("presell_id") REFERENCES "presell_pages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
