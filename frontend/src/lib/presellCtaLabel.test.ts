import { describe, expect, it } from "vitest";
import { defaultPresellCtaLabel, normalizeCtaLabel } from "./presellCtaLabel";

describe("normalizeCtaLabel", () => {
  it("capitaliza CTAs curtos em minúsculas", () => {
    expect(normalizeCtaLabel("buy now")).toBe("Buy Now");
    expect(normalizeCtaLabel("check availability at the official site")).toBe("Check Availability at the Official Site");
  });
  it("mantém texto já formatado, MAIÚSCULAS e frases longas", () => {
    expect(normalizeCtaLabel("Buy Now")).toBe("Buy Now");
    expect(normalizeCtaLabel("BUY NOW")).toBe("BUY NOW");
    expect(normalizeCtaLabel("continuar para a página oficial da oferta e ver o preço final aqui")).toBe(
      "continuar para a página oficial da oferta e ver o preço final aqui",
    );
    expect(normalizeCtaLabel("")).toBe("");
  });
});

describe("defaultPresellCtaLabel", () => {
  it("segue o idioma da presell e cai para inglês", () => {
    expect(defaultPresellCtaLabel("en-US")).toBe("Visit the Official Website");
    expect(defaultPresellCtaLabel("pt-BR")).toBe("Visitar o Site Oficial");
    expect(defaultPresellCtaLabel("es")).toBe("Visitar el Sitio Oficial");
    expect(defaultPresellCtaLabel(undefined)).toBe("Visit the Official Website");
    expect(defaultPresellCtaLabel("ja")).toBe("Visit the Official Website");
  });
});
