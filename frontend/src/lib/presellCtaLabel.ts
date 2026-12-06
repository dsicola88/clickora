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

/**
 * Defaults seguros: hop afiliado → site oficial (não «comprar aqui»).
 * EN/DE alinhados a Tier-1 persuasivo + transparente.
 */
const DEFAULT_CTA: Record<string, string> = {
  en: "Try It Risk-Free on Official Site",
  pt: "Visitar o Site Oficial",
  es: "Visitar el Sitio Oficial",
  fr: "Visiter le Site Officiel",
  de: "Jetzt risikofrei zur offiziellen Seite",
  it: "Visita il Sito Ufficiale",
};

/** CTAs bridge EN auditadas (comprador US/CA/AU). */
export const EN_BRIDGE_CTA_LABELS = [
  "Try It Risk-Free on Official Site",
  "Continue to Official Offer",
  "Claim Discount on Official Site",
  "Check Official Availability",
  "See Official Offer Now",
] as const;

/** CTAs bridge DE auditadas (comprador DE/CH/AT). */
export const DE_BRIDGE_CTA_LABELS = [
  "Jetzt risikofrei zur offiziellen Seite",
  "Zum offiziellen Angebot",
  "Rabatt auf der offiziellen Seite sichern",
  "Verfügbarkeit prüfen",
  "Rabatt auf Herstellerseite ansehen",
] as const;

const CART_OR_CHECKOUT_RE =
  /\b(add\s*to\s*(cart|bag|basket)|checkout|view\s*cart|go\s*to\s*cart|proceed\s*to\s*checkout|comprar\s*agora|adicionar\s*ao\s*carrinho|finalizar\s*compra|ir\s*para\s*o\s*carrinho)\b/i;

/** Finge que a presell é a loja (FTC/ACCC/UWG — inadequado no hop). */
const MERCHANT_IMPERSONATION_RE =
  /\b(secure\s+my\s+order|place\s+(my\s+)?order|complete\s+(my\s+)?(order|purchase)|buy\s+now|order\s+now|shop\s+now|purchase\s+now|jetzt\s+bestellen|jetzt\s+kaufen|warenkorb|in\s+den\s+warenkorb)\b/i;

const PT_CTA_LEAK_RE =
  /\b(visitar\s+o\s+site|site\s+oficial|ver\s+oferta|comprar\s+agora|adicionar|carrinho|saiba\s+mais|clique\s+aqui|garantir\s+desconto)\b/i;

/** Detecta CTA de e-commerce / carrinho (inadequado numa bridge / 1ª dobra). */
export function isCartOrCheckoutCtaLabel(raw: string | null | undefined): boolean {
  return CART_OR_CHECKOUT_RE.test((raw || "").trim());
}

/** Detecta CTA que implica compra nesta página (não no site oficial). */
export function isMerchantImpersonationCtaLabel(raw: string | null | undefined): boolean {
  return MERCHANT_IMPERSONATION_RE.test((raw || "").trim());
}

/** Detecta fuga de copy PT numa página EN. */
export function looksLikePortugueseCtaLeak(raw: string | null | undefined): boolean {
  return PT_CTA_LEAK_RE.test((raw || "").trim());
}

/** CTA quando a presell não define `ctaText` — segue o idioma da página. */
export function defaultPresellCtaLabel(language: string | null | undefined): string {
  const base = (language || "").trim().toLowerCase().split(/[-_]/)[0];
  return DEFAULT_CTA[base] ?? DEFAULT_CTA.en;
}

/** Opções da biblioteca de CTA por idioma (picker do painel). */
export function listBridgeCtaLabelOptions(language: string | null | undefined): string[] {
  const base = (language || "").trim().toLowerCase().split(/[-_]/)[0];
  if (base === "de") return [...DE_BRIDGE_CTA_LABELS];
  if (base === "en") return [...EN_BRIDGE_CTA_LABELS];
  const def = defaultPresellCtaLabel(language);
  return def ? [def] : [...EN_BRIDGE_CTA_LABELS];
}

function needsBridgeRewrite(normalized: string, langBase: string, bridge: boolean): boolean {
  if (langBase === "en" && looksLikePortugueseCtaLeak(normalized)) return true;
  if (!bridge) return false;
  return isCartOrCheckoutCtaLabel(normalized) || isMerchantImpersonationCtaLabel(normalized);
}

/**
 * CTA pública para bridge / 1ª dobra: persuasiva + transparente (official site),
 * nunca carrinho / «Secure My Order» na hop de afiliado.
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

  if (needsBridgeRewrite(normalized, langBase, bridge)) {
    return preferred || defaultPresellCtaLabel(language);
  }

  return normalized;
}
