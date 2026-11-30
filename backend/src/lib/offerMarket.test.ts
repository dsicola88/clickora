import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeOfferMarket, OFFER_MARKET_META, OFFER_MARKETS, readOfferMarketFromContent } from "./offerMarket";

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
});
