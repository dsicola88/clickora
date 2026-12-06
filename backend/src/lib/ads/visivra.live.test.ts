import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adTextLength } from "./adText";
import { buildDeterministicBundle } from "./adBundle";
import { prepareCampaignInput } from "./campaignBrief";
import { validateBundle } from "./adValidate";
import { buildDeterministicKeywords } from "../keywordGenerator";
import { resolveCampaignProductName } from "./productPageIdentity";

const LIVE_URL = "https://mwzenith.com/12679/3986/46/";

describe("visivra live — nome do produto", () => {
  it("prepareCampaignInput não devolve PV V2; usa Visivra + RSA MAG", async () => {
    const prepared = await prepareCampaignInput({
      product: "",
      language: "en",
      affiliate_platform: "buygoods",
      product_url: LIVE_URL,
      funnel: "BOTTOM",
      market: "US",
      final_url: "https://example.com/track/r/visivra",
    });
    assert.match(prepared.input.product, /visivra/i);
    assert.equal(/^(pv\s*v?2)$/i.test(prepared.input.product.trim()), false);
    assert.equal(/^\s*you save/i.test(prepared.input.price_note ?? ""), false);

    const keywords = buildDeterministicKeywords(prepared.input.product, "en");
    const bundle = buildDeterministicBundle(prepared.input, keywords);
    const notes = [prepared.input.price_note, prepared.input.offer_note, prepared.input.guarantee_note]
      .filter(Boolean)
      .join("\n");
    const issues = validateBundle(bundle, notes);
    assert.equal(issues.filter((i) => i.level === "invalid").length, 0);
    assert.ok(bundle.headlines.every((h) => adTextLength(h.text) <= 30));
    assert.ok(bundle.descriptions.every((d) => adTextLength(d.text) <= 90));
    assert.equal(bundle.sitelinks.length, 4);
    assert.ok(bundle.sitelinks.some((s) => /Buy |Official|Save |\$|Guarantee/i.test(s.text)));
    console.log(
      JSON.stringify(
        {
          product: prepared.input.product,
          title: prepared.analysis.pageTitle,
          price: prepared.input.price_note,
          offer: prepared.input.offer_note,
          headlines: bundle.headlines.map((h) => h.text),
          descriptions: bundle.descriptions.map((d) => d.text),
          sitelinks: bundle.sitelinks.map((s) => s.text),
        },
        null,
        2,
      ),
    );
  });

  it("identity com HTML mínimo do bug", () => {
    const html = `<title>PV V2</title><meta property="og:site_name" content="VISIVRA | BG - WHITE"><p>VISIVRA VISIVRA VISIVRA What is VISIVRA Buy VISIVRA</p>`;
    const id = resolveCampaignProductName({ userProduct: "", html, productNameSource: "auto" });
    assert.match(id.effectiveProduct, /visivra/i);
  });
});
