import { describe, expect, it } from "vitest";
import { bakeMirrorOfferHrefsForPresell, trackHrefForPresell } from "@/lib/presellCtaBake";
import { countUntrackedOfferHrefs } from "@/components/PresellPublishReadiness";

describe("presellCtaBake", () => {
  it("trackHrefForPresell aponta para /track/r/:id com to= da oferta", () => {
    const href = trackHrefForPresell(
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      "https://mwebkivo.com/1/2/3/",
    );
    expect(href).toMatch(/\/track\/r\/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\?/);
    expect(href).toContain("to=");
    expect(decodeURIComponent(href)).toContain("https://mwebkivo.com/1/2/3/");
  });

  it("contacto/privacidade no host da sales page não contam como oferta crua", () => {
    const html = [
      '<base href="https://tryvisivra.com/pv-v2">',
      '<a href="https://tryvisivra.com/contact">Contact</a>',
      '<a href="https://tryvisivra.com/terms-of-service">Terms</a>',
      '<a href="https://buygoods.com/secure/checkout.html?account_id=1&product_codename=vis2">Order</a>',
      '<button class="anchor_to_product">Add to Cart</button>',
    ].join("");
    const out = bakeMirrorOfferHrefsForPresell(
      html,
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      "https://mwzenith.com/12679/3986/46/?",
    );
    expect(countUntrackedOfferHrefs(out, "https://mwzenith.com/12679/3986/46/?")).toBe(0);
    expect(countUntrackedOfferHrefs(out, "https://tryvisivra.com/pv-v2")).toBe(0);
    expect(out).toMatch(/\/track\/r\//);
    expect(out).toMatch(/tryvisivra\.com\/contact/);
    expect(out).not.toMatch(/buygoods\.com\/secure\/checkout/);
  });

  it("canonical e preconnect no host da oferta não deixam o espelho em rascunho", () => {
    const html = [
      '<link rel="canonical" href="https://tryvisivra.com/pv-v2?aff_id=47&amp;subid=3986">',
      '<link rel="preconnect" href="https://mwzenith.com">',
      '<link rel="dns-prefetch" href="https://mwzenith.com/12679/3986/2/">',
      '<a href="https://tryvisivra.com/pv-v2?aff_id=47">Order Now</a>',
      '<a href="https://mwzenith.com/12679/3986/2/?">Buy</a>',
    ].join("");
    const out = bakeMirrorOfferHrefsForPresell(
      html,
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      "https://mwzenith.com/12679/3986/2/?",
    );
    expect(countUntrackedOfferHrefs(out, "https://mwzenith.com/12679/3986/2/?")).toBe(0);
    expect(out).toMatch(/\/track\/r\//);
    expect(out).toMatch(/rel="canonical"/);
  });

  it("bake remove hoplinks crus MaxWeb e inclui to=", () => {
    const html = '<a href="https://mwebkivo.com/1/2/3/">Buy</a>';
    const out = bakeMirrorOfferHrefsForPresell(html, "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "https://mwebkivo.com/1/2/3/");
    expect(countUntrackedOfferHrefs(out, "https://mwebkivo.com/1/2/3/")).toBe(0);
    expect(out).toMatch(/\/track\/r\//);
    expect(out).toMatch(/to=/);
  });

  it("respeita apiBase absoluto do domínio de tracking", () => {
    const href = trackHrefForPresell(
      "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
      "https://offer.example/",
      "https://go.marca.com/api",
    );
    expect(href.startsWith("https://go.marca.com/api/track/r/")).toBe(true);
  });
});
