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