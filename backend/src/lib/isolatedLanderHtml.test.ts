import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyIsolatedLandingAttribution,
  buildEssentialsIsolatedHtml,
  buildIsolatedLanderHtml,
  hashIsolatedHtml,
  upgradeIsolatedCookieBannerSpace,
  upgradeIsolatedCookieChoiceKey,
  applyIsolatedCookiePolicyLink,
  isolatedCookiePolicyHref,
  isolatedLegalKind,
  buildIsolatedLegalHtml,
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
    assert.match(html, /data-cookie-style="classicBar"/);
    assert.match(html, /data-cookie-redirect="0"/);
    assert.match(html, /data-presell-type="cookies"/);
    assert.doesNotMatch(html, /id="ck-accept"[^>]*href=/);
    assert.doesNotMatch(html, /Versão completa/);
    assert.equal(hashIsolatedHtml(html).length, 64);
  });

  it("cookies isolado respeita estilo e Aceitar → /track/r/ só com opt-in", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-ck",
      title: "Cookies page",
      type: "cookies",
      language: "en",
      settings: { cookieBannerStyle: "darkBar", cookieRedirectToOffer: true, pageStyle: "softTrust" },
      content: {
        productName: "X",
        ctaText: "Continuar",
        affiliateLink: "https://offer.example/hop",
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-ck",
      impressionPixelUrl: "https://lp.example/api/track/pixel/p-ck.gif",
      landingAttributionQuery: "gclid=CKSTYLE&utm_source=google_ads",
    });
    assert.match(html, /data-cookie-style="darkBar"/);
    assert.match(html, /data-cookie-redirect="1"/);
    assert.match(html, /data-page-style="softTrust"/);
    assert.match(html, /localStorage\.getItem\("ck_choice:p-ck"\)/);
    assert.doesNotMatch(html, /localStorage\.getItem\("ck_choice"\)/);
    assert.match(html, /id="ck-accept"[^>]*href="https:\/\/lp\.example\/api\/track\/r\/p-ck\?[^"]*gclid=CKSTYLE/);
    assert.match(html, /track\/pixel\/p-ck\.gif/);
    assert.match(html, /a\.tagName === "A"/);
    assert.doesNotMatch(html, /user-agent|AdsBot/i);
  });

  it("banner de cookies fica no body exterior, fora do espelho", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-ck-out",
      title: "Cookies page",
      type: "cookies",
      language: "en",
      settings: { cookieBannerStyle: "classicBar", pageStyle: "foldHero" },
      content: {
        generationNiche: "white",
        importPresentation: "mirror",
        affiliateLink: "https://offer.example/hop",
        ctaText: "See offer",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>Hero fold</h1>${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-ck-out",
    });
    const bannerAt = html.indexOf('id="ck-banner"');
    const mainClose = html.toLowerCase().lastIndexOf("</main>");
    const outerBodyClose = html.toLowerCase().lastIndexOf("</body>");
    assert.ok(bannerAt > mainClose, "banner deve ficar depois do conteúdo principal");
    assert.ok(bannerAt < outerBodyClose, "banner deve ficar no documento exterior");
    assert.match(html, /class="mirror"/);
    assert.doesNotMatch(html, /class="mirror fold"/);
    assert.match(html, /padding-bottom:var\(--ck-banner-h,12rem\)!important/);
    assert.match(html, /\.fold-cta\{bottom:var\(--ck-banner-h,12rem\)!important\}/);
    assert.match(html, /padding-bottom:var\(--ck-banner-h,16rem\)!important/);
    assert.match(html, /ck-banner-space-js/);
    assert.match(html, /DOMContentLoaded/);
    assert.match(html, /#ck-banner\[data-cookie-style="cornerCard"\]/);
    assert.match(html, /#ck-banner\[data-cookie-style="floatingCard"\]/);
    assert.match(html, /ck-banner-space/);
    assert.match(html, /href="\/aviso-cookies\?lang=en"/);
    assert.doesNotMatch(html, /denta-vive\.com\/aviso-cookies/);
  });

  it("snapshot antigo recupera o espaço do banner por cima do CSS do espelho", () => {
    const stale = `<!DOCTYPE html><html><head><style id="ck-banner-space">body{padding-bottom:11rem}</style></head><body>
<div class="fold-cta"><a class="cta" href="/api/track/r/x">Add To Cart</a></div>
<div id="ck-banner"></div>
<script>if (b) b.remove();</script>
</body></html>`;
    const out = upgradeIsolatedCookieBannerSpace(stale);
    assert.match(out, /padding-bottom:var\(--ck-banner-h,12rem\)!important/);
    assert.match(out, /\.fold-cta\{bottom:var\(--ck-banner-h,12rem\)!important\}/);
    assert.match(out, /ck-banner-space-js/);
    assert.match(out, /DOMContentLoaded/);
    assert.match(out, /getElementById\("ck-banner-space"\)/);
    assert.doesNotMatch(out, /body\{padding-bottom:11rem\}<\/style>/);
  });

  it("política de cookies fica na lander e respeita URL dedicada", () => {
    assert.equal(isolatedCookiePolicyHref({}, "pt"), "/aviso-cookies?lang=pt");
    assert.equal(isolatedCookiePolicyHref({ cookiePolicyUrl: "/privacidade" }, "en"), "/aviso-cookies?lang=en");
    assert.equal(
      isolatedCookiePolicyHref({ cookiePolicyUrl: "https://www.dclickora.com/privacy" }, "en"),
      "/aviso-cookies?lang=en",
    );
    assert.equal(
      isolatedCookiePolicyHref({ cookiePolicyUrl: "https://producer.example/cookie-policy" }, "en"),
      "https://producer.example/cookie-policy",
    );
    const stale = `<div id="ck-banner"><p>Cookies <a href="https://denta-vive.com/aviso-cookies" style="color:#1d4ed8" target="_blank" rel="noopener noreferrer">Cookie Policy</a></p><div><a id="ck-accept" href="/api/track/r/x">Accept</a></div></div>`;
    const local = applyIsolatedCookiePolicyLink(stale, {}, "en");
    assert.match(local, /href="\/aviso-cookies\?lang=en"/);
    assert.doesNotMatch(local, /denta-vive\.com\/aviso-cookies/);
    assert.match(local, /id="ck-accept"/);
    const custom = applyIsolatedCookiePolicyLink(stale, { cookiePolicyUrl: "https://producer.example/cookie-policy" }, "en");
    assert.match(custom, /href="https:\/\/producer\.example\/cookie-policy"/);
    assert.match(custom, /target="_blank"/);
  });

  it("aviso legal isolado usa o idioma do visitante e cobre o aviso médico", () => {
    assert.equal(isolatedLegalKind("/aviso-cookies?lang=pt"), "cookies");
    assert.equal(isolatedLegalKind("/aviso-medico"), "medical");
    const html = buildIsolatedLegalHtml("cookies", "pt");
    assert.match(html, /<html lang="pt">/);
    assert.match(html, /Aviso de cookies/);
    assert.match(buildIsolatedLegalHtml("medical", "en"), /Medical disclaimer/);
  });

  it("espelho fiel mantém a sales page inteira mesmo com pele de 1ª dobra", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-style",
      title: "Gadget",
      type: "cookies",
      language: "en",
      settings: { pageStyle: "foldTall", cookieBannerStyle: "darkBar" },
      content: {
        generationNiche: "white",
        importPresentation: "mirror",
        affiliateLink: "https://offer.example/hop",
        ctaText: "See offer",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><h1>Hero fold</h1><a href="https://offer.example/buy">Add To Cart</a>${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-style",
    });
    assert.match(html, /data-page-style="foldTall"/);
    assert.match(html, /class="mirror"/);
    assert.doesNotMatch(html, /class="mirror fold"/);
    assert.doesNotMatch(html, /class="fold-cta"/);
    assert.match(html, /id="ck-banner"/);
    assert.match(html, /track\/r\/p-style/);
  });

  it("snapshot antigo com ck_choice global passa a lembrar só esta presell", () => {
    const stale = `<div id="ck-banner"></div><script>if (localStorage.getItem("ck_choice")) {} localStorage.setItem("ck_choice", "close");</script>`;
    const out = upgradeIsolatedCookieChoiceKey(stale, "a1be56b5-3370-49fd-875f-5c18679b0abb");
    assert.match(out, /ck_choice:a1be56b5-3370-49fd-875f-5c18679b0abb/);
    assert.doesNotMatch(out, /getItem\("ck_choice"\)/);
  });

  it("tipo idade no hosting isolado mostra gate e mantém CTA /track/r/", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-age",
      title: "Offer",
      type: "idade",
      language: "en",
      settings: { minAge: "21", pageStyle: "classicLight" },
      content: {
        affiliateLink: "https://offer.example/hop",
        title: "Independent notes",
        ctaText: "See offer",
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-age",
    });
    assert.match(html, /data-presell-type="idade"/);
    assert.match(html, /data-presell-gate="idade"/);
    assert.match(html, /21 or older/);
    assert.match(html, /track\/r\/p-age/);
    assert.doesNotMatch(html, /user-agent|AdsBot/i);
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

  it("cookies isolado repara Yes! I Want com href # para /track/r/", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-yes",
      title: "Cookies page",
      type: "cookies",
      language: "en",
      content: {
        generationNiche: "white",
        importPresentation: "mirror",
        affiliateLink: "https://offer.example/hop",
        ctaText: "See offer",
        importMirrorSrcDoc: `<!DOCTYPE html><html><body><a href="#" class="pkgbtn dtcs2btn">Yes! I Want DentaVive</a><a href="https://vendor.example/privacy">Privacy Policy</a>${"x".repeat(250)}</body></html>`,
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-yes",
      landingAttributionQuery: "gclid=YESGCLID",
    });
    assert.match(html, /Yes! I Want DentaVive/);
    assert.match(html, /href="https:\/\/lp\.example\/api\/track\/r\/p-yes\?[^"]*gclid=YESGCLID"/);
    assert.match(html, /href="https:\/\/vendor\.example\/privacy"/);
    assert.doesNotMatch(html, /href="#"/);
  });

  it("segmentação isolada usa settings, hop /track/r/ e Fechar não navega", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-seg",
      title: "Offer",
      type: "segmentacao",
      language: "en",
      settings: {
        pageStyle: "classicLight",
        segmentationTitle: "Pick a path",
        segmentationReviewLabel: "Read review",
        segmentationOfficialLabel: "Go official",
        segmentationReviewUrl: "https://offer.example/review",
        segmentationOfferUrl: "https://offer.example/hop",
        segmentationAllowClose: true,
      },
      content: {
        affiliateLink: "https://offer.example/hop",
        title: "Independent notes",
        ctaText: "See offer",
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-seg",
      landingAttributionQuery: "gclid=SEGCLID",
    });
    assert.match(html, /data-presell-type="segmentacao"/);
    assert.match(html, /Pick a path/);
    assert.match(html, /id="ck-seg-close"/);
    const gateAt = html.indexOf('id="ck-gate"');
    const mainClose = html.toLowerCase().lastIndexOf("</main>");
    const outerBodyClose = html.toLowerCase().lastIndexOf("</body>");
    assert.ok(gateAt > mainClose && gateAt < outerBodyClose);
    assert.match(html, /id="ck-gate-yes"[^>]*href="https:\/\/lp\.example\/api\/track\/r\/p-seg\?[^"]*to=/);
    assert.match(html, /co_seg%3Dreview|co_seg=review/);
    assert.match(html, /gclid=SEGCLID/);
    assert.doesNotMatch(html, /user-agent|AdsBot/i);
  });

  it("vsl isolado injeta iframe YouTube e CTA /track/r/", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-vsl",
      title: "Offer",
      type: "vsl",
      language: "en",
      videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      settings: { pageStyle: "classicLight" },
      content: {
        affiliateLink: "https://offer.example/hop",
        title: "Video offer",
        ctaText: "See offer",
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-vsl",
    });
    assert.match(html, /data-presell-vsl="1"/);
    assert.match(html, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
    assert.match(html, /track\/r\/p-vsl/);
  });

  it("desconto isolado mostra a faixa da origem e mantém o CTA", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-off",
      title: "Offer",
      type: "desconto",
      language: "en",
      settings: { discountPercent: 30, pageStyle: "commerceClean" },
      content: {
        affiliateLink: "https://offer.example/hop",
        title: "Discount offer",
        ctaText: "See offer",
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-off",
    });
    assert.match(html, /data-presell-discount="1"/);
    assert.match(html, /30% off/);
    assert.match(html, /data-page-style="commerceClean"/);
    assert.match(html, /track\/r\/p-off/);
  });

  it("fantasma isolado não redireciona sozinho e o CTA é /track/r/", () => {
    const { html } = buildIsolatedLanderHtml({
      id: "p-ghost",
      title: "Offer",
      type: "fantasma",
      language: "en",
      settings: { pageStyle: "classicLight" },
      content: {
        generationNiche: "black",
        affiliateLink: "https://offer.example/hop",
        title: "Short page",
        ctaText: "See offer",
      },
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: "https://lp.example/api/track/r/p-ghost",
    });
    assert.match(html, /data-presell-type="fantasma"/);
    assert.match(html, /track\/r\/p-ghost/);
    assert.doesNotMatch(html, /mousemove|touchstart|primeiro gesto/i);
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
