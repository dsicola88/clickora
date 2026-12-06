import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adTextLength } from "./adText";
import { buildDeterministicBundle, localeFor, type AdGenerateInput } from "./adBundle";
import { buildDeterministicKeywords } from "../keywordGenerator";
import { validateBundle } from "./adValidate";
import { winningDescriptions, winningHeadlines } from "./winningCopy";

const ALPHA: AdGenerateInput = {
  product: "Alpha Fuel Pro",
  language: "en",
  market: "US",
  platform: "google",
  objective: "purchase",
  funnel: "BOTTOM",
  price_note: "$49 Per Bottle",
  offer_note: "You Save $120",
  guarantee_note: "60-Day Money-Back Guarantee",
  promotion: { kind: "percent", value: "50", item: "Alpha Fuel Pro", url: "https://mwzenith.com/11946/30634/27/" },
  product_url: "https://mwzenith.com/11946/30634/27/",
  final_url: "https://example.com/track/r/demo",
};

describe("winning copy qualidade MAG + limites 30/90", () => {
  it("EN Alpha Fuel Pro: títulos ≤30, descrições ≤90, oferta dinâmica", () => {
    const locale = localeFor("en", "US");
    const headlines = winningHeadlines(ALPHA, locale, 30);
    const descriptions = winningDescriptions(ALPHA, locale, [], 90);
    assert.ok(headlines.length >= 8);
    assert.ok(descriptions.length === 4);
    for (const h of headlines) assert.ok(adTextLength(h.text) <= 30, h.text);
    for (const d of descriptions) assert.ok(adTextLength(d) <= 90, d);
    const hblob = headlines.map((h) => h.text).join("\n");
    assert.match(hblob, /Official Site/i);
    assert.match(hblob, /\$49/);
    assert.match(hblob, /50%\s*Off|Get 50%/i);
    assert.match(hblob, /Save \$120|Buy Here Save/i);
    assert.match(hblob, /60 Days Money Guarantee/i);
    assert.equal(/see the offer|open the .* offer page/i.test(hblob), false);
    const dblob = descriptions.join("\n");
    assert.match(dblob, /\$49|50%|60|Save \$120/i);
    assert.ok(descriptions.every((d) => /Alpha Fuel Pro/i.test(d)), "nome completo nas descrições");
    assert.equal(/erectile|dysfunction|\bED\b/i.test(hblob + "\n" + dblob), false);
  });

  it("adapta idioma (pt/es/de/fr/it) com mesmos limites e sinais", () => {
    for (const language of ["pt", "es", "de", "fr", "it"] as const) {
      const input: AdGenerateInput = {
        ...ALPHA,
        language,
        market: language === "pt" ? "BR" : language === "es" ? "MX" : language === "de" ? "DE" : language === "fr" ? "FR" : "IT",
      };
      const locale = localeFor(input.language, input.market);
      const headlines = winningHeadlines(input, locale, 30);
      const descriptions = winningDescriptions(input, locale, [], 90);
      assert.ok(headlines.length >= 6, language);
      assert.ok(descriptions.length >= 3, language);
      for (const h of headlines) assert.ok(adTextLength(h.text) <= 30, `${language}: ${h.text}`);
      for (const d of descriptions) assert.ok(adTextLength(d) <= 90, `${language}: ${d}`);
      assert.ok(headlines.some((h) => /\$49|50%|60|\$120|Rabatt|desconto|descuento|réduction|sconto|garant/i.test(h.text)), language);
    }
  });

  it("bundle completo inválidos=0 e ≥8 títulos com sinais", () => {
    const keywords = buildDeterministicKeywords(ALPHA.product, "en");
    const bundle = buildDeterministicBundle(ALPHA, keywords);
    const notes = [ALPHA.price_note, ALPHA.offer_note, ALPHA.guarantee_note].join("\n");
    const issues = validateBundle(bundle, notes);
    assert.equal(issues.filter((i) => i.level === "invalid").length, 0);
    assert.ok(bundle.headlines.length >= 8);
    assert.equal(bundle.descriptions.length, 4);
    assert.ok(bundle.headlines.every((h) => adTextLength(h.text) <= 30));
    assert.ok(bundle.descriptions.every((d) => adTextLength(d.text) <= 90));
    assert.equal(bundle.sitelinks.length, 4);
    assert.ok(bundle.sitelinks.every((s) => adTextLength(s.text) <= 25));
    assert.ok(bundle.sitelinks.every((s) => adTextLength(s.description1) <= 35));
    assert.ok(bundle.sitelinks.every((s) => adTextLength(s.description2) <= 35));
    const sl = bundle.sitelinks.map((s) => s.text).join(" | ");
    assert.match(sl, /Buy |\$49|Save |Guarantee|Official/i);
  });

  it("nome longo: encurta produto em vez de falhar o título", () => {
    const input: AdGenerateInput = {
      product: "Super Premium Ultra Botanical Blend Complex Formula Max",
      language: "en",
      market: "US",
      platform: "google",
      objective: "purchase",
      funnel: "BOTTOM",
      price_note: "$39",
    };
    const headlines = winningHeadlines(input, localeFor("en", "US"), 30);
    assert.ok(headlines.length >= 3);
    assert.ok(headlines.every((h) => adTextLength(h.text) <= 30));
    assert.ok(headlines.some((h) => /Just \$39|Official Site|Buy /i.test(h.text)));
  });
});
