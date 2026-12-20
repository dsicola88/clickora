export type PresellImportPresentation = "mirror" | "essentials" | "firstFold";

function presentationRaw(content: unknown): string {
  const c = content && typeof content === "object" && !Array.isArray(content) ? (content as Record<string, unknown>) : {};
  const raw = c.importPresentation ?? c.import_presentation;
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function isEssentialsImportPresentation(content: unknown): boolean {
  return presentationRaw(content) === "essentials";
}

/** 1ª dobra: espelho cortado + CTA sticky `/track/r/` (igual à SPA). */
export function isFirstFoldImportPresentation(content: unknown): boolean {
  const v = presentationRaw(content);
  return v === "firstfold" || v === "first_fold";
}

/**
 * Espelho fiel (`mirror`) mantém a sales page inteira.
 * A pele «1ª dobra» só corta quando a apresentação não foi gravada como espelho completo.
 */
export function shouldClipMirrorToFirstFold(content: unknown, pageStyleClips: boolean): boolean {
  if (isFirstFoldImportPresentation(content)) return true;
  if (presentationRaw(content) === "mirror") return false;
  return pageStyleClips;
}
