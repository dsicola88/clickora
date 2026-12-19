import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyIsolatedLandingAttribution,
  buildEssentialsIsolatedHtml,
  buildIsolatedLanderHtml,
  hashIsolatedHtml,
} from "./isolatedLanderHtml";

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

  it("snapshot isolado leva gclid/gad_source/UTMs ao hop e ao pixel", () => {
    const html = buildEssentialsIsolatedHtml({
      title: "Review",
      content: { ctaText: "See packages" },
      trackHref: "https://lp.example/api/track/r/5f481f91-493a-46c8-9eaa-f1c29bfda675",
      impressionPixelUrl: "https://lp.example/api/track/pixel/5f481f91-493a-46c8-9eaa-f1c29bfda675.gif",
    });
    const attributed = applyIsolatedLandingAttribution(
      html,
      "gclid=TESTGCLID123&gad_source=1&utm_source=google&wbraid=WBRAIDTEST",
    );
    assert.match(attributed, /track\/r\/5f481f91-493a-46c8-9eaa-f1c29bfda675\?[^"]*gclid=TESTGCLID123/);
    assert.match(attributed, /gad_source=1/);
    assert.match(attributed, /utm_source=google/);
    assert.match(attributed, /wbraid=WBRAIDTEST/);
    assert.match(attributed, /track\/pixel\/5f481f91-493a-46c8-9eaa-f1c29bfda675\.gif\?[^"]*gclid=TESTGCLID123/);
    assert.doesNotMatch(attributed, /user-agent|AdsBot/i);
  });
});
