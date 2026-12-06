import { describe, expect, it } from "vitest";
import {
  defaultPresellCtaLabel,
  isCartOrCheckoutCtaLabel,
  looksLikePortugueseCtaLeak,
  normalizeCtaLabel,
  resolvePublicBridgeCtaLabel,
} from "./presellCtaLabel";

describe("normalizeCtaLabel", () => {
  it("capitaliza CTAs curtos em minúsculas", () => {
    expect(normalizeCtaLabel("buy now")).toBe("Buy Now");
    expect(normalizeCtaLabel("check availability at the official site")).toBe(
      "Check Availability at the Official Site",
    );
  });
  it("mantém texto já formatado, MAIÚSCULAS e frases longas", () => {
    expect(normalizeCtaLabel("Buy Now")).toBe("Buy Now");
    expect(normalizeCtaLabel("BUY NOW")).toBe("BUY NOW");
    expect(
      normalizeCtaLabel("continuar para a página oficial da oferta e ver o preço final aqui"),
    ).toBe("continuar para a página oficial da oferta e ver o preço final aqui");
    expect(normalizeCtaLabel("")).toBe("");
  });
});

describe("defaultPresellCtaLabel", () => {
  it("segue o idioma da presell e cai para inglês", () => {
    expect(defaultPresellCtaLabel("en-US")).toBe("See the Offer");
    expect(defaultPresellCtaLabel("pt-BR")).toBe("Visitar o Site Oficial");
    expect(defaultPresellCtaLabel("es")).toBe("Visitar el Sitio Oficial");
    expect(defaultPresellCtaLabel(undefined)).toBe("See the Offer");
    expect(defaultPresellCtaLabel("ja")).toBe("See the Offer");
  });
});

describe("resolvePublicBridgeCtaLabel", () => {
  it("troca Add To Cart e fugas PT por CTA EN profissional na bridge", () => {
    expect(isCartOrCheckoutCtaLabel("Add To Cart")).toBe(true);
    expect(looksLikePortugueseCtaLeak("Visitar o Site Oficial")).toBe(true);
    expect(resolvePublicBridgeCtaLabel("Add To Cart", "en", { bridge: true })).toBe("See the Offer");
    expect(
      resolvePublicBridgeCtaLabel("Add To Cart", "en", {
        bridge: true,
        preferred: "Secure My Order Now",
      }),
    ).toBe("Secure My Order Now");
    expect(resolvePublicBridgeCtaLabel("add to bag", "en-US", { bridge: true })).toBe("See the Offer");
    expect(resolvePublicBridgeCtaLabel("Visitar o Site Oficial", "en", { bridge: true })).toBe(
      "See the Offer",
    );
    expect(resolvePublicBridgeCtaLabel("Try It Risk-Free", "en", { bridge: true })).toBe(
      "Try It Risk-Free",
    );
    expect(resolvePublicBridgeCtaLabel("See Official Website", "en", { bridge: true })).toBe(
      "See Official Website",
    );
  });
});
