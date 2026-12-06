import { describe, expect, it } from "vitest";
import {
  DE_BRIDGE_CTA_LABELS,
  EN_BRIDGE_CTA_LABELS,
  defaultPresellCtaLabel,
  isCartOrCheckoutCtaLabel,
  isMerchantImpersonationCtaLabel,
  listBridgeCtaLabelOptions,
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
  it("defaults Tier-1 transparentes", () => {
    expect(defaultPresellCtaLabel("en-US")).toBe("Try It Risk-Free on Official Site");
    expect(defaultPresellCtaLabel("de-CH")).toBe("Jetzt risikofrei zur offiziellen Seite");
    expect(defaultPresellCtaLabel("pt-BR")).toBe("Visitar o Site Oficial");
    expect(defaultPresellCtaLabel(undefined)).toBe("Try It Risk-Free on Official Site");
  });
});

describe("listBridgeCtaLabelOptions", () => {
  it("devolve bibliotecas EN/DE auditadas", () => {
    expect(listBridgeCtaLabelOptions("en")).toEqual([...EN_BRIDGE_CTA_LABELS]);
    expect(listBridgeCtaLabelOptions("de-DE")).toEqual([...DE_BRIDGE_CTA_LABELS]);
    expect(listBridgeCtaLabelOptions("pt-BR")[0]).toMatch(/Site Oficial/i);
  });
});

describe("resolvePublicBridgeCtaLabel", () => {
  it("bloqueia carrinho e «Secure My Order» na bridge; preferência Tier-1", () => {
    expect(isCartOrCheckoutCtaLabel("Add To Cart")).toBe(true);
    expect(isMerchantImpersonationCtaLabel("Secure My Order Now")).toBe(true);
    expect(isMerchantImpersonationCtaLabel("Buy Now")).toBe(true);
    expect(looksLikePortugueseCtaLeak("Visitar o Site Oficial")).toBe(true);

    expect(resolvePublicBridgeCtaLabel("Add To Cart", "en", { bridge: true })).toBe(
      "Try It Risk-Free on Official Site",
    );
    expect(resolvePublicBridgeCtaLabel("Secure My Order Now", "en", { bridge: true })).toBe(
      "Try It Risk-Free on Official Site",
    );
    expect(
      resolvePublicBridgeCtaLabel("Add To Cart", "en", {
        bridge: true,
        preferred: "Claim Discount on Official Site",
      }),
    ).toBe("Claim Discount on Official Site");
    expect(resolvePublicBridgeCtaLabel("Try It Risk-Free on Official Site", "en", { bridge: true })).toBe(
      "Try It Risk-Free on Official Site",
    );
    expect(resolvePublicBridgeCtaLabel("Jetzt bestellen", "de", { bridge: true })).toBe(
      "Jetzt risikofrei zur offiziellen Seite",
    );
  });
});
