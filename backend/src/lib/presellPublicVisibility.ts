/**
 * Quem pode ver uma presell que ainda não está `published` na rota pública por id.
 *
 * Visitantes: só `published`. O dono autenticado, na pré-visualização privada (host principal da
 * plataforma + sessão do próprio dono — ver `evaluatePublicPresellAccess`), pode ver rascunho e
 * pausa para rever a página antes de publicar. Conformidade e subscrição continuam a aplicar-se.
 */

export type PresellStatusBlock = { error: string; code: "PRESHELL_NOT_PUBLISHED" };

export function presellStatusBlock(status: string | null | undefined, ownerPreview: boolean): PresellStatusBlock | null {
  if (status === "published") return null;
  if (ownerPreview && (status === "draft" || status === "paused")) return null;
  const error =
    status === "draft"
      ? "Esta página ainda não está publicada. No painel, altere o estado para «Publicada»."
      : status === "paused"
        ? "Esta página está em pausa. No painel, reativa ou publica de novo."
        : "Esta página não está disponível publicamente.";
  return { error, code: "PRESHELL_NOT_PUBLISHED" };
}
