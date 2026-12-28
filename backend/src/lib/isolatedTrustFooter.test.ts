import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyIsolatedTrustFooter } from "./isolatedTrustFooter";

const page = "<html><body><main><p>x</p></main><div id=\"ck-banner\"></div></body></html>";

describe("applyIsolatedTrustFooter", () => {
  it("desligado por omissão", () => {
    assert.equal(applyIsolatedTrustFooter(page, { affiliateDisclosure: "x" }, {}, "en"), page);
  });

  it("opt-in mostra divulgação, operador e políticas do vendedor depois do conteúdo", () => {
    const out = applyIsolatedTrustFooter(
      page,
      {
        showAffiliateTrustFooter: true,
        affiliateDisclosure: "Affiliate <page>",
        businessName: "Acme Media",
        contactEmail: "hi@acme.test",
        merchantTermsUrl: "https://seller.test/terms?a=1&amp;b=2",
        merchantPrivacyUrl: "javascript:alert(1)",
      },
      {},
      "en",
    );
    assert.ok(out.includes("</main><footer id=\"ck-trust-footer\""));
    assert.ok(out.includes("Affiliate &lt;page&gt;"));
    assert.ok(out.includes("Acme Media"));
    assert.ok(out.includes("mailto:hi@acme.test"));
    assert.ok(out.includes("https://seller.test/terms?a=1&amp;b=2"));
    assert.ok(out.includes("/privacidade?lang=en"));
    assert.ok(!out.includes("javascript:"));
    assert.equal(applyIsolatedTrustFooter(out, { showAffiliateTrustFooter: false }, {}, "en"), page);
  });

  it("Super Presell não tem saídas externas", () => {
    const out = applyIsolatedTrustFooter(
      page,
      { showAffiliateTrustFooter: true, contactEmail: "hi@acme.test", merchantTermsUrl: "https://seller.test/t" },
      { generationNiche: "white", importPresentation: "essentials" },
      "pt-BR",
    );
    assert.ok(out.includes("Políticas"));
    assert.ok(!out.includes("seller.test"));
    assert.ok(!out.includes("mailto:"));
  });
});
