import { describe, expect, it } from "vitest";
import {
  PRESELL_EN_MARKET_PACKS,
  affiliateDisclosureForEnMarket,
  assertPackConsentMatchesPolicy,
  getPresellEnMarketPack,
  resolvePresellEnMarketPackFromCountry,
} from "./presellEnMarketPacks";
import { isPresellPageStyleId } from "./presellPageStyles";

describe("presellEnMarketPacks", () => {
  it("cobre US/UK/AU/CA/DE/CH/NL com peles e modos distintos", () => {
    expect(PRESELL_EN_MARKET_PACKS.map((p) => p.id)).toEqual([
      "US",
      "UK",
      "AU",
      "CA",
      "DE",
      "CH",
      "NL",
    ]);
    const styles = new Set(PRESELL_EN_MARKET_PACKS.map((p) => p.suggestedPageStyle));
    const modes = new Set(PRESELL_EN_MARKET_PACKS.map((p) => p.suggestedImportPresentation));
    expect(styles.size).toBeGreaterThanOrEqual(5);
    expect(modes.size).toBeGreaterThanOrEqual(2);
    for (const pack of PRESELL_EN_MARKET_PACKS) {
      expect(isPresellPageStyleId(pack.suggestedPageStyle)).toBe(true);
      expect(assertPackConsentMatchesPolicy(pack)).toBe(pack.consentMode);
    }
  });

  it("resolve país e disclosure EN", () => {
    expect(getPresellEnMarketPack("UK")?.offerMarket).toBe("UK");
    expect(resolvePresellEnMarketPackFromCountry("DE")?.id).toBe("DE");
    expect(resolvePresellEnMarketPackFromCountry("CH")?.suggestedPageStyle).toBe("legalMinimal");
    expect(affiliateDisclosureForEnMarket("en", "NL")).toMatch(/commission/i);
    expect(affiliateDisclosureForEnMarket("pt", "US")).toBeNull();
    expect(getPresellEnMarketPack("DE")?.language).toBe("de");
    expect(getPresellEnMarketPack("CH")?.language).toBe("de");
  });
});
