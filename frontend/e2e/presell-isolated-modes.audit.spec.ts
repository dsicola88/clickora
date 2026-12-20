/**
 * HTML isolado (Final URL Ads): cada modo serve o layout certo, CTA /track/r/ e o mesmo documento.
 */
import { expect, test } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(__dirname, "fixtures/presell-modes");

function html(name: string) {
  return fs.readFileSync(path.join(FIX, name), "utf8");
}

async function openFixture(page: import("@playwright/test").Page, name: string) {
  await page.route("**/track/r/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>tracked</title><h1>Tracked offer</h1>",
    }),
  );
  await page.route("**/track/pixel/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/gif", body: Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64") }),
  );
  await page.setContent(html(name), { waitUntil: "domcontentloaded" });
}

test.describe("lander isolado — modos de presell", () => {
  test("Super Presell / essentials: sem clone, CTA track com gclid", async ({ page }) => {
    await openFixture(page, "white-essentials-super.html");
    await expect(page.getByRole("heading", { name: "DentaVive" })).toBeVisible();
    await expect(page.getByText(/Official DentaVive sales page/i)).toHaveCount(0);
    await expect(page.locator(".mirror")).toHaveCount(0);
    const cta = page.getByRole("link", { name: /ver oferta/i });
    await expect(cta).toHaveAttribute("href", /\/track\/r\//);
    expect(await cta.getAttribute("href")).toContain("gclid=LOCALTEST");
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("Primeira dobra: clone cortado + CTA sticky /track/r/", async ({ page }) => {
    await openFixture(page, "white-firstfold.html");
    await expect(page.getByRole("heading", { name: /Official DentaVive sales page/i })).toBeVisible();
    await expect(page.locator(".mirror.fold")).toHaveCount(1);
    const fold = page.locator(".fold-cta a");
    await expect(fold).toHaveAttribute("href", /\/track\/r\//);
    const tryIt = page.getByRole("link", { name: /try it risk-free/i });
    await expect(tryIt).toHaveAttribute("href", /\/track\/r\//);
    await expect(page.getByRole("link", { name: /^terms$/i })).toHaveAttribute(
      "href",
      "https://denta-vive.com/common/terms.html",
    );
    await fold.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("Espelho completo: CTAs mortos reparados e hop /track/r/", async ({ page }) => {
    await openFixture(page, "white-mirror.html");
    await expect(page.getByRole("heading", { name: /Official DentaVive sales page/i })).toBeVisible();
    await expect(page.locator(".mirror.fold")).toHaveCount(0);
    await expect(page.locator(".fold-cta")).toHaveCount(0);
    for (const name of [/try it risk-free/i, /rush my order/i, /add to cart/i]) {
      const cta = page.getByRole("link", { name });
      await expect(cta).toHaveAttribute("href", /\/track\/r\//);
      expect(await cta.getAttribute("href")).toContain("gclid=LOCALTEST");
    }
    await page.getByRole("link", { name: /add to cart/i }).click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("Informativa: artigo independente, sem clone da sales page", async ({ page }) => {
    await openFixture(page, "black-informativa.html");
    await expect(page.getByRole("heading", { name: /Independent notes/i })).toBeVisible();
    await expect(page.getByText(/Official DentaVive sales page/i)).toHaveCount(0);
    const cta = page.getByRole("link", { name: /see official site/i });
    await expect(cta).toHaveAttribute("href", /\/track\/r\//);
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });

  test("Cookies isolado: banner + clone + CTA track; pixel não depende do Aceitar", async ({ page }) => {
    await openFixture(page, "white-cookies.html");
    await expect(page.locator("#ck-banner")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Official DentaVive sales page/i })).toBeVisible();
    await expect(page.locator('img[src*="/track/pixel/"]')).toHaveCount(1);
    await page.getByRole("button", { name: /^accept$/i }).click();
    await expect(page.locator("#ck-banner")).toHaveCount(0);
    const cta = page.getByRole("link", { name: /try it risk-free/i });
    await expect(cta).toHaveAttribute("href", /\/track\/r\//);
    await cta.click();
    await expect(page.getByRole("heading", { name: /Tracked offer/i })).toBeVisible();
  });
});
