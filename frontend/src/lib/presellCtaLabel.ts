const SMALL_WORDS = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "the", "to", "with"]);

/**
 * CTAs importados do vendedor chegam por vezes em minúsculas («buy now»).
 * Só normaliza texto 100% minúsculo e curto, em Title Case — nunca mexe em frases longas,
 * em texto já capitalizado nem em MAIÚSCULAS (escolha de estilo do vendedor).
 */
export function normalizeCtaLabel(raw: string): string {
  const text = (raw || "").trim();
  if (!text || text.length > 48) return raw;
  if (!/[a-z]/.test(text) || text !== text.toLowerCase()) return raw;
  const words = text.split(/\s+/);
  if (words.length > 6) return raw;
  return words
    .map((w, i) => {
      if (i > 0 && i < words.length - 1 && SMALL_WORDS.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(" ");
}
