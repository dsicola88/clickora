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

  it("cookies no hosting isolado inclui banner e track, sem depender do Aceitar para o pixel", () => {
    const { html, source } = buildIsolatedLanderHtml({
      id: "p1",
      title: "Cookies page",
      type: "cookies",
      language: "en",
      content: {
        productName: "X",
        ctaText: "Continuar",
        affiliateLink: "https://offer.example/hop",
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p1",
      impressionPixelUrl: "https://lp.example/api/track/pixel/p1.gif",
    });
    assert.equal(source, "lite");
    assert.match(html, /track\/r\/p1/);
    assert.match(html, /track\/pixel\/p1\.gif/);
    assert.match(html, /id="ck-banner"/);
    assert.match(html, /Accept/);
    assert.doesNotMatch(html, /Versão completa/);
    assert.equal(hashIsolatedHtml(html).length, 64);
  });

  it("white essentials ignora o espelho e serve layout Super Presell", () => {
    const { html, source } = buildIsolatedLanderHtml({
      id: "p-ess",
      title: "Gadget",
      type: "tsl",
      language: "en",
      content: {
        generationNiche: "white",
        importPresentation: "essentials",
        affiliateLink: "https://offer.example/hop",
        title: "Gadget Pro",
        salesText: "Short independent summary of the offer for the visitor.",
        productImages: ["https://cdn.example/hero.jpg"],
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>FULL SALES PAGE CLONE</h1>${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-ess",
    });
    assert.equal(source, "lite");
    assert.match(html, /Gadget Pro/);
    assert.match(html, /track\/r\/p-ess/);
    assert.doesNotMatch(html, /FULL SALES PAGE CLONE/);
    assert.doesNotMatch(html, /class="mirror"/);
  });

  it("white firstFold corta o espelho e mantém CTA /track/r/", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-fold",
      title: "Gadget",
      type: "tsl",
      language: "en",
      content: {
        generationNiche: "white",
        importPresentation: "firstFold",
        affiliateLink: "https://offer.example/hop",
        ctaText: "See offer",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>Hero fold</h1>${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-fold",
    });
    assert.match(html, /Hero fold/);
    assert.match(html, /class="mirror fold"/);
    assert.match(html, /class="fold-cta"/);
    assert.match(html, /track\/r\/p-fold/);
    assert.doesNotMatch(html, /Versão completa/);
  });

  it("black/informativa nunca clona a sales page no hosting isolado", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-black",
      title: "Produto",
      type: "review",
      language: "en",
      content: {
        generationNiche: "black",
        affiliateLink: "https://offer.example/hop",
        title: "Independent notes",
        salesText: "This page is independent information about the product.",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>MIRACLE CLAIMS PAGE</h1>${"x".repeat(250)}</body></html>`,
        article: {
          headline: "Independent notes",
          intro: "This page is independent information about the product and the seller.",
          cta_label: "See official site",
        },
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-black",
    });
    assert.doesNotMatch(html, /MIRACLE CLAIMS PAGE/);
    assert.match(html, /Independent notes/);
    assert.match(html, /track\/r\/p-black/);
  });

  it("não usa seta/botão como hero", () => {
    const html = buildEssentialsIsolatedHtml({
      title: "DentaVive",
      content: {
        productName: "DentaVive",
        productImages: [
          "https://denta-vive.com/images/btn-arw.webp",
          "https://denta-vive.com/dtc/images/sixbottles.png",
        ],
      },
      trackHref: "https://lp.example/api/track/r/abc",
    });
    assert.match(html, /sixbottles\.png/);
    assert.doesNotMatch(html, /btn-arw/);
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
