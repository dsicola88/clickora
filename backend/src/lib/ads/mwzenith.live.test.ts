/**
 * Live audit: Alpha Fuel Pro (mwzenith) — fetch real page OR use page_text fixture path.
 * Run: node --import tsx --test src/lib/ads/mwzenith.live.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { adTextLength } from "./adText";
import { buildDeterministicBundle, type AdGenerateInput } from "./adBundle";
import { prepareCampaignInput } from "./campaignBrief";
import { validateBundle, validationSummary } from "./adValidate";
import { buildDeterministicKeywords } from "../keywordGenerator";
import { offerSignals } from "./winningCopy";

const LIVE_URL = "https://mwzenith.com/11946/30634/27/";

function notesFor(input: AdGenerateInput): string {
  return [input.price_note, input.offer_note, input.guarantee_note, input.description]
    .filter(Boolean)
    .join("\n");
}

describe("mwzenith live Alpha Fuel Pro", () => {
  it("prepareCampaignInput na URL real: nome, preço, garantia, RSA válido", async () => {
    const prepared = await prepareCampaignInput({
      product: "",
      language: "en",
      affiliate_platform: "buygoods",
      product_url: LIVE_URL,
      funnel: "BOTTOM",
      market: "US",
    });

    assert.match(prepared.input.product, /alpha\s*fuel/i);
    assert.equal(prepared.analysis.pageStatus, "fetched");
    assert.ok(prepared.input.price_note, "price_note required");
    assert.equal(/9\.95|shipping/i.test(prepared.input.price_note ?? ""), false, "must not use shipping as product price");
    assert.match(prepared.input.price_note ?? "", /\$49\s*Per Bottle/i);
    assert.ok(
      prepared.input.guarantee_note ||
        prepared.analysis.facts.some((f) => /garantia|reembolso|money/i.test(f.label + f.value)),
    );

    const signals = offerSignals(prepared.input);
    assert.equal(signals.price, "$49");
    assert.equal(signals.guaranteeDays, "60");
    assert.equal(signals.percent, "50");
    assert.ok(signals.saveAmount === "$120" || /You Save \$120/i.test(prepared.input.offer_note ?? ""));

    const keywords = buildDeterministicKeywords(prepared.input.product, "en");
    const bundle = buildDeterministicBundle(prepared.input, keywords);
    const notes = notesFor(prepared.input);
    const issues = validateBundle(bundle, notes);
    const summary = validationSummary(issues);

    assert.ok(bundle.headlines.length >= 3);
    assert.ok(bundle.descriptions.length >= 2);
    for (const h of bundle.headlines) {
      assert.ok(adTextLength(h.text) <= 30, `headline over: ${h.text}`);
    }
    for (const d of bundle.descriptions) {
      assert.ok(adTextLength(d.text) <= 90, `desc over: ${d.text}`);
    }
    for (const c of bundle.callouts) {
      assert.ok(adTextLength(c.text) <= 25, `callout over: ${c.text}`);
    }

    const blob = [
      ...bundle.headlines.map((h) => h.text),
      ...bundle.descriptions.map((d) => d.text),
      ...bundle.callouts.map((c) => c.text),
    ].join("\n");
    assert.equal(/erectile|dysfunction|\bED\b/i.test(blob), false, "ads must not use hard ED claims");

    assert.equal(summary.invalid ?? 0, 0, JSON.stringify(issues.filter((i) => i.level === "invalid")));

    console.log(
      JSON.stringify(
        {
          product: prepared.input.product,
          price_note: prepared.input.price_note,
          guarantee_note: prepared.input.guarantee_note,
          signals,
          headlines: bundle.headlines.map((h) => h.text),
          descriptions: bundle.descriptions.map((d) => d.text),
          callouts: bundle.callouts.map((c) => c.text),
          sitelinks: bundle.sitelinks.map((s) => s.text),
          validation: summary,
        },
        null,
        2,
      ),
    );
  });
});
