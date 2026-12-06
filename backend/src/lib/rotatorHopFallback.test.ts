import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rememberRotatorHopDest } from "./hopLastKnownDest";
import { resolveRotatorHopFallbackUrl } from "./rotatorHopFallback";
import { isRotatorFinalUrlReportOnlyReason } from "./trackingGuardPolicy";

describe("resolveRotatorHopFallbackUrl", () => {
  it("prefere backup, depois last-known, depois braço", () => {
    rememberRotatorHopDest("rf-1", "https://known.example/p/1", 1_000);
    assert.equal(
      resolveRotatorHopFallbackUrl({
        rotatorId: "rf-1",
        backupUrl: "https://backup.example/p/b",
        armUrls: ["https://arm.example/p/a"],
        now: 2_000,
      }),
      "https://backup.example/p/b",
    );
    assert.equal(
      resolveRotatorHopFallbackUrl({
        rotatorId: "rf-1",
        backupUrl: null,
        armUrls: ["https://arm.example/p/a"],
        now: 2_000,
      }),
      "https://known.example/p/1",
    );
    assert.equal(
      resolveRotatorHopFallbackUrl({
        rotatorId: "rf-missing",
        backupUrl: "",
        armUrls: ["http://insecure.example/x", "https://arm.example/p/a"],
        contextPublicUrl: "https://ctx.example/p/c",
        now: 2_000,
      }),
      "https://arm.example/p/a",
    );
  });
});

describe("isRotatorFinalUrlReportOnlyReason", () => {
  it("cobertura Ads-safe", () => {
    for (const r of ["bot_blocked", "empty_user_agent", "proxy_blocked", "blacklist", "whitelist", "rate_limit"]) {
      assert.equal(isRotatorFinalUrlReportOnlyReason(r), true);
    }
    assert.equal(isRotatorFinalUrlReportOnlyReason("other"), false);
  });
});
