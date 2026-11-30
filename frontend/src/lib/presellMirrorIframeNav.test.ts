import { describe, expect, it } from "vitest";
import { resolveMirrorAnchorNavigateHref } from "./presellMirrorIframeNav";

function a(href: string, text: string) {
  const el = document.createElement("a");
  el.setAttribute("href", href);
  el.textContent = text;
  return el;
}

describe("resolveMirrorAnchorNavigateHref", () => {
  const track =
    "https://honestverdictguide.online/api/track/r/abc?to=https%3A%2F%2Fmwebkivo.com%2F8389%2F5494%2F7%2F";

  it("navega CTAs com /track/ na janela principal", () => {
    const el = a(track, "Order Now");
    expect(resolveMirrorAnchorNavigateHref(el, track)).toBe(track);
  });

  it("Get {produto} NOW em #nav leva ao hop; Learn More fica na página", () => {
    expect(resolveMirrorAnchorNavigateHref(a("#nav-4", "Get VisiFlora NOW"), track)).toBe(track);
    expect(resolveMirrorAnchorNavigateHref(a("#nav-1", "Learn More"), track)).toBeNull();
  });

  it("CTA com # leva ao hoplink rastreado", () => {
    const el = a("#order", "ORDER NOW");
    expect(resolveMirrorAnchorNavigateHref(el, track)).toBe(track);
  });

  it("ignora links legais", () => {
    const el = a("/privacy", "Privacy Policy");
    expect(resolveMirrorAnchorNavigateHref(el, track)).toBeNull();
  });

  it("#order-now sem texto visível (só CSS) abre hoplink", () => {
    const el = document.createElement("a");
    el.setAttribute("href", "#order-now");
    el.className = "header-btn";
    expect(resolveMirrorAnchorNavigateHref(el, track)).toBe(track);
  });

  it("buygoods cru usa track offer", () => {
    const el = a("https://www.buygoods.com/secure/checkout?x=1", "Buy Now");
    expect(resolveMirrorAnchorNavigateHref(el, track)).toBe(track);
  });
});
