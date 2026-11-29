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

const DEFAULT_CTA: Record<string, string> = {
  en: "Visit the Official Website",
  pt: "Visitar o Site Oficial",
  es: "Visitar el Sitio Oficial",
  fr: "Visiter le Site Officiel",
  de: "Zur Offiziellen Website",
  it: "Visita il Sito Ufficiale",
};

/** CTA quando a presell não define `ctaText` — segue o idioma da página (mercados US/CA/AU/UK → inglês). */
export function defaultPresellCtaLabel(language: string | null | undefined): string {
  const base = (language || "").trim().toLowerCase().split(/[-_]/)[0];
  return DEFAULT_CTA[base] ?? DEFAULT_CTA.en;
}
