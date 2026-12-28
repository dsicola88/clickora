import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cleanAdClickId,
  preferCleanAdClickId,
  compactTrackingMeta,
  firstQueryString,
  parseCsvSimple,
  requestCookieValue,
  mergeLandingRefererIntoQuery,
} from "./trackQueryHelpers";

describe("trackQueryHelpers", () => {
  it("cleanAdClickId ignora macros e vazios", () => {
    assert.equal(cleanAdClickId("{gclid}"), undefined);
    assert.equal(cleanAdClickId("  "), undefined);
    assert.equal(cleanAdClickId("abc123"), "abc123");
  });

  it("campo vazio ou macro não apaga o click id do metadata", () => {
    assert.equal(preferCleanAdClickId("", "G1"), "G1");
    assert.equal(preferCleanAdClickId("{gclid}", "G1"), "G1");
    assert.equal(preferCleanAdClickId("G2", "G1"), "G2");
    assert.equal(preferCleanAdClickId(undefined, "  "), undefined);
  });

  it("firstQueryString lê string e array", () => {
    assert.equal(firstQueryString({ a: " x " }, "a"), "x");
    assert.equal(firstQueryString({ a: ["y", "z"] }, "a"), "y");
    assert.equal(firstQueryString({}, "a"), undefined);
  });

  it("compactTrackingMeta remove vazios", () => {
    assert.deepEqual(compactTrackingMeta({ a: 1, b: "", c: null, d: "ok" }), { a: 1, d: "ok" });
  });

  it("parseCsvSimple", () => {
    assert.deepEqual(parseCsvSimple('a,b\n"c",d\n'), [
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("requestCookieValue", () => {
    const req = { headers: { cookie: "_fbp=fb.1.2; other=1" } } as Parameters<typeof requestCookieValue>[0];
    assert.equal(requestCookieValue(req, "_fbp"), "fb.1.2");
    assert.equal(requestCookieValue(req, "missing"), undefined);
  });

  it("Referer da lander preenche gclid e utm_term em falta", () => {
    const merged = mergeLandingRefererIntoQuery(
      {},
      "https://www.bestoffertoday.online/natron-prime-3t9w?gclid=Cj0REAL&utm_term=natron+prime&utm_campaign=natron-prime",
      ["www.bestoffertoday.online"],
    );
    assert.equal(merged.gclid, "Cj0REAL");
    assert.equal(merged.utm_term, "natron prime");
    assert.equal(merged.utm_campaign, "natron-prime");
  });

  it("não substitui parâmetro já presente no hop", () => {
    const merged = mergeLandingRefererIntoQuery(
      { utm_term: "kept" },
      "https://lp.example/p?utm_term=from-referer&gclid=G1",
      ["lp.example"],
    );
    assert.equal(merged.utm_term, "kept");
    assert.equal(merged.gclid, "G1");
  });

  it("ignora Referer que não é URL", () => {
    assert.deepEqual(mergeLandingRefererIntoQuery({ a: "1" }, "not-a-url", ["lp.example"]), { a: "1" });
  });

  it("ignora Referer de outro domínio e macros", () => {
    const foreign = mergeLandingRefererIntoQuery(
      {},
      "https://evil.example/p?gclid=FAKE&utm_term=stolen",
      ["www.bestoffertoday.online"],
    );
    assert.equal(foreign.gclid, undefined);
    assert.equal(foreign.utm_term, undefined);
    const macro = mergeLandingRefererIntoQuery(
      {},
      "https://lp.example/p?gclid={gclid}&utm_term={keyword}",
      ["lp.example"],
    );
    assert.equal(macro.gclid, undefined);
    assert.equal(macro.utm_term, undefined);
  });
});
