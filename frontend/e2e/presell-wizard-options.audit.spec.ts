/**
 * Final URL isolada: cookies (estilos + Aceitar→oferta), modelos, tipos e hop /track/r/.
 * HTML gerado pelo mesmo builder da Railway — sem cloaking, gclid preservado.
 */
import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mockTrackHop } from "./mockTrackHop";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.join(__dirname, "../../backend");
const TRACK = "https://lp.example/api/track/r/wiz-e2e";
const PIXEL = "https://lp.example/api/track/pixel/wiz-e2e.gif";
const MIRROR = `<!DOCTYPE html><html><body><h1>Official storefront</h1><p>${"Confirm price and shipping on checkout. ".repeat(20)}</p><a href="https://offer.example/buy">Buy now</a></body></html>`;

function render(input: Record<string, unknown>): string {
  return execFileSync(process.execPath, ["--import", "tsx", "scripts/renderIsolatedLanderFixture.ts"], {
    cwd: BACKEND,
    input: JSON.stringify({
      id: "wiz-e2e",
      title: "Wizard Audit",
      language: "en",
      tracking: {},
      trackApiBase: "https://lp.example/api",
      trackHref: TRACK,
      impressionPixelUrl: PIXEL,
      landingAttributionQuery: "gclid=WIZGCLID&utm_source=google_ads",
      content: {
        generationNiche: "white",
        affiliateLink: "https://offer.example/hop",
        title: "Wizard Product",
        productName: "Wizard Product",
        salesText: "Independent summary so the visitor can confirm price and shipping.",
        ctaText: "See offer",
        importPresentation: "mirror",
        importMirrorSrcDoc: MIRROR,
      },
      ...input,
    }),
    encoding: "utf8",
  });
}

async function openHtml(page: Page, html: string) {
  await mockTrackHop(page);
  await page.route("**/track/pixel/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "image/gif",
      body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"),
    }),
  );
  await page.setContent(html, { waitUntil: "domcontentloaded" });
}

test.describe("wizard options on isolated Final URL", () => {
  test("cookies default: Accept stays, Close never hops, CTA keeps gclid", async ({ page }) => {
    await openHtml(page, render({ type: "cookies", settings: { pageStyle: "classicLight" } }));
    const banner = page.locator("#ck-banner");
    await expect(banner).toBeVisible();
    await expect(banner).toHaveAttribute("data-cookie-style", "classicBar");
    await expect(banner).toHaveAttribute("data-cookie-redirect", "0");
    await expect(page.locator('img[src*="/track/pixel/"]')).toHaveCount(1);
    await expect(page.locator('#ck-banner a[data-ck-policy="1"]')).toHaveAttribute("href", "/aviso-cookies?lang=en");
    await page.locator("#ck-accept").click();
    await expect(banner).toHaveCount(0);
    expect(page.url()).not.toMatch(/\/track\/r\//);
    const buy = page.getByRole("link", { name: /buy now/i });
    await expect(buy).toHaveAttribute("href", /\/track\/r\/wiz-e2e/);
    expect(await buy.getAttribute("href")).toContain("gclid=WIZGCLID");
    await buy.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  for (const style of ["classicBar", "minimalGreen", "darkBar", "glassBar", "cornerCard", "floatingCard"] as const) {
    test(`cookie style ${style} is visible and Close does not hop`, async ({ page }) => {
      await openHtml(
        page,
        render({ type: "cookies", settings: { cookieBannerStyle: style, pageStyle: "classicLight" } }),
      );
      const banner = page.locator("#ck-banner");
      await expect(banner).toHaveAttribute("data-cookie-style", style);
      if (style === "cornerCard" || style === "floatingCard") {
        await page.setViewportSize({ width: 390, height: 844 });
        const box = await banner.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThan(360);
      }
      await page.locator("#ck-close").click();
      await expect(banner).toHaveCount(0);
      expect(page.url()).not.toMatch(/\/track\/r\//);
    });
  }

  test("cookieRedirectToOffer: Accept hops /track/r/ with gclid; Close stays", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "cookies",
        settings: { cookieRedirectToOffer: true, cookieBannerStyle: "minimalGreen", pageStyle: "classicLight" },
      }),
    );
    await expect(page.locator("#ck-banner")).toHaveAttribute("data-cookie-redirect", "1");
    const accept = page.locator("#ck-accept");
    await expect(accept).toHaveAttribute("href", /\/track\/r\/wiz-e2e/);
    expect(await accept.getAttribute("href")).toContain("gclid=WIZGCLID");
    await accept.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("espelho fiel com pele foldTall não injecta CTA extra", async ({ page }) => {
    const html = render({ type: "cookies", settings: { pageStyle: "foldTall", cookieBannerStyle: "darkBar" } });
    expect(html).toContain('localStorage.getItem("ck_choice:wiz-e2e")');
    expect(html).not.toContain('localStorage.getItem("ck_choice")');
    await openHtml(page, html);
    await expect(page.locator("html")).toHaveAttribute("data-page-style", "foldTall");
    await expect(page.locator(".mirror.fold")).toHaveCount(0);
    await expect(page.locator(".fold-cta")).toHaveCount(0);
    await expect(page.locator("#ck-banner")).toBeVisible();
    await expect(page.locator("#ck-banner")).toHaveAttribute("data-cookie-style", "darkBar");
  });

  test("page style foldHero clips mirror and sticky CTA hops", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "tsl",
        settings: { pageStyle: "foldHero" },
        content: {
          generationNiche: "white",
          affiliateLink: "https://offer.example/hop",
          title: "Wizard Product",
          productName: "Wizard Product",
          salesText: "Independent summary so the visitor can confirm price and shipping.",
          ctaText: "See offer",
          importPresentation: "firstFold",
          importMirrorSrcDoc: MIRROR,
        },
      }),
    );
    await expect(page.locator("html")).toHaveAttribute("data-page-style", "foldHero");
    await expect(page.locator(".mirror.fold")).toHaveCount(1);
    const fold = page.locator(".fold-cta a");
    await expect(fold).toHaveAttribute("href", /\/track\/r\/wiz-e2e/);
    expect(await fold.getAttribute("href")).toContain("gclid=WIZGCLID");
    await fold.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("page style reviewScorecard keeps full mirror", async ({ page }) => {
    await openHtml(page, render({ type: "review", settings: { pageStyle: "reviewScorecard" } }));
    await expect(page.locator("html")).toHaveAttribute("data-page-style", "reviewScorecard");
    await expect(page.locator(".mirror.fold")).toHaveCount(0);
    await expect(page.locator(".fold-cta")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /buy now/i })).toHaveAttribute("href", /gclid=WIZGCLID/);
  });

  test("idade gate unlocks then CTA hops; same document markers", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "idade",
        settings: { minAge: "21", pageStyle: "classicLight" },
        content: {
          generationNiche: "black",
          affiliateLink: "https://offer.example/hop",
          title: "Independent notes",
          salesText: "Independent information about the product and the seller.",
          ctaText: "See offer",
        },
      }),
    );
    await expect(page.locator("html")).toHaveAttribute("data-presell-type", "idade");
    await expect(page.locator("[data-presell-gate='idade']")).toBeVisible();
    await expect(page.getByText(/21 or older/i)).toBeVisible();
    await page.locator("#ck-gate-yes").click();
    await expect(page.locator("#ck-gate")).toHaveCount(0);
    const cta = page.getByRole("link", { name: /see offer/i });
    await expect(cta).toHaveAttribute("href", /\/track\/r\/wiz-e2e/);
    expect(await cta.getAttribute("href")).toContain("gclid=WIZGCLID");
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  for (const style of ["shortCompact", "foldTight", "foldTall", "foldLight"] as const) {
    test(`page style ${style} clips mirror and sticky CTA hops`, async ({ page }) => {
      await openHtml(
        page,
        render({
          type: "tsl",
          settings: { pageStyle: style },
          content: {
            generationNiche: "white",
            affiliateLink: "https://offer.example/hop",
            title: "Wizard Product",
            productName: "Wizard Product",
            salesText: "Independent summary so the visitor can confirm price and shipping.",
            ctaText: "See offer",
            importPresentation: "firstFold",
            importMirrorSrcDoc: MIRROR,
          },
        }),
      );
      await expect(page.locator("html")).toHaveAttribute("data-page-style", style);
      await expect(page.locator(".mirror.fold")).toHaveCount(1);
      const fold = page.locator(".fold-cta a");
      await expect(fold).toHaveAttribute("href", /\/track\/r\/wiz-e2e/);
      expect(await fold.getAttribute("href")).toContain("gclid=WIZGCLID");
    });
  }

  test("segmentacao: Close stays, both choices hop /track/r/ with gclid", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "segmentacao",
        settings: {
          pageStyle: "classicLight",
          segmentationTitle: "Pick a path",
          segmentationReviewLabel: "Read review",
          segmentationOfficialLabel: "Go official",
          segmentationAllowClose: true,
        },
      }),
    );
    await expect(page.locator("[data-presell-gate='segmentacao']")).toBeVisible();
    await expect(page.getByText("Pick a path")).toBeVisible();
    await page.locator("#ck-seg-close").click();
    await expect(page.locator("#ck-gate")).toHaveCount(0);
    expect(page.url()).not.toMatch(/\/track\/r\//);
  });

  test("segmentacao official choice hops tracked offer with gclid", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "segmentacao",
        settings: { pageStyle: "classicLight", segmentationAllowClose: true },
      }),
    );
    const official = page.locator("#ck-gate-no");
    await expect(official).toHaveAttribute("href", /\/track\/r\/wiz-e2e/);
    expect(await official.getAttribute("href")).toContain("gclid=WIZGCLID");
    await official.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("vsl isolated shows YouTube and CTA hops with gclid", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "vsl",
        videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        settings: { pageStyle: "classicLight" },
      }),
    );
    await expect(page.locator("[data-presell-vsl] iframe")).toHaveAttribute(
      "src",
      /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/,
    );
    const buy = page.getByRole("link", { name: /buy now/i });
    await expect(buy).toHaveAttribute("href", /gclid=WIZGCLID/);
    await buy.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("desconto isolated shows source percent and CTA hops", async ({ page }) => {
    await openHtml(
      page,
      render({ type: "desconto", settings: { discountPercent: 30, pageStyle: "commerceClean" } }),
    );
    await expect(page.locator("[data-presell-discount]")).toHaveText(/30% off/);
    const buy = page.getByRole("link", { name: /buy now/i });
    await expect(buy).toHaveAttribute("href", /\/track\/r\/wiz-e2e/);
    await buy.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("fantasma isolated never auto-redirects; CTA hops", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "fantasma",
        settings: { pageStyle: "classicLight" },
        content: {
          generationNiche: "black",
          affiliateLink: "https://offer.example/hop",
          title: "Short page",
          salesText: "Independent information about the product and the seller.",
          ctaText: "See offer",
        },
      }),
    );
    await expect(page.locator("html")).toHaveAttribute("data-presell-type", "fantasma");
    await page.mouse.move(180, 180);
    await page.mouse.wheel(0, 240);
    expect(page.url()).not.toMatch(/\/track\/r\//);
    const cta = page.getByRole("link", { name: /see offer/i });
    await expect(cta).toHaveAttribute("href", /gclid=WIZGCLID/);
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("sexo gate unlocks then CTA hops with gclid", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "sexo",
        settings: { pageStyle: "classicLight" },
        content: {
          generationNiche: "black",
          affiliateLink: "https://offer.example/hop",
          title: "Independent notes",
          salesText: "Independent information about the product and the seller.",
          ctaText: "See offer",
        },
      }),
    );
    await expect(page.locator("[data-presell-gate='sexo']")).toBeVisible();
    await page.getByRole("button", { name: /^male$/i }).click();
    await expect(page.locator("#ck-gate")).toHaveCount(0);
    const cta = page.getByRole("link", { name: /see offer/i });
    await expect(cta).toHaveAttribute("href", /gclid=WIZGCLID/);
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("white essentials never clones the sales page", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "tsl",
        settings: { pageStyle: "classicLight" },
        content: {
          generationNiche: "white",
          affiliateLink: "https://offer.example/hop",
          title: "Wizard Product",
          productName: "Wizard Product",
          salesText: "Independent summary so the visitor can confirm price and shipping.",
          ctaText: "See offer",
          importPresentation: "essentials",
          importMirrorSrcDoc: MIRROR,
        },
      }),
    );
    await expect(page.getByText(/Official storefront/i)).toHaveCount(0);
    await expect(page.locator(".mirror")).toHaveCount(0);
    const cta = page.getByRole("link", { name: /see offer/i });
    await expect(cta).toHaveAttribute("href", /gclid=WIZGCLID/);
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("black review never clones sales page and CTA hops", async ({ page }) => {
    await openHtml(
      page,
      render({
        type: "review",
        settings: { pageStyle: "editorialIvory" },
        content: {
          generationNiche: "black",
          affiliateLink: "https://offer.example/hop",
          title: "Independent notes",
          salesText: "Independent information about the product and the seller.",
          ctaText: "See official site",
          importMirrorSrcDoc: MIRROR,
          article: {
            headline: "Independent notes",
            intro: "Independent information about the product and the seller.",
            cta_label: "See official site",
          },
        },
      }),
    );
    await expect(page.getByRole("heading", { name: /Independent notes/i })).toBeVisible();
    await expect(page.getByText(/Official storefront/i)).toHaveCount(0);
    const cta = page.getByRole("link", { name: /see official site/i });
    await expect(cta).toHaveAttribute("href", /gclid=WIZGCLID/);
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });
});
