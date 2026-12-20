import type { Page, Route } from "@playwright/test";

const DEFAULT_HOP_HTML = "<!doctype html><title>tracked</title><h1>Tracked offer</h1>";

/** Hop HTML para /track/r/, sem servir HTML no script trk.min.js (isso parte a página com Unexpected token '<'). */
export async function mockTrackHop(page: Page, html = DEFAULT_HOP_HTML) {
  await page.route("**/track/**", (route: Route) => {
    const req = route.request();
    const url = req.url();
    if (req.resourceType() === "script" || /\.m?js(\?|$)/i.test(url)) {
      return route.fulfill({
        status: 200,
        contentType: "application/javascript; charset=utf-8",
        body: "/* e2e tracker stub */",
      });
    }
    if (/\/track\/(pixel|event|v2\/)/i.test(url) && req.resourceType() !== "document") {
      return route.fulfill({ status: 204, body: "" });
    }
    return route.fulfill({ status: 200, contentType: "text/html", body: html });
  });
}
