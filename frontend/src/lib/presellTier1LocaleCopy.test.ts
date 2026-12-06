import { describe, expect, it } from "vitest";
import {
  TIER1_LOCALE_DE,
  TIER1_LOCALE_EN,
  preferTier1AltCta,
  readTier1UrlLocaleParams,
  resolvePresellTier1Archetype,
  resolvePresellTier1Copy,
  resolveTier1LocaleGroup,
} from "./presellTier1LocaleCopy";

describe("presellTier1LocaleCopy", () => {
  it("textos EN/DE pedidas (quiz, order, advertorial)", () => {
    expect(TIER1_LOCALE_EN.quiz.ctaPrimary).toBe("Take the Quiz");
    expect(TIER1_LOCALE_EN.quiz.ctaAlt).toBe("Check Eligibility");
    expect(TIER1_LOCALE_EN.standard.ctaPrimary).toBe("Secure My Order Now");
    expect(TIER1_LOCALE_EN.standard.ctaAlt).toBe("Claim Your Discounted Bottle Now");
    expect(TIER1_LOCALE_EN.advertorial.headline).toMatch(/Harvard Scientist/i);
    expect(TIER1_LOCALE_EN.quiz.headline).toMatch(/3-minute morning ritual/i);

    expect(TIER1_LOCALE_DE.quiz.ctaPrimary).toBe("Quiz starten");
    expect(TIER1_LOCALE_DE.quiz.ctaAlt).toBe("Verfügbarkeit prüfen");
    expect(TIER1_LOCALE_DE.standard.ctaPrimary).toBe("Jetzt risikofrei bestellen");
    expect(TIER1_LOCALE_DE.standard.ctaAlt).toBe("Meinen Rabatt sichern");
    expect(TIER1_LOCALE_DE.advertorial.headline).toMatch(/nicht die Genetik/);
    expect(TIER1_LOCALE_DE.quiz.headline).toMatch(/3-Minuten-Morgenritual/);
  });

  it("arquétipo por tipo + grupo por país/idioma/URL", () => {
    expect(resolvePresellTier1Archetype("advertorial")).toBe("advertorial");
    expect(resolvePresellTier1Archetype("modelos")).toBe("quiz");
    expect(resolvePresellTier1Archetype("cookies")).toBe("standard");
    expect(resolveTier1LocaleGroup({ marketCountry: "CH" })).toBe("DE");
    expect(resolveTier1LocaleGroup({ pageLanguage: "en-US" })).toBe("EN");
    expect(resolveTier1LocaleGroup({ urlLang: "de" })).toBe("DE");
    expect(resolveTier1LocaleGroup({ urlCountry: "au" })).toBe("EN");
  });

  it("resolve CTA dinâmico por estilo (urgência → alt)", () => {
    const enFold = resolvePresellTier1Copy({
      presellType: "cookies",
      pageStyleId: "foldHero",
      marketCountry: "US",
      pageLanguage: "en",
    });
    expect(enFold?.cta).toBe("Claim Your Discounted Bottle Now");
    expect(preferTier1AltCta("legalMinimal")).toBe(false);

    const deQuiz = resolvePresellTier1Copy({
      presellType: "modelos",
      pageStyleId: "swissClean",
      urlCountry: "ch",
      pageLanguage: "en",
    });
    expect(deQuiz?.group).toBe("DE");
    expect(deQuiz?.cta).toBe("Quiz starten");
    expect(deQuiz?.language).toBe("de");
    expect(deQuiz?.fromUrlOverride).toBe(true);
  });

  it("lê params da URL", () => {
    const p = readTier1UrlLocaleParams(new URLSearchParams("lang=de&country=ch"));
    expect(p.urlLang).toBe("de");
    expect(p.urlCountry).toBe("ch");
  });
});
