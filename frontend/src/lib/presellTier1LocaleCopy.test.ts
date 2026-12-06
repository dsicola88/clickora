import { describe, expect, it } from "vitest";
import {
  TIER1_LOCALE_DE,
  TIER1_LOCALE_EN,
  isKnownTier1CatalogCta,
  listAllTier1CatalogCtaLabels,
  preferTier1AltCta,
  readTier1UrlLocaleParams,
  resolvePresellTier1Archetype,
  resolvePresellTier1Copy,
  resolveTier1LocaleGroup,
} from "./presellTier1LocaleCopy";

describe("presellTier1LocaleCopy", () => {
  it("CTAs EN/DE transparentes (official site) e persuasivas", () => {
    expect(TIER1_LOCALE_EN.standard.ctaPrimary).toMatch(/Official Site/i);
    expect(TIER1_LOCALE_EN.standard.ctaPrimary).toMatch(/Risk-Free/i);
    expect(TIER1_LOCALE_EN.standard.ctaAlt).toMatch(/Official Site/i);
    expect(TIER1_LOCALE_EN.standard.ctaPrimary).not.toMatch(/Secure My Order|Add To Cart|Buy Now/i);
    expect(TIER1_LOCALE_EN.quiz.ctaPrimary).toBe("Take the Quiz");
    expect(TIER1_LOCALE_EN.quiz.ctaAlt).toBe("Check Eligibility");
    expect(TIER1_LOCALE_EN.advertorial.ctaPrimary).toMatch(/Official Offer/i);

    expect(TIER1_LOCALE_DE.standard.ctaPrimary).toMatch(/offiziellen Seite/i);
    expect(TIER1_LOCALE_DE.standard.ctaAlt).toMatch(/offiziellen Seite/i);
    expect(TIER1_LOCALE_DE.standard.ctaPrimary).not.toMatch(/^Jetzt risikofrei bestellen$/i);
    expect(TIER1_LOCALE_DE.quiz.ctaPrimary).toBe("Quiz starten");
    expect(TIER1_LOCALE_DE.advertorial.headline).toMatch(/nicht die Genetik/);
  });

  it("arquétipo por tipo + grupo: idioma UI manda sobre país do pack", () => {
    expect(resolvePresellTier1Archetype("advertorial")).toBe("advertorial");
    expect(resolvePresellTier1Archetype("modelos")).toBe("quiz");
    expect(resolvePresellTier1Archetype("cookies")).toBe("standard");
    expect(resolveTier1LocaleGroup({ marketCountry: "CH" })).toBe("DE");
    expect(resolveTier1LocaleGroup({ pageLanguage: "en-US" })).toBe("EN");
    expect(resolveTier1LocaleGroup({ urlLang: "de" })).toBe("DE");
    expect(resolveTier1LocaleGroup({ urlCountry: "au" })).toBe("EN");
    // Visitante escolhe DE com pack US → CTAs em alemão
    expect(resolveTier1LocaleGroup({ pageLanguage: "de", marketCountry: "US" })).toBe("DE");
    // Visitante escolhe EN com pack CH → CTAs em inglês
    expect(resolveTier1LocaleGroup({ pageLanguage: "en", marketCountry: "CH" })).toBe("EN");
  });

  it("resolve CTA dinâmico por estilo (urgência → alt)", () => {
    const enFold = resolvePresellTier1Copy({
      presellType: "cookies",
      pageStyleId: "foldHero",
      marketCountry: "US",
      pageLanguage: "en",
    });
    expect(enFold?.cta).toBe("Claim Discount on Official Site");
    expect(preferTier1AltCta("legalMinimal")).toBe(false);

    const deQuiz = resolvePresellTier1Copy({
      presellType: "modelos",
      pageStyleId: "swissClean",
      urlLang: "de",
      urlCountry: "ch",
      pageLanguage: "en",
    });
    expect(deQuiz?.group).toBe("DE");
    expect(deQuiz?.cta).toBe("Quiz starten");
    expect(deQuiz?.language).toBe("de");
    expect(deQuiz?.fromUrlOverride).toBe(true);

    const usTrust = resolvePresellTier1Copy({
      presellType: "tsl",
      pageStyleId: "softTrust",
      marketCountry: "CA",
      pageLanguage: "en",
    });
    expect(usTrust?.cta).toBe("Try It Risk-Free on Official Site");
  });

  it("lê params da URL", () => {
    const p = readTier1UrlLocaleParams(new URLSearchParams("lang=de&country=ch"));
    expect(p.urlLang).toBe("de");
    expect(p.urlCountry).toBe("ch");
  });

  it("catálogo CTA conhecido vs personalizado", () => {
    expect(listAllTier1CatalogCtaLabels().length).toBeGreaterThan(8);
    expect(isKnownTier1CatalogCta("Try It Risk-Free on Official Site")).toBe(true);
    expect(isKnownTier1CatalogCta("Jetzt risikofrei zur offiziellen Seite")).toBe(true);
    expect(isKnownTier1CatalogCta("See pricing on manufacturer site")).toBe(false);
  });
});
