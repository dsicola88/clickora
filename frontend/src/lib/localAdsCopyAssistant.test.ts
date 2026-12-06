import { describe, expect, it } from "vitest";
import { adTextLength } from "@/lib/adText";
import {
  buildLocalAdsCopyBundle,
  fitAdsText,
  localAdsBundleCharReport,
  LOCAL_ADS_LIMITS,
} from "@/lib/localAdsCopyAssistant";

describe("localAdsCopyAssistant", () => {
  it("fitAdsText respeita o máximo Ads", () => {
    const long = "Buy the best official product offer page with free shipping today now";
    const clipped = fitAdsText(long, LOCAL_ADS_LIMITS.headline);
    expect(adTextLength(clipped)).toBeLessThanOrEqual(LOCAL_ADS_LIMITS.headline);
    expect(clipped.length).toBeGreaterThan(0);
  });

  it("gera pacote dentro dos limites Google RSA", () => {
    const bundle = buildLocalAdsCopyBundle({
      product: "GlucoTrust",
      language: "en",
      funnel: "BOTTOM",
      tone: "professional",
      finalUrl: "https://example.com/p/glucotrust",
    });
    expect(bundle.headlines.length).toBeGreaterThanOrEqual(3);
    expect(bundle.headlines.length).toBeLessThanOrEqual(15);
    expect(bundle.descriptions.length).toBeGreaterThanOrEqual(2);
    expect(bundle.sitelinks.length).toBe(4);
    expect(bundle.callouts.length).toBeGreaterThanOrEqual(2);
    expect(bundle.sitelinks.every((s) => s.url === "https://example.com/p/glucotrust")).toBe(true);
    const report = localAdsBundleCharReport(bundle);
    expect(report.ok).toBe(true);
    expect(report.over).toEqual([]);
  });

  it("mantém consistência entre regenerações com os mesmos inputs", () => {
    const a = buildLocalAdsCopyBundle({
      product: "Visivra",
      language: "pt",
      funnel: "MIDDLE",
      tone: "direct",
    });
    const b = buildLocalAdsCopyBundle({
      product: "Visivra",
      language: "pt",
      funnel: "MIDDLE",
      tone: "direct",
    });
    expect(a.headlines.map((h) => h.text)).toEqual(b.headlines.map((h) => h.text));
    expect(a.descriptions.map((d) => d.text)).toEqual(b.descriptions.map((d) => d.text));
    expect(a.callouts.map((c) => c.text)).toEqual(b.callouts.map((c) => c.text));
  });

  it("Alpha Fuel Pro EN estilo MAG: preço, garantia, site oficial, limites OK", () => {
    const url = "https://mwzenith.com/11946/30634/27/";
    for (const market of ["US", "CA", "AU", "GB"] as const) {
      const bundle = buildLocalAdsCopyBundle({
        product: "Alpha Fuel Pro",
        language: "en",
        market,
        funnel: "BOTTOM",
        tone: "professional",
        finalUrl: url,
      });
      expect(localAdsBundleCharReport(bundle).ok).toBe(true);
      expect(bundle.headlines.length).toBeGreaterThanOrEqual(10);
      expect(bundle.descriptions.length).toBe(4);
      expect(bundle.sitelinks).toHaveLength(4);
      expect(bundle.callouts.length).toBeGreaterThanOrEqual(4);
      expect(bundle.businessName).toContain("Alpha");
      expect(bundle.locale.startsWith("en-")).toBe(true);
      expect(bundle.headlines.some((h) => /official site/i.test(h.text))).toBe(true);
      expect(bundle.headlines.some((h) => /\$49|\$294|\$158|guarantee/i.test(h.text))).toBe(true);
      expect(bundle.promotion?.value).toMatch(/Save \$120|Special/i);
      expect(bundle.headlines.every((h) => !/erectile|dysfunction|\bED\b/i.test(h.text))).toBe(true);
      expect(bundle.descriptions.every((d) => !/erectile|dysfunction|\bED\b/i.test(d.text))).toBe(true);
      expect(bundle.descriptions.every((d) => !/\b(and|for|the|to|a)$/i.test(d.text.trim()))).toBe(true);
      expect(bundle.sitelinks.every((s) => s.url === url)).toBe(true);
      expect(bundle.callouts.some((c) => /money|guarantee/i.test(c.text))).toBe(true);
    }
  });
});
