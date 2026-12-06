import { describe, expect, it } from "vitest";
import {
  buildPublishReadinessFromPresell,
  countUntrackedOfferHrefs,
  publishBlockedByReadiness,
  resolvePresellAffiliateLink,
} from "@/components/PresellPublishReadiness";

describe("buildPublishReadinessFromPresell", () => {
  it("marca CTAs tracked quando há /api/track/r/", () => {
    const items = buildPublishReadinessFromPresell({
      status: "published",
      affiliateLink: "https://mwebkivo.com/1/2/3/",
      mirrorHtml: '<a href="https://x.com/api/track/r/abc?to=offer">Buy</a>',
      customDomainId: "dom-1",
      publicUrl: "https://offer.example/",
      affiliateDisclosure:
        "Advertising Disclosure: This is an independent affiliate page with commission disclosure text.",
      marketCountry: "US",
      importPresentation: "firstFold",
    });
    expect(items.every((i) => i.ok)).toBe(true);
  });

  it("hints Ads (disclosure/mercado) não bloqueiam publish", () => {
    const items = buildPublishReadinessFromPresell({
      status: "published",
      affiliateLink: "https://mwebkivo.com/1/2/3/",
      mirrorHtml: '<a href="https://x.com/api/track/r/abc?to=offer">Buy</a>',
      customDomainId: "dom-1",
      publicUrl: "https://offer.example/",
    });
    expect(items.find((i) => i.id === "ads_disclosure")?.ok).toBe(false);
    expect(items.find((i) => i.id === "ads_disclosure")?.soft).toBe(true);
    expect(items.find((i) => i.id === "ads_market")?.ok).toBe(false);
    expect(items.find((i) => i.id === "ads_fold")?.soft).toBe(true);
    expect(publishBlockedByReadiness(items)).toBeNull();
  });

  it("falha quando há hoplink cru no HTML", () => {
    const items = buildPublishReadinessFromPresell({
      status: "published",
      affiliateLink: "https://mwebkivo.com/1/2/3/",
      mirrorHtml: '<a href="https://mwebkivo.com/1/2/3/">Buy</a>',
      customDomainId: "dom-1",
      publicUrl: "https://offer.example/",
    });
    expect(items.find((i) => i.id === "cta_track")?.ok).toBe(false);
  });

  it("falha publish e offer quando vazios", () => {
    const items = buildPublishReadinessFromPresell({
      status: "draft",
      affiliateLink: "",
      mirrorHtml: "",
    });
    expect(items.find((i) => i.id === "published")?.ok).toBe(false);
    expect(items.find((i) => i.id === "offer")?.ok).toBe(false);
  });

  it("marca domínio pendente enquanto a segurança ainda não está pronta", () => {
    const items = buildPublishReadinessFromPresell({
      status: "published",
      affiliateLink: "https://mwebkivo.com/1/2/3/",
      mirrorHtml: '<a href="https://x.com/api/track/r/abc?to=offer">Buy</a>',
      customDomainId: "dom-1",
      publicUrl: "https://www.dclickora.com/p/x",
      customDomainHttpsPending: true,
    });
    const domain = items.find((i) => i.id === "domain");
    expect(domain?.ok).toBe(false);
    expect(domain?.hint).toMatch(/ainda não está pronto|Pronto para anúncios/i);
    expect(publishBlockedByReadiness(items)).toBeNull();
  });
});

describe("countUntrackedOfferHrefs", () => {
  it("conta oferta directa e ignora track", () => {
    const html =
      '<a href="https://mwebkivo.com/offer/">Buy</a><a href="/api/track/r/abc">OK</a>';
    expect(countUntrackedOfferHrefs(html, "https://mwebkivo.com/offer/")).toBe(1);
  });

  it("ignora canonical e preload no mesmo host da oferta", () => {
    const html =
      '<link rel="canonical" href="https://mwebkivo.com/offer/"><link rel="preload" href="https://mwebkivo.com/offer/hero"><a href="/api/track/r/abc">Buy</a>';
    expect(countUntrackedOfferHrefs(html, "https://mwebkivo.com/offer/")).toBe(0);
  });

  it("ignora privacidade/contacto no mesmo host (não prende espelho em rascunho)", () => {
    const html = [
      '<a href="https://tryvisivra.com/contact">Contact</a>',
      '<a href="https://tryvisivra.com/terms-of-privacy">Privacy</a>',
      '<a href="https://tryvisivra.com/returns">Returns</a>',
      '<a href="/api/track/r/abc">Buy</a>',
    ].join("");
    expect(countUntrackedOfferHrefs(html, "https://tryvisivra.com/pv-v2")).toBe(0);
  });
});

describe("publishBlockedByReadiness", () => {
  it("bloqueia oferta/CTA e ignora domain", () => {
    const items = buildPublishReadinessFromPresell({
      status: "published",
      affiliateLink: "",
      mirrorHtml: "",
    });
    expect(publishBlockedByReadiness(items)?.id).toBe("offer");
  });
});

describe("resolvePresellAffiliateLink", () => {
  it("usa content.affiliateLink e cai para tracking.offerUrl", () => {
    expect(
      resolvePresellAffiliateLink({
        content: { affiliateLink: "https://mwebkivo.com/a/" },
        tracking: { offerUrl: "https://other.example/" },
      }),
    ).toBe("https://mwebkivo.com/a/");
    expect(
      resolvePresellAffiliateLink({
        content: {},
        tracking: { offerUrl: "https://mwebkivo.com/12679/3986/2/?" },
      }),
    ).toBe("https://mwebkivo.com/12679/3986/2/?");
  });
});

describe("publicar exige onde servir a página (sem domínio principal)", () => {
  const base = {
    status: "draft",
    affiliateLink: "https://mwebkivo.com/1/2/3/",
    mirrorHtml: '<a href="https://x.com/api/track/r/abc?to=offer">Buy</a>',
  };

  it("sem domínio próprio nem URL pública → bloqueia a publicação", () => {
    const items = buildPublishReadinessFromPresell({ ...base, customDomainId: null, publicUrl: "" });
    const domain = items.find((i) => i.id === "domain");
    expect(domain?.ok).toBe(false);
    expect(domain?.blocking).toBe(true);
    expect(domain?.hint).toMatch(/domínio próprio/i);
    expect(publishBlockedByReadiness(items)?.id).toBe("domain");
  });

  it("URL pública do domínio técnico isolado → publica", () => {
    const items = buildPublishReadinessFromPresell({
      ...base,
      customDomainId: null,
      publicUrl: "https://pages.isolado-exemplo.com/p/abc",
    });
    expect(publishBlockedByReadiness(items)).toBeNull();
  });

  it("domínio próprio com SSL pendente avisa mas não bloqueia", () => {
    const items = buildPublishReadinessFromPresell({
      ...base,
      customDomainId: "dom-1",
      publicUrl: "https://novo.cliente.com/l/abc",
      customDomainHttpsPending: true,
    });
    const domain = items.find((i) => i.id === "domain");
    expect(domain?.ok).toBe(false);
    expect(domain?.blocking).toBeFalsy();
    expect(publishBlockedByReadiness(items)).toBeNull();
  });
});
