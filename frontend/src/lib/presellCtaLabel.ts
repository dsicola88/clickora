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
  en: "See the Offer",
  pt: "Visitar o Site Oficial",
  es: "Visitar el Sitio Oficial",
  fr: "Visiter le Site Officiel",
  de: "Zur Offiziellen Website",
  it: "Visita il Sito Ufficiale",
};

/** CTA bridge EN — linguagem de afiliado, não de carrinho da loja. */
export const EN_BRIDGE_CTA_LABELS = [
  "See the Offer",
  "Continue to Official Site",
  "Check Availability",
  "Try It Risk-Free",
  "See Official Website",
] as const;

const CART_OR_CHECKOUT_RE =
  /\b(add\s*to\s*(cart|bag|basket)|checkout|view\s*cart|go\s*to\s*cart|proceed\s*to\s*checkout|comprar\s*agora|adicionar\s*ao\s*carrinho|finalizar\s*compra|ir\s*para\s*o\s*carrinho)\b/i;

const PT_CTA_LEAK_RE =
  /\b(visitar\s+o\s+site|site\s+oficial|ver\s+oferta|comprar\s+agora|adicionar|carrinho|saiba\s+mais|clique\s+aqui|garantir\s+desconto)\b/i;

/** Detecta CTA de e-commerce / carrinho (inadequado numa bridge / 1ª dobra). */
export function isCartOrCheckoutCtaLabel(raw: string | null | undefined): boolean {
  return CART_OR_CHECKOUT_RE.test((raw || "").trim());
}

/** Detecta fuga de copy PT numa página EN. */
export function looksLikePortugueseCtaLeak(raw: string | null | undefined): boolean {
  return PT_CTA_LEAK_RE.test((raw || "").trim());
}

/** CTA quando a presell não define `ctaText` — segue o idioma da página (mercados US/CA/AU/UK → inglês). */
export function defaultPresellCtaLabel(language: string | null | undefined): string {
  const base = (language || "").trim().toLowerCase().split(/[-_]/)[0];
  return DEFAULT_CTA[base] ?? DEFAULT_CTA.en;
}

/**
 * CTA pública para bridge / 1ª dobra: público EN/DE deve ver termos profissionais de afiliado,
 * não «Add To Cart» (parece loja) nem copy PT colada no import.
 * `preferred` = CTA Tier-1 (tipo × mercado × estilo) quando o raw é fraco/carrinho.
 */
export function resolvePublicBridgeCtaLabel(
  raw: string | null | undefined,
  language: string | null | undefined,
  opts?: { bridge?: boolean; preferred?: string | null },
): string {
  const langBase = (language || "").trim().toLowerCase().split(/[-_]/)[0] || "en";
  const normalized = normalizeCtaLabel((raw || "").trim());
  const bridge = opts?.bridge !== false;
  const preferred = (opts?.preferred || "").trim();

  if (!normalized) {
    return preferred || defaultPresellCtaLabel(language);
  }

  if (langBase === "en") {
    if (looksLikePortugueseCtaLeak(normalized) || (bridge && isCartOrCheckoutCtaLabel(normalized))) {
      return preferred || DEFAULT_CTA.en;
    }
  } else if (bridge && isCartOrCheckoutCtaLabel(normalized)) {
    return preferred || defaultPresellCtaLabel(language);
  }

  return normalized;
}
