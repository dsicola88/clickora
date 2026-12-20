import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildPresellLiteHtml, isPresellLiteHtmlEligible } from "./presellLiteHtml";

describe("presellLiteHtml", () => {
  it("bloqueia tipos com gate", () => {
    assert.equal(isPresellLiteHtmlEligible("cookies"), false);
    assert.equal(isPresellLiteHtmlEligible("builder"), false);
    assert.equal(isPresellLiteHtmlEligible("idade"), false);
  });

  it("permite review/tsl; bloqueia vsl/fantasma (SPA)", () => {
    assert.equal(isPresellLiteHtmlEligible("review"), true);
    assert.equal(isPresellLiteHtmlEligible("tsl"), true);
    assert.equal(isPresellLiteHtmlEligible("fantasma"), false);
    assert.equal(isPresellLiteHtmlEligible("vsl"), false);
  });

  it("gera HTML com CTA track e preload de imagem", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Produto X",
      type: "review",
      language: "pt",
      content: {
        affiliate_link: "https://offer.example/buy",
        product_image_url: "https://cdn.example/hero.jpg",
        article: {
          headline: "Como avaliar Produto X",
          intro: "Texto introdutório com mais de quarenta caracteres para o artigo.",
          cta_label: "Ver oferta",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(built.html, /<!DOCTYPE html>/i);
    assert.match(built.html, /https:\/\/go\.example\.com\/api\/track\/r\/11111111-1111-4111-8111-111111111111/);
    assert.match(built.html, /fetchpriority="high"/);
    assert.match(built.html, /preload/);
    assert.match(built.html, /Como avaliar Produto X/);
  });

  it("CTA lite leva gclid/wbraid/UTMs da chegada para o hop (página sem JS)", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Produto X",
      type: "review",
      content: {
        affiliate_link: "https://offer.example/buy",
        article: { headline: "H", intro: "Texto introdutório longo " + "x".repeat(50), cta_label: "Ver oferta" },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
      landingAttributionQuery: "gclid=Cj0abc&wbraid=W1&utm_source=google",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(
      built.html,
      /href="https:\/\/go\.example\.com\/api\/track\/r\/11111111-1111-4111-8111-111111111111\?gclid=Cj0abc&amp;wbraid=W1&amp;utm_source=google"/,
    );
  });

  it("espelho: track já bakeado mantém to= e recebe gclid/UTMs; /api relativo não duplica", () => {
    const OLD = "22222222-2222-4222-8222-222222222222";
    const to = encodeURIComponent("https://offer.example/buy?aff=1");
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Mirror",
      type: "review",
      content: {
        generationNiche: "white",
        affiliateLink: "https://offer.example/buy?aff=1",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body>
          <a id="rel" href="/api/track/r/${OLD}?to=${to}&amp;source=direct">Rel</a>
          <a id="abs" href="https://old.example.com/api/track/r/${OLD}?to=${to}&source=direct">Abs</a>
          <a id="bare" href="/track/r/${OLD}">Bare</a>
          <a id="mk" href="https://clickora.invalid/__TRACK_OFFER__">Marker</a>
          ${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
      landingAttributionQuery: "gclid=Cj0abc&utm_source=google",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    const base = "https://go.example.com/api/track/r/11111111-1111-4111-8111-111111111111";
    const withTo = `${base}?to=${to}&amp;gclid=Cj0abc&amp;utm_source=google`;
    assert.ok(built.html.includes(`id="rel" href="${withTo}"`), built.html);
    assert.ok(built.html.includes(`id="abs" href="${withTo}"`));
    assert.ok(built.html.includes(`id="bare" href="${base}?gclid=Cj0abc&amp;utm_source=google"`));
    assert.ok(built.html.includes(`id="mk" href="${base}?gclid=Cj0abc&amp;utm_source=google"`));
    assert.doesNotMatch(built.html, /\/api\/api\//);
    assert.doesNotMatch(built.html, new RegExp(OLD));
    assert.doesNotMatch(built.html, /old\.example\.com/);
  });

  it("CTA lite funde sub1/allowlist no hoplink (to=) como a SPA", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Produto X",
      type: "review",
      content: {
        affiliate_link: "https://offer.example/buy?aff=1",
        article: { headline: "H", intro: "Texto introdutório longo " + "x".repeat(50), cta_label: "Ver oferta" },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
      landingAttributionQuery: "gclid=Cj0abc",
      offerForwardQuery: "sub1=s1&tid=T9",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    const to = encodeURIComponent("https://offer.example/buy?aff=1&sub1=s1&tid=T9");
    assert.ok(
      built.html.includes(
        `href="https://go.example.com/api/track/r/11111111-1111-4111-8111-111111111111?to=${to}&amp;gclid=Cj0abc"`,
      ),
    );
  });

  it("link «Versão completa» usa o spaPath com a query da chegada", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Produto X",
      type: "review",
      content: {
        affiliate_link: "https://offer.example/buy",
        article: { headline: "H", intro: "Texto introdutório longo " + "x".repeat(50), cta_label: "Ver oferta" },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
      spaPath: "/p/11111111-1111-4111-8111-111111111111?gclid=G1&utm_source=google",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(built.html, /href="\/p\/11111111-1111-4111-8111-111111111111\?gclid=G1&amp;utm_source=google">Versão completa/);
  });

  it("embute pixel 1×1 sem script quando impressionPixelUrl definido", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Produto X",
      type: "review",
      language: "pt",
      content: {
        affiliate_link: "https://offer.example/buy",
        article: {
          headline: "H",
          intro: "Texto introdutório longo " + "x".repeat(50),
          cta_label: "Ver oferta",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
      impressionPixelUrl:
        "https://go.example.com/api/track/pixel/11111111-1111-4111-8111-111111111111.gif?utm_source=ads",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(built.html, /track\/pixel\/11111111/);
    assert.doesNotMatch(built.html, /<script/i);
  });

  it("recusa sem oferta", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "X",
      type: "review",
      content: {},
      tracking: {},
      trackApiBase: "https://api.example/api",
    });
    assert.equal(built.ok, false);
  });

  it("usa importMirrorSrcDoc no HTML lite (white espelho)", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Visivra",
      type: "review",
      language: "en",
      content: {
        generationNiche: "white",
        affiliateLink: "https://offer.example/buy",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>VISIVRA REVIEW PAGE</h1><a href="https://clickora.invalid/__TRACK_OFFER__">Get Started</a>${"x".repeat(250)}</body></html>`,
        article: {
          headline: "How to review the Tryvisivra offer with transparency",
          intro: "fallback editorial",
          cta_label: "Continue to the official offer page",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(built.html, /VISIVRA REVIEW PAGE/);
    assert.match(built.html, /class="mirror"/);
    assert.match(built.html, /go\.example\.com\/api\/track\/r\/11111111/);
    assert.match(built.html, /max-width:none/);
    assert.doesNotMatch(built.html, /max-width:720px/);
  });

  it("espelho lite repara CTA morto da sales page e não recorta a 720px", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "DentaVive",
      type: "tsl",
      language: "en",
      content: {
        generationNiche: "white",
        affiliateLink: "https://mwzenith.com/11806/19298/15/",
        sourceUrl: "https://denta-vive.com/ecom246",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body>
          <a class="header_button btn_package_scorall">Try It Risk-Free</a>
          <a href="javascript:void(0)">Rush My Order</a>
          <a href="https://clickora.invalid/__TRACK_OFFER__">Add To Cart</a>
          <a href="/common/terms.html">Terms</a>
          ${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(built.html, /Try It Risk-Free/);
    assert.match(built.html, /Rush My Order/);
    assert.ok((built.html.match(/track\/r\/11111111-1111-4111-8111-111111111111/g) || []).length >= 3);
    assert.match(built.html, /https:\/\/denta-vive\.com\/common\/terms\.html/);
    assert.match(built.html, /max-width:none/);
    assert.doesNotMatch(built.html, /class="fold-cta"/);
  });

  it("firstFold: corta o espelho e mantém CTA sticky /track/r/", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "DentaVive",
      type: "tsl",
      language: "en",
      content: {
        generationNiche: "white",
        importPresentation: "firstFold",
        affiliateLink: "https://offer.example/buy",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>Official hero</h1><p>${"sales letter ".repeat(40)}</p><a href="https://clickora.invalid/__TRACK_OFFER__">Buy now</a></body></html>`,
        article: { headline: "Hero", intro: "Intro longa " + "x".repeat(50), cta_label: "See offer" },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(built.html, /class="mirror fold"/);
    assert.match(built.html, /class="fold-cta"/);
    assert.match(built.html, /Official hero/);
    assert.match(built.html, /href="https:\/\/go\.example\.com\/api\/track\/r\/11111111-1111-4111-8111-111111111111"/);
    assert.match(built.html, /See offer/);
  });

  it("essentials: HTML lite ignora espelho mesmo com importMirrorSrcDoc", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Visivra",
      type: "review",
      language: "en",
      content: {
        generationNiche: "white",
        importPresentation: "essentials",
        affiliateLink: "https://offer.example/buy",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>SHOULD NOT EMBED</h1>${"x".repeat(250)}</body></html>`,
        article: {
          headline: "Independent review headline",
          intro: "Original intro " + "y".repeat(80),
          cta_label: "See packages",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.doesNotMatch(built.html, /SHOULD NOT EMBED/);
    assert.doesNotMatch(built.html, /class="mirror"/);
    assert.match(built.html, /Independent review headline/);

    const withPixel = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Produto X",
      type: "review",
      language: "pt",
      content: {
        affiliate_link: "https://offer.example/buy",
        article: {
          headline: "H",
          intro: "Texto introdutório longo " + "x".repeat(50),
          cta_label: "Ver oferta",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
      impressionPixelUrl: "https://go.example.com/api/track/pixel/11111111-1111-4111-8111-111111111111.gif?utm_source=ads",
    });
    assert.equal(withPixel.ok, true);
    if (withPixel.ok) {
      assert.match(withPixel.html, /track\/pixel\/11111111/);
      assert.doesNotMatch(withPixel.html, /<script/i);
    }
    assert.doesNotMatch(built.html, /How to review the Tryvisivra offer with transparency/);
  });

  it("lite remove scripts e on* do espelho antes de embutir (AdsBot)", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "T",
      type: "review",
      language: "pt",
      content: {
        generationNiche: "white",
        affiliateLink: "https://offer.example/buy",
        importMirrorSrcDoc: `<!DOCTYPE html><html><head><base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example"/></head><body><script>window.bad=1</script><img src="x" onerror="alert(1)"><iframe src="https://unknown-tracker.example/x"></iframe><h1>Safe headline</h1>${"y".repeat(250)}</body></html>`,
        article: {
          headline: "H",
          intro: "intro longa " + "a".repeat(50),
          cta_label: "CTA",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.doesNotMatch(built.html, /<script/i);
    assert.doesNotMatch(built.html, /\son\w+\s*=/i);
    assert.doesNotMatch(built.html, /<base\b/i);
    assert.doesNotMatch(built.html, /http-equiv\s*=\s*["']?refresh/i);
    assert.doesNotMatch(built.html, /unknown-tracker\.example/);
    assert.match(built.html, /Safe headline/);
  });

  it("black niche nunca embute espelho no lite", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "Portal",
      type: "review",
      content: {
        generationNiche: "black",
        affiliateLink: "https://offer.example/buy",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>CLONE SALES</h1>${"x".repeat(250)}</body></html>`,
        article: {
          headline: "How to review the Portal offer with transparency",
          intro: "Independent informational content.",
          cta_label: "Continue",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.doesNotMatch(built.html, /CLONE SALES/);
    assert.match(built.html, /How to review the Portal offer with transparency/);
  });

  it("remove Unsubscribe legado no lite HTML preservando checkout, termos e privacidade", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "VisiFlora",
      type: "review",
      content: {
        generationNiche: "white",
        affiliateLink: "https://mwzenith.com/12271/11202/7/?",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body>
          <a href="https://clickora.invalid/__TRACK_OFFER__">Buy Now</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
          <a href="https://www.redwindowrock.com/o-jlfr-j63-06c48ebf33160ccd043a8bbd3f74d911">Unsubscribe</a>
          ${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://honestverdictguide.online/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.doesNotMatch(built.html, /redwindowrock\.com/i);
    assert.doesNotMatch(built.html, /unsubscribe/i);
    assert.match(built.html, /Buy Now/);
    assert.match(built.html, /href="\/privacy"/);
    assert.match(built.html, /href="\/terms"/);
  });

  it("review ignora estrela de rating e não repete o título no corpo", () => {
    const built = buildPresellLiteHtml({
      id: "11111111-1111-4111-8111-111111111111",
      title: "DentaVive",
      type: "review",
      language: "en",
      content: {
        generationNiche: "black",
        affiliateLink: "https://offer.example/hop",
        productImages: [
          "https://denta-vive.com/images/bnr-revw-star.webp",
          "https://denta-vive.com/dtc/images/sixbottles.png",
        ],
        salesText:
          "DentaVive: what to check before you order\n\nThis page is independent information about DentaVive.\n\nWhat to confirm with the seller\n\nSeller identity",
        article: {
          headline: "DentaVive: what to check before you order",
          intro: "This page is independent information about DentaVive.",
          cta_label: "Continue to the seller’s offer page",
        },
      },
      tracking: {},
      trackApiBase: "https://go.example.com/api",
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.match(built.html, /sixbottles\.png/);
    assert.doesNotMatch(built.html, /bnr-revw-star/);
    assert.equal((built.html.match(/<h1>DentaVive: what to check before you order<\/h1>/g) || []).length, 1);
    assert.doesNotMatch(built.html, /<p class="intro">DentaVive: what to check before you order/);
    assert.match(built.html, /What to confirm with the seller/);
    assert.match(built.html, /track\/r\/11111111-1111-4111-8111-111111111111/);
  });
});
