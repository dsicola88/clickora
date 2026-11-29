import { describe, expect, it } from "vitest";
import { presellVisitorShellCopy } from "./presellVisitorShellCopy";

describe("presellVisitorShellCopy", () => {
  it("visitante EN (ou língua desconhecida) vê inglês", () => {
    expect(presellVisitorShellCopy("en-US").loading).toBe("Loading…");
    expect(presellVisitorShellCopy("ja-JP").unavailable).toBe("This page is not available.");
  });
  it("visitante PT mantém português", () => {
    expect(presellVisitorShellCopy("pt-BR").loading).toBe("A abrir a página…");
  });
});
