import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatDeviceLabel, parseUserAgent, routingDeviceFromUserAgent } from "./parseUserAgent";

describe("parseUserAgent", () => {
  it("Firefox Mac como BuyGoods", () => {
    const ua =
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:156.0) Gecko/20100101 Firefox/156.0";
    const p = parseUserAgent(ua);
    assert.equal(p.os, "Mac OS X");
    assert.equal(p.browser, "Firefox");
    assert.equal(p.device, "desktop");
    assert.equal(formatDeviceLabel(p), "Mac OS X · Firefox");
  });

  it("iPhone Safari", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
    const p = parseUserAgent(ua);
    assert.equal(p.device, "mobile");
    assert.equal(p.os, "iOS");
    assert.equal(p.browser, "Safari");
  });

  it("browsers iOS (FxiOS, EdgiOS, OPiOS) não caem em Safari", () => {
    const fx =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/120.0 Mobile/15E148 Safari/605.1.15";
    const edge =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/120.0 Mobile/15E148 Safari/605.1.15";
    const opera =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) OPiOS/16.0 Mobile/15E148 Safari/605.1.15";
    assert.equal(parseUserAgent(fx).browser, "Firefox");
    assert.equal(parseUserAgent(edge).browser, "Edge");
    assert.equal(parseUserAgent(opera).browser, "Opera");
    assert.equal(routingDeviceFromUserAgent(fx), "mobile");
  });

  it("Googlebot e AdsBot usam a mesma classe de dispositivo que um desktop humano", () => {
    const googlebot = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
    const adsbot = "Mozilla/5.0 (compatible; AdsBot-Google; +http://www.google.com/adsbot.html)";
    assert.equal(parseUserAgent(googlebot).device, "bot");
    assert.equal(routingDeviceFromUserAgent(googlebot), "desktop");
    assert.equal(routingDeviceFromUserAgent(adsbot), "desktop");
    assert.equal(
      routingDeviceFromUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
      ),
      "desktop",
    );
  });

  it("UA vazio ou webview sem marca não inventa browser", () => {
    assert.deepEqual(parseUserAgent(""), { device: "unknown", browser: null, os: null });
    assert.equal(routingDeviceFromUserAgent(""), "unknown");
    const webview = "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Mobile";
    assert.equal(parseUserAgent(webview).browser, null);
    assert.equal(routingDeviceFromUserAgent(webview), "mobile");
  });
});
