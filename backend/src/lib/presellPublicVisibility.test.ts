import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { presellStatusBlock } from "./presellPublicVisibility";

describe("presellStatusBlock", () => {
  it("publicada: visível para todos", () => {
    assert.equal(presellStatusBlock("published", false), null);
    assert.equal(presellStatusBlock("published", true), null);
  });

  it("visitante nunca vê rascunho, pausa ou arquivada", () => {
    for (const s of ["draft", "paused", "archived"]) {
      const b = presellStatusBlock(s, false);
      assert.equal(b?.code, "PRESHELL_NOT_PUBLISHED", s);
    }
  });

  it("dono em pré-visualização vê rascunho e pausa", () => {
    assert.equal(presellStatusBlock("draft", true), null);
    assert.equal(presellStatusBlock("paused", true), null);
  });

  it("arquivada continua indisponível mesmo para o dono; mensagens por estado", () => {
    assert.match(presellStatusBlock("archived", true)?.error ?? "", /não está disponível publicamente/);
    assert.match(presellStatusBlock("draft", false)?.error ?? "", /ainda não está publicada/);
    assert.match(presellStatusBlock("paused", false)?.error ?? "", /em pausa/);
  });

  it("estado desconhecido ou vazio nunca fica visível", () => {
    for (const s of [undefined, null, "", "weird"]) {
      assert.ok(presellStatusBlock(s as string | null | undefined, false));
      assert.ok(presellStatusBlock(s as string | null | undefined, true));
    }
  });
});
