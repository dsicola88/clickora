import { describe, expect, it } from "vitest";
import {
  PRESELL_EN_MARKET_PACKS,
  affiliateDisclosureForEnMarket,
  assertPackConsentMatchesPolicy,
  getPresellEnMarketPack,
  resolvePresellEnMarketPackFromCountry,
} from "./presellEnMarketPacks";
import { defaultAffiliateDisclosureSetting } from "./presellPublicComplianceCopy";
import { htmlLangForPresell } from "./presellUiStrings";

describe("presellEnMarketPacks", () => {
  it("expõe US, UK e AU com países e mercados coerentes", () => {
    expect(PRESELL_EN_MARKET_PACKS.map((p) => p.id)).toEqual(["US", "UK", "AU"]);
    expect(getPresellEnMarketPack("US")?.marketCountry).toBe("US");
    expect(getPresellEnMarketPack("UK")?.marketCountry).toBe("GB");
    expect(getPresellEnMarketPack("UK")?.offerMarket).toBe("UK");
    expect(getPresellEnMarketPack("AU")?.offerMarket).toBe("AU");
  });

  it("resolve país GB/UK → pacote UK; consentimento bate com a política", () => {
    expect(resolvePresellEnMarketPackFromCountry("gb")?.id).toBe("UK");
    expect(resolvePresellEnMarketPackFromCountry("UK")?.id).toBe("UK");
    for (const pack of PRESELL_EN_MARKET_PACKS) {
      expect(assertPackConsentMatchesPolicy(pack)).toBe(pack.consentMode);
      expect(htmlLangForPresell(pack.language, pack.marketCountry)).toBe(pack.htmlLang);
    }
  });

  it("disclosure local só para EN + US/UK/AU", () => {
    expect(affiliateDisclosureForEnMarket("en", "US")).toMatch(/Advertising Disclosure/i);
    expect(affiliateDisclosureForEnMarket("en", "GB")).toMatch(/Ad disclosure/i);
    expect(affiliateDisclosureForEnMarket("en", "AU")).toMatch(/Advertising disclosure/i);
    expect(affiliateDisclosureForEnMarket("pt-BR", "US")).toBeNull();
    expect(affiliateDisclosureForEnMarket("en", "DE")).toBeNull();
  });

  it("defaultAffiliateDisclosureSetting usa o pacote quando há mercado EN", () => {
    const us = defaultAffiliateDisclosureSetting("en", "US");
    const uk = defaultAffiliateDisclosureSetting("en", "GB");
    const generic = defaultAffiliateDisclosureSetting("en");
    expect(us).not.toBe(generic);
    expect(uk).not.toBe(us);
    expect(defaultAffiliateDisclosureSetting("de", "US")).toMatch(/Provision|unabhängig/i);
  });
});
