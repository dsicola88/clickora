import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  __resetHopLastKnownDestForTests,
  lastKnownHopDest,
  lastKnownRotatorHopDest,
  pickFallbackHopTarget,
  rememberHopDest,
  rememberRotatorHopDest,
} from "./hopLastKnownDest";

const dest = {
  destination: "https://mwzenith.com/12271/11202/7/",
  backupDestination: null,
  alternateDestinations: [],
};

describe("hopLastKnownDest", () => {
  beforeEach(() => __resetHopLastKnownDestForTests());

  it("lembra e expira após 24h", () => {
    rememberHopDest("p1", dest, 1_000);
    assert.deepEqual(lastKnownHopDest("p1", 2_000), dest);
    assert.equal(lastKnownHopDest("p1", 1_000 + 24 * 60 * 60 * 1000 + 1), null);
  });

  it("lembra e expira destino de rotador", () => {
    rememberRotatorHopDest("r1", "https://lander.example/p/1?gclid=x", 1_000);
    assert.equal(lastKnownRotatorHopDest("r1", 2_000), "https://lander.example/p/1?gclid=x");
    assert.equal(lastKnownRotatorHopDest("r1", 1_000 + 24 * 60 * 60 * 1000 + 1), null);
  });

  it("fallback nunca vira open redirect", () => {
    assert.equal(pickFallbackHopTarget("https://evil.example/x", dest), dest.destination);
    assert.equal(pickFallbackHopTarget(undefined, dest), dest.destination);
    assert.equal(
      pickFallbackHopTarget("https://mwzenith.com/12271/11202/7/?gclid=abc", dest),
      "https://mwzenith.com/12271/11202/7/?gclid=abc",
    );
  });
});
