import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESELL_PAGE_STYLE,
  PRESELL_PAGE_STYLE_ORDER,
  composePresellPageChrome,
  getPresellPageStyle,
  isPresellPageStyleId,
  resolvePresellPageStyle,
  resolvePresellPageStyleId,
} from "./presellPageStyles";

describe("presellPageStyles", () => {
  it("valida ids e cai no default", () => {
    expect(isPresellPageStyleId("classicLight")).toBe(true);
    expect(isPresellPageStyleId("darkCta")).toBe(true);
    expect(isPresellPageStyleId("shortCompact")).toBe(true);
    expect(isPresellPageStyleId("nope")).toBe(false);
    expect(resolvePresellPageStyleId({})).toBe(DEFAULT_PRESELL_PAGE_STYLE);
    expect(resolvePresellPageStyleId({ pageStyle: "darkCta" })).toBe("darkCta");
    expect(resolvePresellPageStyleId({ page_style: "shortCompact" })).toBe("shortCompact");
    expect(resolvePresellPageStyleId({ pageStyle: "broken" })).toBe(DEFAULT_PRESELL_PAGE_STYLE);
  });

  it("tokens: curto esconde blocos; escuro força CTA dark", () => {
    expect(PRESELL_PAGE_STYLE_ORDER).toHaveLength(3);
    expect(getPresellPageStyle("classicLight").heroBgOverride).toBeNull();
    expect(getPresellPageStyle("classicLight").hideSecondaryBlocks).toBe(false);
    expect(getPresellPageStyle("darkCta").ctaSurface).toBe("dark");
    expect(getPresellPageStyle("darkCta").heroBgOverride).toMatch(/slate-950/);
    expect(getPresellPageStyle("shortCompact").hideSecondaryBlocks).toBe(true);
    expect(getPresellPageStyle("shortCompact").compact).toBe(true);
    expect(resolvePresellPageStyle({ pageStyle: "shortCompact" }).id).toBe("shortCompact");
  });

  it("composePresellPageChrome: pele escura e curta sem regressão no clássico", () => {
    const typeTheme = {
      heroBg: "bg-gradient-to-b from-slate-50 to-white",
      ctaSurface: "light" as const,
    };
    const classic = composePresellPageChrome(typeTheme, getPresellPageStyle("classicLight"));
    expect(classic.onDark).toBe(false);
    expect(classic.ctaSurface).toBe("light");
    expect(classic.heroBg).toBe(typeTheme.heroBg);
    expect(classic.heroImageFrameClass).toContain("bg-white/70");

    const dark = composePresellPageChrome(typeTheme, getPresellPageStyle("darkCta"));
    expect(dark.onDark).toBe(true);
    expect(dark.ctaSurface).toBe("dark");
    expect(dark.heroBg).toMatch(/slate-950/);
    expect(dark.heroImageFrameClass).toContain("bg-white/10");
    expect(dark.heroWashClass).toContain("from-white/10");

    const short = composePresellPageChrome(
      { heroBg: "bg-amber-50", ctaSurface: "warm" },
      getPresellPageStyle("shortCompact"),
    );
    expect(short.onDark).toBe(true);
    expect(short.ctaSurface).toBe("dark");
  });
});
