import { expect, test, type Page, type Route } from "@playwright/test";
import { mockTrackHop } from "./mockTrackHop";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const PARENT_CLICK = "22222222-2222-4222-8222-222222222222";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function presell(type: string, extra: Record<string, unknown> = {}) {
  return {
    id: PAGE_ID,
    title: "StopWatt",
    slug: "stopwatt-e2e",
    type,
    category: "home",
    language: "en",
    status: "published",
    clicks: 0,
    impressions: 0,
    conversions: 0,
    video_url: extra.video_url as string | undefined,
    settings: {},
    tracking: {},
    footer_branding: false,
    created_at: "2026-10-09T00:00:00.000Z",
    updated_at: "2026-10-09T00:00:00.000Z",
    content: {
      title: "Stop Wasting Money On Dirty Electricity",
      subtitle: "Keep appliances safe from unstable current.",
      salesText: "CHOOSE YOURS AND START SAVING NOW\n\nThe unit sits between the outlet and the appliance.",
      ctaText: "Order Now",
      productName: "STOPWATT",
      affiliateLink: "https://offer.example/buy",
      productImages: [PNG, PNG],
      storefrontHeroTint: type !== "vsl" && type !== "vsl_tsl",
      ...((extra.content as object) || {}),
    },
  };
}

async function installPresell(page: Page, body: ReturnType<typeof presell>, images: "ok" | "fail") {
  const fulfillPresell = (route: Route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/public/presells/**", fulfillPresell);
  await page.route("**/api/public/presells/**", fulfillPresell);
  await mockTrackHop(page);
  const pngBody = Buffer.from(PNG.split(",")[1], "base64");
  const serveImage = (route: Route) => {
    if (images === "fail") return route.abort();
    return route.fulfill({ status: 200, contentType: "image/png", body: pngBody });
  };
  await page.route(/cdn\.example/i, (route) => {
    if (route.request().resourceType() === "image") return serveImage(route);
    return route.continue();
  });
}

async function openPresell(page: Page, type: string, images: "ok" | "fail" = "ok") {
  await installPresell(
    page,
    presell(type, {
      ...(type === "vsl" || type === "vsl_tsl"
        ? { video_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }
        : {}),
      content: { generationNiche: "white" },
    }),
    images,
  );
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.goto(
    `/p/${PAGE_ID}?gclid=test-gclid&sub1=kw-1&utm_source=google_ads&utm_medium=cpc&parent_click_id=${PARENT_CLICK}`,
  );
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
  return errors;
}

test.describe("presell — produto visível com cookies", () => {
  test.describe.configure({ mode: "serial" });
  test("white cookies: imagem hero + CTA explícito após aceitar cookies", async ({ page }) => {
    await installPresell(page, presell("cookies", { content: { generationNiche: "white" } }), "ok");
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(
      `/p/${PAGE_ID}?gclid=test-gclid&sub1=kw-1&utm_source=google_ads&utm_medium=cpc&parent_click_id=${PARENT_CLICK}`,
    );
    const hero = page.locator("[data-presell-hero='product']").first();
    await expect(hero).toBeVisible({ timeout: 20_000 });
    const heroImg = hero.locator("img");
    await expect(heroImg).toBeVisible({ timeout: 20_000 });
    await expect(heroImg).toHaveAttribute("src", /^data:image\/png/, { timeout: 20_000 });
    const heroBox = await hero.boundingBox();
    expect(heroBox).not.toBeNull();
    const card = page.getByTestId("presell-cookie-card");
    await expect(card).toBeVisible();
    const cardBox = await card.boundingBox();
    const viewport = page.viewportSize();
    expect(heroBox).toBeTruthy();
    expect(cardBox).toBeTruthy();
    expect(viewport).toBeTruthy();
    expect(heroBox!.height).toBeGreaterThan(viewport!.height * 0.45);
    expect(cardBox!.y).toBeGreaterThan(viewport!.height * 0.12);
    // Banner expandido = barra inferior em largura total, colada ao fundo (não tapa o palco do produto).
    expect(cardBox!.y + cardBox!.height).toBeGreaterThan(viewport!.height - 2);
    expect(cardBox!.width).toBeGreaterThan(viewport!.width - 2);
    expect(cardBox!.y).toBeGreaterThanOrEqual(heroBox!.y + heroBox!.height * 0.5);

    await page
      .getByTestId("presell-cookie-card")
      .getByRole("button", { name: /^(accept|allow|accept all|permitir|aceitar tudo|aceitar)$/i })
      .click();
    await expect(page.getByTestId("presell-cookie-card")).not.toBeVisible();
    await mockTrackHop(page, "<!doctype html><title>tracked</title>");
    const offerCta = page.getByRole("link", { name: "Order Now" });
    await expect(offerCta).toHaveCount(1);
    const href = await offerCta.getAttribute("href");
    expect(href).toBeTruthy();
    const decoded = decodeURIComponent(href!);
    expect(decoded).toContain("/track/");
    expect(errors).toEqual([]);
  });

  test("black cookies: portal sem hero viewport; Accept desbloqueia (não vai à oferta)", async ({
    page,
  }) => {
    await installPresell(page, presell("cookies", { content: { generationNiche: "black" } }), "ok");
    await page.goto(
      `/p/${PAGE_ID}?gclid=test-gclid&sub1=kw-1&utm_source=google_ads&utm_medium=cpc&parent_click_id=${PARENT_CLICK}`,
    );
    const card = page.getByTestId("presell-cookie-card");
    await expect(card).toBeVisible();
    // Sem banda hero de viewport inteira
    await expect(page.locator("[data-presell-hero='product']")).toHaveCount(0);
    const allowBtn = card.getByRole("button", {
      name: /^(accept|allow|accept all|permitir|aceitar tudo|aceitar)$/i,
    });
    await expect(allowBtn).toBeVisible();
    await allowBtn.click();
    await expect(card).toBeHidden({ timeout: 5000 });
    await expect(page).toHaveURL(new RegExp(`/p/${PAGE_ID}`));
  });

  test("imagem inacessível não é trocada por uma foto genérica", async ({ page }) => {
    await installPresell(
      page,
      presell("cookies", {
        content: {
          generationNiche: "white",
          productImages: ["https://cdn.example/products/missing.jpg"],
        },
      }),
      "fail",
    );
    await page.goto(
      `/p/${PAGE_ID}?gclid=test-gclid&sub1=kw-1&utm_source=google_ads&utm_medium=cpc&parent_click_id=${PARENT_CLICK}`,
    );
    await expect(page.locator("[data-presell-hero='unavailable']").first()).toBeVisible({ timeout: 10_000 });
    await expect(page.locator("[data-presell-hero='product'] img")).toHaveCount(0);
  });

  for (const viewport of [
    { name: "desktop", width: 1280, height: 800 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "telemóvel", width: 390, height: 844 },
  ]) {
    test(`palco do produto em ${viewport.name}`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await openPresell(page, "dtc");
      const hero = page.locator("[data-presell-hero='product']").first();
      await expect(hero).toBeVisible();
      const box = await hero.boundingBox();
      // Layout actual: palco tipicamente ~max-w-md/4xl; aceitar ≥35% da viewport (mín. 280px).
      expect(box!.width).toBeGreaterThan(Math.min(280, viewport.width * 0.35));
      expect(box!.height).toBeGreaterThan(180);
    });
  }

  test("white cookies: aceitar desbloqueia; CTA explícito segue o hoplink", async ({ page }) => {
    await installPresell(page, presell("cookies", { content: { generationNiche: "white" } }), "ok");
    await page.goto(
      `/p/${PAGE_ID}?gclid=test-gclid&sub1=kw-1&utm_source=google_ads&utm_medium=cpc&parent_click_id=${PARENT_CLICK}`,
    );
    await mockTrackHop(page);
    await expect(page.getByTestId("presell-cookie-card")).toBeVisible();
    await page
      .getByTestId("presell-cookie-card")
      .getByRole("button", { name: /^(accept|allow|accept all|permitir|aceitar tudo|aceitar)$/i })
      .click();
    await expect(page.getByTestId("presell-cookie-card")).not.toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/p/${PAGE_ID}`));
    await page.getByRole("link", { name: /^order now$/i }).click();
    await expect(page).toHaveURL(/\/track\//);
  });

  test("clicar no fundo não fecha nem navega", async ({ page }) => {
    await installPresell(page, presell("cookies", { content: { generationNiche: "white" } }), "ok");
    await page.goto(
      `/p/${PAGE_ID}?gclid=test-gclid&sub1=kw-1&utm_source=google_ads&utm_medium=cpc&parent_click_id=${PARENT_CLICK}`,
    );
    // Banner React não tem backdrop: clicar na página por baixo não fecha nem navega.
    await page.mouse.click(12, 12);
    await expect(page.getByTestId("presell-cookie-card")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/p/${PAGE_ID}`));
  });

  test("o espelho importado permanece visível com o modal de cookies", async ({ page }) => {
    const mirror = `<!doctype html><html><body><h1>StopWatt official page</h1><img src="${PNG}" alt="StopWatt unit" width="800" height="800"><p>${"The unit sits between the outlet and the appliance. ".repeat(12)}</p><a href="https://offer.example/buy">Order Now</a></body></html>`;
    await installPresell(
      page,
      presell("cookies", { content: { generationNiche: "white", importMirrorSrcDoc: mirror } }),
      "ok",
    );
    await page.goto(`/p/${PAGE_ID}?gclid=test-gclid&sub1=kw-1&parent_click_id=${PARENT_CLICK}`);
    const mirrorFrame = page.frameLocator("[data-mirror-clip] iframe");
    await expect(mirrorFrame.getByRole("heading", { name: "StopWatt official page" })).toBeVisible();
    await expect(page.getByTestId("presell-cookie-card")).toBeVisible();
    await expect(page.locator("[data-mirror-clip] iframe")).toHaveCount(1);
    await mockTrackHop(page);
    await page
      .getByTestId("presell-cookie-card")
      .getByRole("button", { name: /^(accept|allow|accept all|permitir|aceitar tudo|aceitar)$/i })
      .click();
    await expect(page.getByTestId("presell-cookie-card")).not.toBeVisible();
    // Aceitar reconstrói o srcDoc do iframe (consentimento de marketing); esperar o clone estável.
    await expect(mirrorFrame.getByRole("heading", { name: "StopWatt official page" })).toBeVisible();
    const order = mirrorFrame.getByRole("link", { name: /order now/i });
    await expect(order).toBeVisible();
    await expect(order).toHaveAttribute("href", /\/track\/r\//);
    await expect(async () => {
      if (!/\/track\//.test(page.url())) {
        await mirrorFrame.getByRole("link", { name: /order now/i }).click();
      }
      await expect(page).toHaveURL(/\/track\//);
    }).toPass({ timeout: 15_000 });
  });

  test("fechar o desconto (X) só fecha o aviso e fica na página; a oferta abre pelo CTA", async ({ page }) => {
    await openPresell(page, "desconto");
    await mockTrackHop(page);
    const sheet = page.getByTestId("presell-discount-sheet");
    await expect(sheet).toBeVisible();
    await page.getByTestId("presell-discount-close").click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/p/${PAGE_ID}`));
    await page.getByRole("link", { name: /^order now$/i }).first().click();
    await expect(page).toHaveURL(/\/track\//);
  });

  test("clicar fora do desconto só fecha o aviso e não navega", async ({ page }) => {
    await openPresell(page, "desconto");
    const sheet = page.getByTestId("presell-discount-sheet");
    await expect(sheet).toBeVisible();
    await page.getByTestId("presell-discount-backdrop").click({ position: { x: 12, y: 12 } });
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`/p/${PAGE_ID}`));
  });

  test("rascunho não publicado não mostra a landing", async ({ page }) => {
    await page.route("**/public/presells/**", (route) =>
      route.fulfill({
        status: 404,
        contentType: "application/json",
        body: JSON.stringify({
          error: "Esta página ainda não está publicada. No painel, altere o estado para «Publicada».",
          code: "PRESHELL_NOT_PUBLISHED",
        }),
      }),
    );
    await page.goto(`/p/${PAGE_ID}`);
    // Visitante vê mensagem neutra; o detalhe «ainda não está publicada» fica no painel.
    await expect(page.getByText(/não está disponível|not available|no está disponible/i)).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/ainda não está publicada/)).toHaveCount(0);
    await expect(page.locator("[data-presell-hero='product']")).toHaveCount(0);
  });

  for (const type of ["tsl", "dtc", "vsl", "vsl_tsl"] as const) {
    test(`formato ${type} renderiza título e CTA com tracking`, async ({ page }) => {
      await openPresell(page, type);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        /STOPWATT|StopWatt|Stop Wasting|Dirty Electricity|review the/i,
      );
      const cta = page.getByRole("link", { name: /Order Now|Continue to the official offer/i }).first();
      await expect(cta).toBeVisible();
      const href = decodeURIComponent((await cta.getAttribute("href")) || "");
      expect(href).toContain("gclid=test-gclid");
      if (type === "vsl" || type === "vsl_tsl") {
        await expect(page.locator("iframe[title='Vídeo']").first()).toBeVisible();
        await expect(page.locator("[data-presell-hero='product'], [data-presell-hero-emphasis='support']").first()).toBeVisible();
      } else {
        await expect(page.locator("[data-presell-hero='product']").first()).toBeVisible();
      }
    });
  }
});
