import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import {
  isGoogleAdsCrawlerUserAgent,
  isProtectedGoogleCrawlerUserAgent,
} from "./detectBot";
import { isIntentionalPublicPageCloakReason } from "./trackingGuardPolicy";

const SRC = path.resolve(__dirname, "..");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8");

describe("detectBot / classificação de crawlers (só para relatórios)", () => {
  it("identifica AdsBot e Google Inspection Tool", () => {
    assert.equal(isGoogleAdsCrawlerUserAgent("Mozilla/5.0 (compatible; AdsBot-Google; +http://www.google.com/adsbot.html)"), true);
    assert.equal(isGoogleAdsCrawlerUserAgent("Mozilla/5.0 (compatible; Google-InspectionTool/1.0)"), true);
    assert.equal(isGoogleAdsCrawlerUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1)"), false);
  });

  it("classifica Googlebot e AdsBot, mas não um iPhone", () => {
    assert.equal(isProtectedGoogleCrawlerUserAgent("Mozilla/5.0 (compatible; AdsBot-Google; +http://www.google.com/adsbot.html)"), true);
    assert.equal(isProtectedGoogleCrawlerUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
    assert.equal(isProtectedGoogleCrawlerUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15"), false);
  });

  it("whitelist/blacklist/bot/proxy não trocam a landing", () => {
    assert.equal(isIntentionalPublicPageCloakReason("whitelist"), false);
    assert.equal(isIntentionalPublicPageCloakReason("blacklist"), false);
    assert.equal(isIntentionalPublicPageCloakReason("bot_blocked"), false);
  });
});

/**
 * Google Ads: o mesmo clique válido tem de seguir o mesmo caminho para bots e humanos.
 * Estes testes falham se alguém reintroduzir decisões por User-Agent / país no hop ou na landing.
 */
describe("sem tratamento diferenciado por User-Agent ou país", () => {
  for (const file of [
    "controllers/track.controller.ts",
    "controllers/presell.controller.ts",
    "lib/trackGuard.ts",
  ]) {
    it(`${file} não ramifica por crawler Google`, () => {
      const src = read(file);
      assert.equal(/isProtectedGoogleCrawlerUserAgent|isGoogleAdsCrawlerUserAgent/.test(src), false);
    });
  }

  it("hop e landing não aplicam cloak por país", () => {
    for (const file of ["controllers/track.controller.ts", "controllers/presell.controller.ts"]) {
      const src = read(file);
      assert.equal(/countryOnCloakDenyList|shouldServeCloakSafePage|buildCloakSafePublicPayload/.test(src), false, file);
    }
  });

  it("o rotador escolhe o destino pela classe mobile/desktop, não por device=bot", () => {
    const src = read("controllers/track.controller.ts");
    assert.match(src, /routingDeviceFromUserAgent\(userAgent\)/);
    assert.match(src, /device: routingDevice/);
    assert.match(src, /device: reportDevice/);
    assert.match(src, /guard\.reason === "bot_blocked"/);
    assert.equal(/pickRotatorDestination[\s\S]{0,400}device:\s*"bot"/.test(src), false);
  });

  it("hop de oferta trata bot/UA vazio/proxy como report-only (igual ao rotador)", () => {
    const src = read("controllers/track.controller.ts");
    const hopIdx = src.indexOf("[track.redirect] sinal antifraude só em relatório");
    const rotIdx = src.indexOf("[track.rotator] sinal antifraude só em relatório");
    assert.ok(hopIdx > 0, "hop deve logar report-only");
    assert.ok(rotIdx > hopIdx, "rotador mantém report-only depois do hop");
    assert.match(src, /reason === "empty_user_agent"/);
    assert.match(src, /reason === "proxy_blocked"/);
  });

  it("rotador Final URL: blacklist/whitelist também report-only + fallback 302", () => {
    const src = read("controllers/track.controller.ts");
    assert.match(src, /isRotatorFinalUrlReportOnlyReason/);
    assert.match(src, /resolveRotatorHopFallbackUrl/);
    assert.equal(/\[track\.rotator\][\s\S]{0,400}sendSafeVisitorPage/.test(src), false);
    const policy = read("lib/trackingGuardPolicy.ts");
    assert.match(policy, /case "blacklist"/);
    assert.match(policy, /case "whitelist"/);
  });
});
