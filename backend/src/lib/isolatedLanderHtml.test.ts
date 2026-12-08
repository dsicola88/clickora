import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildEssentialsIsolatedHtml, buildIsolatedLanderHtml, hashIsolatedHtml } from "./isolatedLanderHtml";

describe("isolatedLanderHtml", () => {
  it("essentials inclui título, CTA track e sem cloaking por UA", () => {
    const html = buildEssentialsIsolatedHtml({
      title: "Visivra",
      content: { article: { headline: "Reviews", intro: "Texto", cta_label: "Ver oferta" } },
      trackHref: "https://lp.example/api/track/r/abc",
      lang: "pt-BR",
    });
    assert.match(html, /<title>Visivra<\/title>/);
    assert.match(html, /href="https:\/\/lp\.example\/api\/track\/r\/abc"/);
    assert.match(html, /Ver oferta/);
    assert.doesNotMatch(html, /user-agent|AdsBot/i);
  });

  it("cookies (não lite) cai em essentials com track", () => {
    const { html, source } = buildIsolatedLanderHtml({
      id: "p1",
      title: "Cookies page",
      type: "cookies",
      content: { productName: "X", ctaText: "Continuar" },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p1",
      impressionPixelUrl: "https://lp.example/api/track/pixel/p1.gif",
    });
    assert.equal(source, "essentials");
    assert.match(html, /track\/r\/p1/);
    assert.match(html, /track\/pixel\/p1\.gif/);
    assert.equal(hashIsolatedHtml(html).length, 64);
  });
});
