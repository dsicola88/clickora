import { describe, expect, it } from "vitest";
import {
  isEssentialsImportPresentation,
  isFirstFoldImportPresentation,
  resolveImportPresentationFromContent,
  showsImportedHtmlMirror,
  shouldClipImportedMirror,
} from "./presellImportPresentation";

describe("presellImportPresentation", () => {
  it("essentials ignora espelho legado", () => {
    expect(
      isEssentialsImportPresentation({
        importPresentation: "essentials",
        importMirrorSrcDoc: "<html>" + "x".repeat(900) + "</html>",
      }),
    ).toBe(true);
    expect(
      showsImportedHtmlMirror({
        importPresentation: "essentials",
        importMirrorSrcDoc: "<html>" + "x".repeat(900) + "</html>",
      }),
    ).toBe(false);
  });

  it("firstFold mantém espelho e marca dobra", () => {
    expect(
      isFirstFoldImportPresentation({
        importPresentation: "firstFold",
        importMirrorSrcDoc: "a".repeat(900),
      }),
    ).toBe(true);
    expect(
      showsImportedHtmlMirror({
        importPresentation: "firstFold",
        importMirrorSrcDoc: "a".repeat(900),
      }),
    ).toBe(true);
    expect(isEssentialsImportPresentation({ importPresentation: "firstFold" })).toBe(false);
  });

  it("espelho fiel não é cortado pela pele de 1ª dobra", () => {
    expect(shouldClipImportedMirror({ importPresentation: "mirror" }, true)).toBe(false);
    expect(shouldClipImportedMirror({ importPresentation: "firstFold" }, false)).toBe(true);
    expect(shouldClipImportedMirror({}, true)).toBe(true);
  });

  it("resolve sem flag: espelho longo → mirror", () => {
    expect(
      resolveImportPresentationFromContent(
        { importMirrorSrcDoc: "a".repeat(900) },
        "white",
      ),
    ).toBe("mirror");
  });

  it("resolve sem flag: sem espelho → essentials", () => {
    expect(resolveImportPresentationFromContent({}, "white")).toBe("essentials");
  });
});
