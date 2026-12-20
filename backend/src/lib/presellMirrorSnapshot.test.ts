import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CLICKORA_MIRROR_TRACK_MARKER,
  buildMirrorPartsFromStaticHtml,
  finalizeMirrorSrcDocForImport,
  mirrorUrlShouldUseTrackMarker,
  sanitizeMirrorSrcDocFromEditor,
  tryExtractUrlFromInlineHandler,
  unlockMirrorHtmlForSandboxIframe,
  alignMirrorAssetUrlsToCaptureBaseString,
} from "./presellMirrorSnapshot";

describe("mirrorUrlShouldUseTrackMarker", () => {
  const hosts = new Set(["lander.example"]);

  it("buygoods checkout uses marker even when hoplink host differs", () => {
    assert.equal(
      mirrorUrlShouldUseTrackMarker(new URL("https://www.buygoods.com/secure/checkout.html?vid=tsl"), hosts),
      true,
    );
  });

  it("does not rewrite unrelated external articles", () => {
    assert.equal(mirrorUrlShouldUseTrackMarker(new URL("https://www.ncbi.nlm.nih.gov/books/"), hosts), false);
  });

  it("rewrites same host as import page / affiliate set", () => {
    assert.equal(
      mirrorUrlShouldUseTrackMarker(new URL("https://lander.example/other-page"), hosts),
      true,
    );
  });

  it("skips image assets", () => {
    assert.equal(
      mirrorUrlShouldUseTrackMarker(new URL("https://cdn.example.com/img/bottle.png"), hosts),
      false,
    );
  });
});

describe("tryExtractUrlFromInlineHandler", () => {
  it("quoted location.href", () => {
    assert.equal(
      tryExtractUrlFromInlineHandler(`void(location.href='https://hop.example/o?id=1')`),
      "https://hop.example/o?id=1",
    );
  });

  it("double-quoted window.location", () => {
    assert.equal(
      tryExtractUrlFromInlineHandler(`window.location = "https://offer.test/buy"`),
      "https://offer.test/buy",
    );
  });

  it("window.open", () => {
    assert.equal(tryExtractUrlFromInlineHandler(`window.open('https://x.example/y')`), "https://x.example/y");
  });

  it("location.assign", () => {
    assert.equal(tryExtractUrlFromInlineHandler(`location.assign("https://z.example")`), "https://z.example");
  });

  it("rejects javascript:", () => {
    assert.equal(tryExtractUrlFromInlineHandler(`location.href='javascript:void(0)'`), null);
  });

  it("empty or useless", () => {
    assert.equal(tryExtractUrlFromInlineHandler(""), null);
    assert.equal(tryExtractUrlFromInlineHandler("return false"), null);
  });
});

describe("sanitizeMirrorSrcDocFromEditor", () => {
  it("remove contenteditable e mantém marcador de track no CTA", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<h1 contenteditable="true" class="editable-element">Title</h1>
<p contenteditable="true" class="editable-element">Body copy</p>
<a href="https://www.buygoods.com/secure/checkout.html?x=1">Buy Now</a>
</body></html>`;
    const out = sanitizeMirrorSrcDocFromEditor(
      html,
      "https://offer.example/land",
      "https://www.buygoods.com/secure/checkout.html?x=1",
    );
    assert.ok(out);
    assert.ok(!out!.includes("contenteditable"));
    assert.ok(!out!.includes("editable-element"));
    assert.ok(out!.includes(CLICKORA_MIRROR_TRACK_MARKER));
    assert.match(out!, /Title/);
  });
});

describe("finalizeMirrorSrcDocForImport (onclick → href)", () => {
  it("repara meta viewport partida na importação", () => {
    const html = `<!DOCTYPE html><html><head><meta name="viewport" c><title>T</title></head><body><p>X</p></body></html>`;
    const out = finalizeMirrorSrcDocForImport(html, "https://offer.example/land", "https://offer.example/buy");
    assert.ok(out);
    assert.match(out!, /name="viewport"\s+content="width=device-width/i);
    assert.ok(!out!.includes('<meta name="viewport" c>'));
  });

  it("turns button with location.href onclick into track link", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<button type="button" class="cta" onclick="location.href='https://offer.example/buy?x=1'">Buy</button>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://offer.example/land",
      "https://offer.example/buy?x=1",
    );
    assert.ok(out);
    assert.ok(out!.includes(CLICKORA_MIRROR_TRACK_MARKER));
    assert.ok(out!.includes(">Buy<") || out!.includes(">Buy</a>"));
    assert.ok(!out!.toLowerCase().includes("onclick"));
  });

  it("P4: onclick para domínio de terceiros NÃO vira link visível (nem handler fica)", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<button type="button" class="x" onclick="window.open('https://evil.example/landing')">Free gift</button>
<div role="button" onclick="location.href='https://evil.example/other'">More</div>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(html, "https://offer.example/land", "https://offer.example/buy");
    assert.ok(out);
    assert.ok(!out!.includes("evil.example"), "domínio de terceiros não pode aparecer no HTML guardado");
    assert.ok(!out!.toLowerCase().includes("onclick"));
    assert.ok(!out!.includes(CLICKORA_MIRROR_TRACK_MARKER), "nem é trocado pelo track da oferta");
  });

  it("P4: onclick para o próprio site de origem continua a ser convertido", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<button type="button" onclick="location.href='/faq'">FAQ</button>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(html, "https://source.example/land", "https://offer.example/buy");
    assert.ok(out);
    // host da página capturada conta como «de confiança» → marcador de track (comportamento existente)
    assert.ok(out!.includes(CLICKORA_MIRROR_TRACK_MARKER));
    assert.ok(!out!.toLowerCase().includes("onclick"));
  });

  it("P4: onclick para checkout conhecido vai para o marcador de track", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<button type="button" onclick="location.href='https://www.buygoods.com/secure/checkout.html?aff_id=1'">Buy</button>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(html, "https://source.example/land", "https://offer.example/buy");
    assert.ok(out);
    assert.ok(out!.includes(CLICKORA_MIRROR_TRACK_MARKER));
    assert.ok(!out!.includes("buygoods.com"));
  });

  it("javascript:void e botões Try It Risk-Free / Rush My Order viram marcador de track", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<a href="javascript:void(0)" class="header_button btn_package_scorall">Try It Risk-Free</a>
<a class="btn_package_scorall">Rush My Order</a>
<a href="javascript:void(0)">Learn More</a>
<a href="/common/terms.html">Terms</a>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(html, "https://denta-vive.com/ecom246", "https://mwzenith.com/11806/19298/15/");
    assert.ok(out);
    assert.match(out!, /Try It Risk-Free/);
    assert.match(out!, /Rush My Order/);
    assert.ok((out!.match(new RegExp(CLICKORA_MIRROR_TRACK_MARKER.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length >= 2);
    assert.match(out!, /Learn More/);
    assert.doesNotMatch(out!, /__TRACK_OFFER__[^>]*>\s*Learn More/);
    assert.doesNotMatch(out!, /javascript:/i);
    assert.match(out!, /href="https:\/\/denta-vive\.com\/common\/terms\.html"/);
  });

  it("Get {produto} NOW em #nav vai ao marcador; Learn More fica na âncora", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<a href="#nav-4">Get VisiFlora NOW</a>
<a href="#nav-1">Learn More</a>
<a href="#nav-4">Ingredients</a>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://visiflora.example/land",
      "https://mwzenith.com/12271/11202/7/?",
    );
    assert.ok(out);
    assert.match(out!, /href="https:\/\/clickora\.invalid\/__TRACK_OFFER__"[^>]*>\s*Get VisiFlora NOW/);
    assert.match(out!, /href="#nav-1"[^>]*>\s*Learn More/);
    assert.match(out!, /href="#nav-4"[^>]*>\s*Ingredients/);
  });

  it("rewrites buygoods anchor when affiliate link is another domain", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<a href="https://www.buygoods.com/secure/checkout.html?aff_id=190743&vid1=tsl">Buy Now</a>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://vendorsite.example/presell",
      "https://my.rotator.example/track?id=1",
    );
    assert.ok(out);
    assert.ok(out!.includes(CLICKORA_MIRROR_TRACK_MARKER));
  });

  it("promove o srcset grande para src e mantém o srcset", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<img src="https://cdn.example/pack_300x300.jpg" srcset="https://cdn.example/pack_300x300.jpg 300w, https://cdn.example/pack_1400x.jpg 1400w" alt="Pack" />
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(html, "https://offer.example/land", "https://offer.example/buy");
    assert.ok(out);
    assert.match(out!, /src="https:\/\/cdn\.example\/pack_1400x\.jpg"/);
    assert.match(out!, /srcset=/);
  });

  it("promove Tailwind bg-[url(...)] relativo para background-image inline absoluto", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<section class="hero md:tw-bg-[url('./assets/images/header-bg-v4.jpg')] tw-bg-cover">
<h1>Offer</h1>
</section>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://melaramax.com/land",
      "https://hop.example/buy",
    );
    assert.ok(out);
    assert.match(
      out!,
      /background-image:\s*url\(https:\/\/melaramax\.com\/assets\/images\/header-bg-v4\.jpg\)/,
    );
    // Classe original mantém-se (CSS compilado); inline garante 1ª dobra mesmo se o CSS falhar.
    assert.match(out!, /md:tw-bg-\[url\('\.\/assets\/images\/header-bg-v4\.jpg'\)\]/);
  });

  it("promove data-src lazy para src", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
<img src="data:image/svg+xml,%3Csvg/%3E" data-src="/img/product.jpg" alt="P" />
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://shop.example/",
      "https://shop.example/buy",
    );
    assert.ok(out);
    assert.match(out!, /src="https:\/\/shop\.example\/img\/product\.jpg"/);
  });

  it("absolutiza url() em <style> e injeta background no .hero", () => {
    const html = `<!DOCTYPE html><html><head>
<style>
.hero { --header-bg: url('assets/images/header-bg-mobile-v4.jpg'); background-image: var(--header-bg); }
@media (min-width: 768px) { .hero { --header-bg: url('./assets/images/header-bg-v4.jpg'); } }
</style>
</head><body>
<section class="hero"><h1>Offer</h1></section>
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://melaramax.com/",
      "https://hop.example/buy",
    );
    assert.ok(out);
    assert.match(out!, /url\(https:\/\/melaramax\.com\/assets\/images\/header-bg/);
    assert.match(out!, /style="[^"]*background-image:url\(https:\/\/melaramax\.com\/assets\/images\/header-bg/);
  });

  it("absolutiza assets relativos para sobreviver à neutralização do <base>", () => {
    const html = `<!DOCTYPE html><html><head>
<base href="https://melaramax.com/">
<link rel="stylesheet" href="./assets/css/theme.css">
</head><body>
<img src="./assets/images/pack.png" alt="Pack" />
<img src="data:image/svg+xml,%3Csvg/%3E" data-src="./assets/images/logo.svg" alt="L" />
</body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://melaramax.com/",
      "https://hop.example/buy",
    );
    assert.ok(out);
    // Simula bake do cliente
    const baked = out!.replace(/<base\b[^>]*>/gi, '<base href="./">');
    assert.match(baked, /src="https:\/\/melaramax\.com\/assets\/images\/pack\.png"/);
    assert.match(baked, /src="https:\/\/melaramax\.com\/assets\/images\/logo\.svg"/);
    assert.match(baked, /href="https:\/\/melaramax\.com\/assets\/css\/theme\.css"/);
    assert.doesNotMatch(baked, /src="\.\/assets\//);
  });
});

describe("alignMirrorAssetUrlsToCaptureBaseString", () => {
  it("repoint CSS merchant → CDN do base (Trimoryn funnel)", () => {
    const html = `<head><base href="https://cdn.funnel.example/"><link rel="stylesheet" href="http://shop.example/assets/app.css"></head><body></body>`;
    const out = alignMirrorAssetUrlsToCaptureBaseString(html, "https://shop.example/landing");
    assert.match(out, /https:\/\/cdn\.funnel\.example\/assets\/app\.css/);
    assert.doesNotMatch(out, /http:\/\/shop\.example/);
  });
});

describe("unlockMirrorHtmlForSandboxIframe", () => {
  it("remove FOUC async-hide que deixa iframe em branco", () => {
    const html = `<!DOCTYPE html><html class="async-hide"><head><style>.async-hide { opacity: 0 !important}</style></head><body><h1>Offer</h1></body></html>`;
    const out = unlockMirrorHtmlForSandboxIframe(html);
    assert.match(out, /data-clickora-mirror-unlock/);
    assert.doesNotMatch(out, /<html[^>]*async-hide/i);
    assert.match(out, /<h1>Offer<\/h1>/);
  });
});

describe("buildMirrorPartsFromStaticHtml", () => {
  it("extrai head CSS e body para espelho sem Playwright", () => {
    const pad = "x".repeat(700);
    const html = `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="/app.css">
<style>.hero{color:red}</style>
<script>alert(1)</script>
</head><body>
<h1>Visivra Offer</h1>
<p>Long enough copy for the static mirror fallback path to accept this document. ${pad}</p>
<a class="btn" href="/buy">Order Now</a>
<script>evil()</script>
</body></html>`;
    const parts = buildMirrorPartsFromStaticHtml(html, "https://tryvisivra.com/pv-v2");
    assert.ok(parts);
    assert.match(parts!.baseHref, /tryvisivra\.com/);
    assert.match(parts!.headSnip, /app\.css/);
    assert.match(parts!.headSnip, /\.hero\{color:red\}/);
    assert.doesNotMatch(parts!.headSnip, /<script/i);
    assert.match(parts!.bodyInner, /Visivra Offer/);
    assert.match(parts!.bodyInner, /Order Now/);
    assert.doesNotMatch(parts!.bodyInner, /<script/i);
  });
});

describe("finalizeMirrorSrcDocForImport — navegação nativa", () => {
  it("CTAs saem como <a target=_top> com o marcador de tracking, sem JS de navegação", () => {
    const html = `<html><body>
      <script>window.top.location='https://evil.example'</script>
      <a href="https://www.buygoods.com/secure/checkout.html?vid=1" onclick="location.href='x'">BUY NOW</a>
      <a href="https://lander.example/about">About</a>
      <form action="https://www.buygoods.com/secure/checkout.html" method="get"><input type="submit"></form>
    </body></html>`;
    const out = finalizeMirrorSrcDocForImport(html, "https://lander.example/", "https://hop.example/1");
    assert.ok(out);
    assert.doesNotMatch(out!, /<script/i);
    assert.doesNotMatch(out!, /postMessage|location\.assign|javascript:/i);
    const cta = out!.match(/<a\b[^>]*>\s*BUY NOW/i)?.[0] ?? "";
    assert.ok(cta.includes(CLICKORA_MIRROR_TRACK_MARKER), cta);
    assert.match(cta, /target="_top"/);
    assert.match(cta, /rel="noopener noreferrer"/);
    assert.doesNotMatch(cta, /onclick/i);
    assert.match(out!, /<form\b[^>]*target="_top"/);
  });

  it("remove Unsubscribe / opt-out de mailer (ex.: redwindowrock) preservando checkout, legal e suporte", () => {
    const html = `<!DOCTYPE html><html><head></head><body>
      <a href="https://www.buygoods.com/secure/checkout.html?aff_id=1">Buy Now</a>
      <footer>
        <a href="https://visiflora.example/contact">Contact</a>
        <a href="/terms">Terms</a>
        <a href="/privacy">Privacy</a>
        <a href="https://www.nih.gov/health">References</a>
        <a href="https://support.zendesk.com/hc/en-us">Support</a>
        <a href="mailto:support@visiflora.example">Email Support</a>
        <a class="btn_primary w-100" href="https://www.redwindowrock.com/o-jlfr-j63-06c48ebf33160ccd043a8bbd3f74d911">Unsubscribe</a>
        <a href="https://mailer.example.org/opt-out?u=123">Opt out</a>
        <a href="https://external-bridge.example/?redirect=https://evil.example/x">Promo</a>
      </footer>
    </body></html>`;
    const out = finalizeMirrorSrcDocForImport(
      html,
      "https://visiflora.example/",
      "https://mwzenith.com/12271/11202/7/?",
    );
    assert.ok(out);
    assert.ok(out!.includes(CLICKORA_MIRROR_TRACK_MARKER), "CTA checkout deve ir para track");
    assert.ok(!out!.includes("redwindowrock.com"), "domínio de opt-out deve sair");
    assert.ok(!/unsubscribe/i.test(out!), "link Unsubscribe deve sair");
    assert.ok(!/mailer\.example\.org/i.test(out!), "link Opt out deve sair");
    assert.ok(!/external-bridge\.example/i.test(out!), "open redirect externo deve sair");
    assert.ok(out!.includes('href="https://visiflora.example/terms"'), "Terms absolutizado na origem");
    assert.ok(out!.includes('href="https://visiflora.example/privacy"'), "Privacy absolutizado na origem");
    assert.ok(out!.includes("https://www.nih.gov/health"), "referência .gov preservada");
    assert.ok(out!.includes("https://support.zendesk.com/hc/en-us"), "suporte autorizado preservado");
    assert.ok(out!.includes("mailto:support@visiflora.example"), "mailto suporte preservado");
  });

  it("sanitizeMirrorInContentRecord limpa tanto importMirrorSrcDoc quanto widget html no pageDocument", async () => {
    const { sanitizeMirrorInContentRecord } = await import("./presellMirrorSanitizeContent");
    const dirtyHtml = `<!DOCTYPE html><html><body>
      <a href="https://clickora.invalid/__TRACK_OFFER__">Buy Now</a>
      <a href="/terms">Terms</a>
      <a href="/privacy">Privacy</a>
      <a href="https://www.redwindowrock.com/o-jlfr-j63-06c48ebf33160ccd043a8bbd3f74d911">Unsubscribe</a>
      ${"x".repeat(250)}
    </body></html>`;
    const out = sanitizeMirrorInContentRecord({
      affiliateLink: "https://mwzenith.com/12271/11202/7/?",
      sourceUrl: "https://visiflora.example/",
      importMirrorSrcDoc: dirtyHtml,
      pageDocument: {
        sections: [
          {
            id: "s1",
            columns: [
              {
                id: "c1",
                widgets: [{ id: "w1", type: "html", content: { code: dirtyHtml } }],
              },
            ],
          },
        ],
      },
    });
    const mirror = String(out.importMirrorSrcDoc || "");
    const widgetCode = String(
      (
        out.pageDocument as {
          sections: Array<{ columns: Array<{ widgets: Array<{ content: { code: string } }> }> }>;
        }
      ).sections[0].columns[0].widgets[0].content.code || "",
    );
    assert.ok(!mirror.includes("redwindowrock.com"));
    assert.ok(!/unsubscribe/i.test(mirror));
    assert.ok(mirror.includes("__TRACK_OFFER__"));
    assert.ok(!widgetCode.includes("redwindowrock.com"), "widget HTML do pageDocument deve ficar limpo");
    assert.ok(!/unsubscribe/i.test(widgetCode));
    assert.ok(widgetCode.includes("__TRACK_OFFER__"));
    assert.ok(widgetCode.includes('href="/privacy"'));
  });
});
