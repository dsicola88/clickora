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
    expect(isPresellPageStyleId("swissClean")).toBe(true);
    expect(isPresellPageStyleId("editorialIvory")).toBe(true);
    expect(isPresellPageStyleId("softTrust")).toBe(true);
    expect(isPresellPageStyleId("nordicMist")).toBe(true);
    expect(isPresellPageStyleId("darkCta")).toBe(true);
    expect(isPresellPageStyleId("inkAuthority")).toBe(true);
    expect(isPresellPageStyleId("shortCompact")).toBe(true);
    expect(isPresellPageStyleId("nope")).toBe(false);
    expect(resolvePresellPageStyleId({})).toBe(DEFAULT_PRESELL_PAGE_STYLE);
    expect(resolvePresellPageStyleId({ pageStyle: "darkCta" })).toBe("darkCta");
    expect(resolvePresellPageStyleId({ page_style: "shortCompact" })).toBe("shortCompact");
    expect(resolvePresellPageStyleId({ pageStyle: "swissClean" })).toBe("swissClean");
    expect(resolvePresellPageStyleId({ pageStyle: "broken" })).toBe(DEFAULT_PRESELL_PAGE_STYLE);
  });

  it("tokens: curto esconde blocos; escuros forçam CTA dark; claros mantêm light", () => {
    expect(PRESELL_PAGE_STYLE_ORDER).toHaveLength(8);
    expect(getPresellPageStyle("classicLight").heroBgOverride).toBeNull();
    expect(getPresellPageStyle("classicLight").hideSecondaryBlocks).toBe(false);
    expect(getPresellPageStyle("swissClean").heroBgOverride).toMatch(/white/);
    expect(getPresellPageStyle("editorialIvory").heroBgOverride).toMatch(/f6f3ec/);
    expect(getPresellPageStyle("softTrust").ctaSurface).toBe("light");
    expect(getPresellPageStyle("nordicMist").heroTextTone).toBe("inherit");
    expect(getPresellPageStyle("darkCta").ctaSurface).toBe("dark");
    expect(getPresellPageStyle("darkCta").heroBgOverride).toMatch(/slate-950/);
    expect(getPresellPageStyle("inkAuthority").ctaSurface).toBe("dark");
    expect(getPresellPageStyle("inkAuthority").heroBgOverride).toMatch(/0b1220/);
    expect(getPresellPageStyle("shortCompact").hideSecondaryBlocks).toBe(true);
    expect(getPresellPageStyle("shortCompact").compact).toBe(true);
    expect(resolvePresellPageStyle({ pageStyle: "shortCompact" }).id).toBe("shortCompact");
  });

  it("composePresellPageChrome: peles claras e escuras sem regressão no clássico", () => {
    const typeTheme = {
      heroBg: "bg-gradient-to-b from-slate-50 to-white",
      ctaSurface: "light" as const,
    };
    const classic = composePresellPageChrome(typeTheme, getPresellPageStyle("classicLight"));
    expect(classic.onDark).toBe(false);
    expect(classic.ctaSurface).toBe("light");
    expect(classic.heroBg).toBe(typeTheme.heroBg);
    expect(classic.heroImageFrameClass).toContain("bg-white/70");

    const swiss = composePresellPageChrome(typeTheme, getPresellPageStyle("swissClean"));
    expect(swiss.onDark).toBe(false);
    expect(swiss.ctaSurface).toBe("light");
    expect(swiss.heroBg).toMatch(/white/);

    const dark = composePresellPageChrome(typeTheme, getPresellPageStyle("darkCta"));
    expect(dark.onDark).toBe(true);
    expect(dark.ctaSurface).toBe("dark");
    expect(dark.heroBg).toMatch(/slate-950/);
    expect(dark.heroImageFrameClass).toContain("bg-white/10");
    expect(dark.heroWashClass).toContain("from-white/10");

    const ink = composePresellPageChrome(typeTheme, getPresellPageStyle("inkAuthority"));
    expect(ink.onDark).toBe(true);
    expect(ink.ctaSurface).toBe("dark");

    const short = composePresellPageChrome(
      { heroBg: "bg-amber-50", ctaSurface: "warm" },
      getPresellPageStyle("shortCompact"),
    );
    expect(short.onDark).toBe(true);
    expect(short.ctaSurface).toBe("dark");
  });
});
