import { describe, expect, it } from "vitest";
import {
  buildTenantPresellTrackHref,
  followUpPublicPresellPath,
  hasPublicPresellContent,
  injectTenantPresellIntoShell,
  landingSearchParams,
  tenantPresellApiPath,
} from "../../tenantPresellPrerender.js";

const PAGE = {
  id: "a521fe37-6ab9-4aa7-a9e2-3d5a056466fe",
  title: "Tryvisivra",
  language: "en",
  tracking: { offerUrl: "https://mwebkivo.com/12679/3986/2/?" },
  content: {
    articleHeadline: "How to review the Tryvisivra offer with transparency",
    articleIntro: "This page is independent informational content about Tryvisivra.",
    ctaText: "Continue to the official offer page",
    affiliateLink: "https://mwebkivo.com/12679/3986/46/",
    productImages: ["https://jellylean.com/assets/main/products/img/cards.webp"],
  },
};

const SHELL = `<!doctype html><html><head><title>&#160;</title><meta name="robots" content="noindex, nofollow"/></head><body><div id="root"></div><script type="module" src="/assets/index-test.js"></script></body></html>`;

describe("tenantPresellPrerender", () => {
  it("mapeia slug, /p/uuid e raiz para a API pública", () => {
    expect(tenantPresellApiPath("/visivra-pc-cahw")).toBe("/api/public/presells/slug/visivra-pc-cahw");
    expect(tenantPresellApiPath("/p/a521fe37-6ab9-4aa7-a9e2-3d5a056466fe")).toBe(
      "/api/public/presells/id/a521fe37-6ab9-4aa7-a9e2-3d5a056466fe",
    );
    expect(tenantPresellApiPath("/")).toBe("/api/public/custom-domain/root-presell");
  });

  it("raiz só com id/slug pede o JSON público completo", () => {
    expect(hasPublicPresellContent({ id: PAGE.id, slug: "visivra-pc-cahw" })).toBe(false);
    expect(followUpPublicPresellPath({ id: PAGE.id, slug: "visivra-pc-cahw" })).toBe(
      "/api/public/presells/slug/visivra-pc-cahw",
    );
    expect(hasPublicPresellContent(PAGE)).toBe(true);
  });

  it("CTA aponta para /api/track/r/ no mesmo domínio e preserva gclid/UTMs", () => {
    const href = buildTenantPresellTrackHref(
      PAGE,
      "wellformulas.store",
      "gclid=Cj0abc&utm_source=google&utm_medium=cpc&utm_term=visivra&gad_source=1",
    );
    const u = new URL(href);
    expect(u.origin).toBe("https://wellformulas.store");
    expect(u.pathname).toBe("/api/track/r/a521fe37-6ab9-4aa7-a9e2-3d5a056466fe");
    expect(u.searchParams.get("to")).toBe("https://mwebkivo.com/12679/3986/46/");
    expect(u.searchParams.get("gclid")).toBe("Cj0abc");
    expect(u.searchParams.get("utm_source")).toBe("google");
    expect(u.searchParams.get("utm_term")).toBe("visivra");
    expect(u.searchParams.get("gad_source")).toBe("1");
  });

  it("descarta macros literais do template Ads", () => {
    const params = landingSearchParams("gclid={gclid}&utm_term={keyword}&wbraid= real ");
    expect(params.get("gclid")).toBeNull();
    expect(params.get("utm_term")).toBeNull();
    expect(params.get("wbraid")).toBe("real");
  });

  it("injecta título, headline, CTA e pixel no shell sem apagar o bundle da SPA", () => {
    const html = injectTenantPresellIntoShell(
      SHELL,
      PAGE,
      "wellformulas.store",
      new URLSearchParams("gclid=Cj0abc"),
    );
    expect(html).toContain("<title>Tryvisivra</title>");
    expect(html).toContain("How to review the Tryvisivra offer with transparency");
    expect(html).toContain("/api/track/r/a521fe37-6ab9-4aa7-a9e2-3d5a056466fe");
    expect(html).toContain("/api/track/pixel/a521fe37-6ab9-4aa7-a9e2-3d5a056466fe.gif");
    expect(html).toContain('src="/assets/index-test.js"');
    expect(html).toContain('data-presell-prerender="1"');
    expect(html).not.toContain("<title>&#160;</title>");
  });
});
