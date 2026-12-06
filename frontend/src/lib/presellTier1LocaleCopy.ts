/**
 * Copy dinâmica Tier-1 (US/CA/AU + DE/CH) por arquétipo de presell.
 * CTAs: persuasivas + transparentes (afiliado → site oficial) — sem fingir carrinho/loja.
 * Ortogonal a pageStyle / importPresentation — não altera hop `/track/r/` nem HTML da Final URL.
 * Override: settings da presell + `?lang=` / `?country=` (preview; sem cloaking por UA).
 */

import type { PresellPageStyleId } from "@/lib/presellPageStyles";
import { isPresellPageStyleId } from "@/lib/presellPageStyles";
import type { PresellLocaleKey } from "@/lib/presellUiStrings.types";

export type PresellTier1LocaleGroup = "EN" | "DE";

/** Modelos de copy (não são ids de tipo DB — mapeados a partir de `page.type`). */
export type PresellTier1Archetype = "standard" | "quiz" | "advertorial";

export type PresellTier1ArchetypeCopy = {
  /** CTA confiança / risk-free (mercados frios ou estilos legais). */
  ctaPrimary: string;
  /** CTA urgência / desconto (folds, commerce, dark). */
  ctaAlt: string;
  /** Headline sugerida para o arquétipo. */
  headline: string;
};

export type PresellTier1LocaleBundle = {
  group: PresellTier1LocaleGroup;
  /** Idioma canónico a aplicar na UI pública. */
  language: PresellLocaleKey;
  htmlLang: string;
  standard: PresellTier1ArchetypeCopy;
  quiz: PresellTier1ArchetypeCopy;
  advertorial: PresellTier1ArchetypeCopy;
};

/**
 * EN — US / CA / AU (UK/NL lane EN).
 * Comprador: espera urgência + garantia, mas sabe que vai à loja oficial (FTC/ACCC).
 */
export const TIER1_LOCALE_EN: PresellTier1LocaleBundle = {
  group: "EN",
  language: "en",
  htmlLang: "en",
  standard: {
    ctaPrimary: "Try It Risk-Free on Official Site",
    ctaAlt: "Claim Discount on Official Site",
    headline: "Discover the proven formula trusted by thousands of customers.",
  },
  quiz: {
    ctaPrimary: "Take the Quiz",
    ctaAlt: "Check Eligibility",
    headline: "Discover the 3-minute morning ritual that melts stubborn fat naturally.",
  },
  advertorial: {
    ctaPrimary: "Continue to Official Offer",
    ctaAlt: "See Discounted Bottle — Official Site",
    headline: "Harvard Scientist Explains The Real Reason Behind Hair Loss (It’s Not Genetics).",
  },
};

/**
 * DE — DE / CH.
 * Comprador DACH: formal, transparente («offizielle Seite»), menos hype de checkout falso.
 */
export const TIER1_LOCALE_DE: PresellTier1LocaleBundle = {
  group: "DE",
  language: "de",
  htmlLang: "de",
  standard: {
    ctaPrimary: "Jetzt risikofrei zur offiziellen Seite",
    ctaAlt: "Rabatt auf der offiziellen Seite sichern",
    headline: "Entdecken Sie die bewährte Formel, der Tausende Kunden vertrauen.",
  },
  quiz: {
    ctaPrimary: "Quiz starten",
    ctaAlt: "Verfügbarkeit prüfen",
    headline: "Entdecken Sie das 3-Minuten-Morgenritual, das hartnäckiges Fett auf natürliche Weise schmelzen lässt.",
  },
  advertorial: {
    ctaPrimary: "Zum offiziellen Angebot",
    ctaAlt: "Rabatt auf Herstellerseite ansehen",
    headline:
      "Forscher erklären den wahren Grund für Haarausfall (Es ist nicht die Genetik).",
  },
};

const COUNTRY_TO_GROUP: Record<string, PresellTier1LocaleGroup> = {
  US: "EN",
  CA: "EN",
  AU: "EN",
  GB: "EN",
  UK: "EN",
  NL: "EN",
  DE: "DE",
  CH: "DE",
  AT: "DE",
};

export function tier1LocaleBundle(group: PresellTier1LocaleGroup): PresellTier1LocaleBundle {
  return group === "DE" ? TIER1_LOCALE_DE : TIER1_LOCALE_EN;
}

/** Mapeia tipo da presell → arquétipo de copy. */
export function resolvePresellTier1Archetype(presellType: string | null | undefined): PresellTier1Archetype {
  const t = (presellType || "").trim().toLowerCase();
  if (t === "advertorial") return "advertorial";
  if (t === "modelos" || t === "captcha" || t === "segmentacao") return "quiz";
  return "standard";
}

export function resolveTier1GroupFromCountry(country: string | null | undefined): PresellTier1LocaleGroup | null {
  const code = (country || "").trim().toUpperCase();
  if (!code) return null;
  return COUNTRY_TO_GROUP[code] ?? null;
}

export function resolveTier1GroupFromLanguage(language: string | null | undefined): PresellTier1LocaleGroup | null {
  const base = (language || "").trim().toLowerCase().split(/[-_]/)[0];
  if (base === "de") return "DE";
  if (base === "en") return "EN";
  return null;
}

/**
 * Prioridade (CTA/headline seguem o idioma que o visitante/afiliado escolhe):
 * `?lang=` → idioma UI (seletor / page.language) → `?country=` → settings.marketCountry.
 * Não usa User-Agent (conformidade Ads — sem cloaking).
 */
export function resolveTier1LocaleGroup(input: {
  urlLang?: string | null;
  urlCountry?: string | null;
  marketCountry?: string | null;
  pageLanguage?: string | null;
}): PresellTier1LocaleGroup | null {
  const langParam = (input.urlLang || "").trim().toLowerCase();
  if (langParam === "de" || langParam.startsWith("de-")) return "DE";
  if (langParam === "en" || langParam.startsWith("en-")) return "EN";

  const fromUiLang = resolveTier1GroupFromLanguage(input.pageLanguage);
  if (fromUiLang) return fromUiLang;

  const fromUrlCountry = resolveTier1GroupFromCountry(input.urlCountry);
  if (fromUrlCountry) return fromUrlCountry;

  return resolveTier1GroupFromCountry(input.marketCountry);
}

/** Estilos de urgência / dobra → preferir CTA alt (desconto / Rabatt). */
const URGENCY_STYLE_IDS = new Set<PresellPageStyleId>([
  "shortCompact",
  "foldHero",
  "foldTight",
  "foldTall",
  "foldLight",
  "darkCta",
  "commerceClean",
]);

export function preferTier1AltCta(pageStyleId: string | null | undefined): boolean {
  return isPresellPageStyleId(pageStyleId) && URGENCY_STYLE_IDS.has(pageStyleId);
}

export type PresellTier1ResolvedCopy = {
  group: PresellTier1LocaleGroup;
  archetype: PresellTier1Archetype;
  language: PresellLocaleKey;
  htmlLang: string;
  cta: string;
  ctaPrimary: string;
  ctaAlt: string;
  headline: string;
  /** true se o grupo veio de ?lang / ?country (preview). */
  fromUrlOverride: boolean;
};

export function resolvePresellTier1Copy(input: {
  presellType: string | null | undefined;
  pageStyleId?: string | null;
  urlLang?: string | null;
  urlCountry?: string | null;
  marketCountry?: string | null;
  pageLanguage?: string | null;
}): PresellTier1ResolvedCopy | null {
  const urlOverride = Boolean(
    (input.urlLang && input.urlLang.trim()) || (input.urlCountry && input.urlCountry.trim()),
  );
  const group = resolveTier1LocaleGroup(input);
  if (!group) return null;

  const bundle = tier1LocaleBundle(group);
  const archetype = resolvePresellTier1Archetype(input.presellType);
  const block = bundle[archetype];
  const useAlt = preferTier1AltCta(input.pageStyleId);
  const htmlLang =
    group === "DE"
      ? input.urlCountry?.toUpperCase() === "CH" || input.marketCountry?.toUpperCase() === "CH"
        ? "de-CH"
        : "de-DE"
      : bundle.htmlLang;

  return {
    group,
    archetype,
    language: bundle.language,
    htmlLang,
    cta: useAlt ? block.ctaAlt : block.ctaPrimary,
    ctaPrimary: block.ctaPrimary,
    ctaAlt: block.ctaAlt,
    headline: block.headline,
    fromUrlOverride: urlOverride,
  };
}

/** Lê ?lang= / ?country= (também lang_ / market). */
export function readTier1UrlLocaleParams(search: URLSearchParams): {
  urlLang: string | null;
  urlCountry: string | null;
} {
  const urlLang =
    search.get("lang") || search.get("language") || search.get("hl") || search.get("locale");
  const urlCountry =
    search.get("country") || search.get("market") || search.get("geo") || search.get("gl");
  return {
    urlLang: urlLang?.trim() || null,
    urlCountry: urlCountry?.trim() || null,
  };
}

/** Todas as CTAs do catálogo Tier-1 (EN+DE × arquétipos) — para o picker e auto-idioma. */
export function listAllTier1CatalogCtaLabels(): string[] {
  const out = new Set<string>();
  for (const bundle of [TIER1_LOCALE_EN, TIER1_LOCALE_DE]) {
    for (const arch of ["standard", "quiz", "advertorial"] as const) {
      out.add(bundle[arch].ctaPrimary);
      out.add(bundle[arch].ctaAlt);
    }
  }
  return [...out];
}

/** True se o texto é uma CTA conhecida do catálogo (segue idioma/estilo na página pública). */
export function isKnownTier1CatalogCta(raw: string | null | undefined): boolean {
  const text = (raw || "").trim();
  if (!text) return false;
  return listAllTier1CatalogCtaLabels().some((c) => c === text);
}
