import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyOfferMarketToContent,
  normalizeOfferMarket,
  OFFER_MARKET_META,
  OFFER_MARKETS,
  readOfferMarketFromContent,
} from "./offerMarket";

describe("offerMarket", () => {
  it("normaliza apenas os mercados suportados US, CA, AU, UK", () => {
    assert.deepEqual([...OFFER_MARKETS], ["US", "CA", "AU", "UK"]);
    assert.equal(normalizeOfferMarket("us"), "US");
    assert.equal(normalizeOfferMarket(" ca "), "CA");
    assert.equal(normalizeOfferMarket("AU"), "AU");
    assert.equal(normalizeOfferMarket("UK"), "UK");
    assert.equal(normalizeOfferMarket("GB"), "UK");
    assert.equal(normalizeOfferMarket("BR"), undefined);
    assert.equal(normalizeOfferMarket(null), undefined);
  });

  it("lê offerMarket / offer_market de content sem misturar com consentimento/privacidade", () => {
    assert.equal(readOfferMarketFromContent({ offerMarket: "ca" }), "CA");
    assert.equal(readOfferMarketFromContent({ offer_market: "uk" }), "UK");
    assert.equal(readOfferMarketFromContent({ marketCountry: "BR", offerMarket: "US" }), "US");
    assert.equal(readOfferMarketFromContent({ marketCountry: "DE" }), undefined);
    assert.equal(OFFER_MARKET_META.AU.currencyCode, "AUD");
  });

  it("um offerMarket inválido não esconde offer_market válido", () => {
    const content: Record<string, unknown> = { offerMarket: "BR", offer_market: "gb", title: "Kit" };
    assert.equal(applyOfferMarketToContent(content), "UK");
    assert.equal(content.offerMarket, "UK");
    assert.equal("offer_market" in content, false);
    assert.equal(content.title, "Kit");

    const cleared: Record<string, unknown> = { offerMarket: "MX" };
    assert.equal(applyOfferMarketToContent(cleared), undefined);
    assert.equal("offerMarket" in cleared, false);
  });
});
