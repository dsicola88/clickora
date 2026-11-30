import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  primaryLanguageFromAcceptLanguage,
  routingBrowserFromUserAgent,
  routingOsFromUserAgent,
  routingVisitorContext,
} from "./visitor";

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
  windowsChrome: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
  macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0",
  ipad: "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
};

describe("routingOsFromUserAgent", () => {
  it("mapeia SO para as famílias das regras", () => {
    assert.equal(routingOsFromUserAgent(UA.iphone), "ios");
    assert.equal(routingOsFromUserAgent(UA.ipad), "ios");
    assert.equal(routingOsFromUserAgent(UA.android), "android");
    assert.equal(routingOsFromUserAgent(UA.windowsChrome), "windows");
    assert.equal(routingOsFromUserAgent(UA.macSafari), "macos");
    assert.equal(routingOsFromUserAgent(UA.firefoxLinux), "linux");
  });
  it("UA vazio → null; UA desconhecido → other (não null)", () => {
    assert.equal(routingOsFromUserAgent(""), null);
    assert.equal(routingOsFromUserAgent(null), null);
    assert.equal(routingOsFromUserAgent("curl/8.4.0"), "other");
  });
});

describe("routingBrowserFromUserAgent", () => {
  it("mapeia browser", () => {
    assert.equal(routingBrowserFromUserAgent(UA.windowsChrome), "chrome");
    assert.equal(routingBrowserFromUserAgent(UA.iphone), "safari");
    assert.equal(routingBrowserFromUserAgent(UA.edge), "edge");
    assert.equal(routingBrowserFromUserAgent(UA.firefoxLinux), "firefox");
  });
  it("UA vazio → null; desconhecido → other", () => {
    assert.equal(routingBrowserFromUserAgent(undefined), null);
    assert.equal(routingBrowserFromUserAgent("curl/8.4.0"), "other");
  });
  it("Firefox, Edge e Opera no iOS não ficam como Safari", () => {
    assert.equal(
      routingBrowserFromUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/120.0 Mobile/15E148 Safari/605.1.15",
      ),
      "firefox",
    );
    assert.equal(
      routingBrowserFromUserAgent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/120.0 Mobile/15E148 Safari/605.1.15",
      ),
      "edge",
    );
    assert.equal(routingOsFromUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) FxiOS/120.0"), "ios");
  });
});

describe("primaryLanguageFromAcceptLanguage", () => {
  it("usa a etiqueta de maior q, não a primeira cegamente", () => {
    assert.equal(primaryLanguageFromAcceptLanguage("pt-BR,pt;q=0.9,en;q=0.8"), "pt");
    assert.equal(primaryLanguageFromAcceptLanguage("en-US;q=0.5,de;q=0.9"), "de");
  });
  it("empate de q → a primeira", () => {
    assert.equal(primaryLanguageFromAcceptLanguage("es-MX,en;q=1"), "es");
  });
  it("ignora *, q=0 e lixo", () => {
    assert.equal(primaryLanguageFromAcceptLanguage("*;q=0.5,fr;q=0.4"), "fr");
    assert.equal(primaryLanguageFromAcceptLanguage("de;q=0,en;q=0.2"), "en");
    assert.equal(primaryLanguageFromAcceptLanguage("???,123"), null);
  });
  it("cabeçalho ausente → null; array do Node é aceite", () => {
    assert.equal(primaryLanguageFromAcceptLanguage(undefined), null);
    assert.equal(primaryLanguageFromAcceptLanguage(""), null);
    assert.equal(primaryLanguageFromAcceptLanguage(["it-IT,it;q=0.9"]), "it");
  });
});

describe("routingVisitorContext", () => {
  it("junta SO, browser e idioma", () => {
    assert.deepEqual(routingVisitorContext(UA.iphone, "en-US,en;q=0.9"), {
      os: "ios",
      browser: "safari",
      language: "en",
    });
  });
});
