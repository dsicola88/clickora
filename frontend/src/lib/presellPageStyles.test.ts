import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESELL_PAGE_STYLE,
  PRESELL_PAGE_STYLE_GROUPS,
  PRESELL_PAGE_STYLE_ORDER,
  composePresellPageChrome,
  getPresellPageStyle,
  isPresellPageStyleId,
  pageStylesInGroup,
  resolvePresellPageStyle,
  resolvePresellPageStyleId,
} from "./presellPageStyles";

describe("presellPageStyles", () => {
  it("valida ids e grupos", () => {
    expect(PRESELL_PAGE_STYLE_ORDER).toHaveLength(16);
    expect(PRESELL_PAGE_STYLE_GROUPS).toHaveLength(4);
    for (const id of PRESELL_PAGE_STYLE_ORDER) {
      expect(isPresellPageStyleId(id)).toBe(true);
      expect(getPresellPageStyle(id).group).toBeTruthy();
    }
    expect(pageStylesInGroup("fold").length).toBeGreaterThanOrEqual(4);
    expect(pageStylesInGroup("editorial")).toContain("newsDesk");
    expect(resolvePresellPageStyleId({ pageStyle: "reviewScorecard" })).toBe("reviewScorecard");
    expect(resolvePresellPageStyleId({ pageStyle: "broken" })).toBe(DEFAULT_PRESELL_PAGE_STYLE);
  });

  it("dobras e novos modos profissionais", () => {
    expect(getPresellPageStyle("foldLight").mirrorClip).toBe("firstFold");
    expect(getPresellPageStyle("foldLight").heroTextTone).toBe("inherit");
    expect(getPresellPageStyle("legalMinimal").group).toBe("editorial");
    expect(getPresellPageStyle("commerceClean").preview.cta).toMatch(/#ea580c/i);
    expect(getPresellPageStyle("newsDesk").group).toBe("editorial");
    expect(resolvePresellPageStyle({ pageStyle: "foldLight" }).foldMaxVh).toBe(80);
  });

  it("composePresellPageChrome", () => {
    const typeTheme = {
      heroBg: "bg-gradient-to-b from-slate-50 to-white",
      ctaSurface: "light" as const,
    };
    expect(composePresellPageChrome(typeTheme, getPresellPageStyle("classicLight")).onDark).toBe(
      false,
    );
    expect(composePresellPageChrome(typeTheme, getPresellPageStyle("inkAuthority")).ctaSurface).toBe(
      "dark",
    );
  });
});
