import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { repairIsolatedPublishedHtml, sanitizeMirrorEmbedForLiteHtml } from "./sanitizeMirrorEmbedForLiteHtml";

describe("sanitizeMirrorEmbedForLiteHtml", () => {
  it("mantém YouTube iframe e remove tracker", () => {
    const raw = `<html><body>
      <iframe src="https://www.youtube.com/embed/abc"></iframe>
      <iframe src="https://evil.example/pixel"></iframe>
      <p>ok</p>
    </body></html>`;
    const out = sanitizeMirrorEmbedForLiteHtml(raw);
    assert.match(out, /youtube\.com\/embed\/abc/);
    assert.doesNotMatch(out, /evil\.example/);
    assert.match(out, /ok/);
  });

  it("remove Unsubscribe / opt-out e open-redirect de terceiros; mantém Terms, Privacy, Support e CTA", () => {
    const raw = `<html><body>
      <a href="https://clickora.invalid/__TRACK_OFFER__">Buy Now</a>
      <a href="/terms">Terms</a>
      <a href="https://vendor.example/privacy">Privacy</a>
      <a href="https://support.zendesk.com/hc">Support</a>
      <a href="https://www.redwindowrock.com/o-jlfr-j63-06c48ebf33160ccd043a8bbd3f74d911">Unsubscribe</a>
      <a href="https://evil.example/go?redirect=https://phish.example">More</a>
    </body></html>`;
    const out = sanitizeMirrorEmbedForLiteHtml(raw);
    assert.doesNotMatch(out, /redwindowrock\.com/i);
    assert.doesNotMatch(out, /unsubscribe/i);
    assert.doesNotMatch(out, /evil\.example/i);
    assert.match(out, /__TRACK_OFFER__/);
    assert.match(out, /Terms/);
    assert.match(out, /Privacy/);
    assert.match(out, /Support/);
  });

  it("repara CTAs sem href e absolutiza políticas relativas da sales page", () => {
    const raw = `<html><body>
      <a class="header_button btn_package_scorall">Try It Risk-Free</a>
      <a href="javascript:void(0)">Rush My Order</a>
      <a href="/common/privacy.html">Privacy</a>
      <a href="/api/track/r/11111111-1111-4111-8111-111111111111">Add To Cart</a>
    </body></html>`;
    const out = sanitizeMirrorEmbedForLiteHtml(raw, {
      trackHref: "https://go.example.com/api/track/r/11111111-1111-4111-8111-111111111111",
      sourceUrl: "https://denta-vive.com/ecom246",
    });
    assert.match(out, /Try It Risk-Free/);
    assert.match(out, /Rush My Order/);
    assert.match(out, /href="https:\/\/go\.example\.com\/api\/track\/r\/11111111-1111-4111-8111-111111111111"/);
    assert.match(out, /href="https:\/\/denta-vive\.com\/common\/privacy\.html"/);
    assert.match(out, /href="\/api\/track\/r\/11111111-1111-4111-8111-111111111111"/);
    assert.doesNotMatch(out, /javascript:/i);
  });

  it("CTA de oferta com checkout https também passa por /track/r/; políticas ficam", () => {
    const raw = `<html><body>
      <a href="https://checkout.vendor.example/buy">Buy now</a>
      <a href="https://vendor.example/privacy">Privacy Policy</a>
    </body></html>`;
    const out = sanitizeMirrorEmbedForLiteHtml(raw, {
      trackHref: "https://go.example.com/api/track/r/11111111-1111-4111-8111-111111111111",
    });
    assert.match(out, /Buy now/);
    assert.match(out, /href="https:\/\/go\.example\.com\/api\/track\/r\/11111111-1111-4111-8111-111111111111"/);
    assert.match(out, /href="https:\/\/vendor\.example\/privacy"/);
    assert.doesNotMatch(out, /checkout\.vendor\.example/);
  });

  it("CTA Yes! I Want com href # passa por /track/r/", () => {
    const raw = `<html><body>
      <a href="#" class="pkgbtn dtcs2btn">Yes! I Want DentaVive</a>
      <a href="#packages">See packages</a>
      <a href="https://vendor.example/privacy">Privacy Policy</a>
    </body></html>`;
    const out = sanitizeMirrorEmbedForLiteHtml(raw, {
      trackHref: "https://go.example.com/api/track/r/11111111-1111-4111-8111-111111111111",
    });
    assert.match(out, /Yes! I Want DentaVive/);
    assert.match(out, /href="https:\/\/go\.example\.com\/api\/track\/r\/11111111-1111-4111-8111-111111111111"/);
    assert.match(out, /href="#packages"/);
    assert.match(out, /href="https:\/\/vendor\.example\/privacy"/);
  });

  it("snapshot publicado repara CTA morto sem remover o HTML à volta", () => {
    const raw = `<!DOCTYPE html><html><body><div class="mirror"><a class="btn_package_scorall">Rush My Order</a></div></body></html>`;
    const out = repairIsolatedPublishedHtml(raw, {
      trackHref: "https://getvitalitydigest.online/api/track/r/11111111-1111-4111-8111-111111111111",
    });
    assert.match(out, /href="https:\/\/getvitalitydigest\.online\/api\/track\/r\/11111111-1111-4111-8111-111111111111"/);
    assert.match(out, /Rush My Order/);
  });

  it("snapshot publicado repara Yes! I Want com href #", () => {
    const raw = `<!DOCTYPE html><html><body><div class="mirror"><a href="#" class="pkgbtn dtcs2btn">Yes! I Want DentaVive</a><a href="https://vendor.example/privacy">Privacy Policy</a></div></body></html>`;
    const out = repairIsolatedPublishedHtml(raw, {
      trackHref: "https://getvitalitydigest.online/api/track/r/1db10893-27b3-48f7-b23d-18a487ce0cf5",
    });
    assert.match(out, /Yes! I Want DentaVive/);
    assert.match(out, /href="https:\/\/getvitalitydigest\.online\/api\/track\/r\/1db10893-27b3-48f7-b23d-18a487ce0cf5"/);
    assert.match(out, /href="https:\/\/vendor\.example\/privacy"/);
    assert.doesNotMatch(out, /href="#"/);
  });

  it("não manda a política de cookies da lander para o domínio do vendedor", () => {
    const raw = `<!DOCTYPE html><html><body>
      <div id="ck-banner"><a href="/aviso-cookies">Cookie Policy</a></div>
      <a href="/common/privacy.html">Privacy</a>
      <a href="https://denta-vive.com/aviso-cookies" target="_blank" rel="noopener noreferrer">Cookie Policy</a>
    </body></html>`;
    const out = repairIsolatedPublishedHtml(raw, {
      trackHref: "https://getvitalitydigest.online/api/track/r/11111111-1111-4111-8111-111111111111",
      sourceUrl: "https://denta-vive.com/ecom246",
    });
    assert.match(out, /href="\/aviso-cookies"/);
    assert.doesNotMatch(out, /denta-vive\.com\/aviso-cookies/);
    assert.match(out, /href="https:\/\/denta-vive\.com\/common\/privacy\.html"/);
  });
});

describe("espaçadores vazios do espelho", () => {
  const row = (inner: string) =>
    `<div style="display:flex;"><div style="flex:0 0 200px; padding:10px;">${inner}</div><div style="flex:1 1 500px;">Texto</div></div>`;

  it("remove a coluna vazia de largura fixa", () => {
    assert.doesNotMatch(sanitizeMirrorEmbedForLiteHtml(row("\n  ")), /0 0 200px/);
    assert.doesNotMatch(repairIsolatedPublishedHtml(row(" ")), /0 0 200px/);
  });

  it("mantém a coluna quando tem conteúdo", () => {
    assert.match(sanitizeMirrorEmbedForLiteHtml(row('<img src="https://cdn.test/a.png">')), /0 0 200px/);
  });

  it("botão de compra sem link passa a /track/r/", () => {
    const raw =
      '<div class="esapxh"><div class="itbjfe"><div><span>JETZT KAUFEN</span></div></div></div><p>Buy now and save</p>';
    const out = repairIsolatedPublishedHtml(raw, {
      trackHref: "https://www.marca.test/api/track/r/abc",
    });
    assert.match(out, /<a href="https:\/\/www\.marca\.test\/api\/track\/r\/abc"[^>]*class="esapxh"/);
    assert.equal((out.match(/\/track\/r\/abc/g) || []).length, 1);
    assert.match(out, /Buy now and save/);
    assert.doesNotMatch(out, /<a[^>]*>\s*<p>/);
  });

  it("remove preload com host inválido em snapshots", () => {
    const out = repairIsolatedPublishedHtml(
      '<html><head><link rel="preload" as="image" href="https://assets/x.png"/><link rel="preload" as="image" href="https://cdn.test/y.png"/></head><body></body></html>',
    );
    assert.doesNotMatch(out, /https:\/\/assets\//);
    assert.match(out, /cdn\.test\/y\.png/);
  });
});
