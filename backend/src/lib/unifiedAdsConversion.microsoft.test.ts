import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { adsExternalOrderId, adsPostbackOrderId } from "./unifiedAdsConversion";

const here = path.dirname(fileURLToPath(import.meta.url));

describe("unifiedAdsConversion microsoft parity", () => {
  it("dedupe order ids are origin-scoped", () => {
    assert.equal(adsExternalOrderId("microsoft_ads", "txn-1"), "microsoft_ads:txn-1");
    assert.notEqual(
      adsExternalOrderId("microsoft_ads", "txn-1"),
      adsExternalOrderId("google_ads", "txn-1"),
    );
  });

  it("adsPostbackOrderId is stable without transaction_id", () => {
    const a = adsPostbackOrderId(undefined, "msclkid-abc", "Sale");
    const b = adsPostbackOrderId(null, "msclkid-abc", "Sale");
    assert.equal(a, b);
    assert.match(a, /^auto-[a-f0-9]{32}$/);
  });

  it("ledger create sets microsoftAdsSync for microsoft origin", () => {
    const src = readFileSync(path.join(here, "unifiedAdsConversion.ts"), "utf8");
    assert.match(src, /microsoftAdsSync:\s*\n\s*args\.origin === "microsoft_ads"/);
    assert.match(src, /recordDirectMicrosoftAdsUpload/);
  });

  it("track postback Microsoft chama upload directo", () => {
    const src = readFileSync(
      path.join(here, "../controllers/track.controller.ts"),
      "utf8",
    );
    assert.match(src, /syncDirectMsclkidConversionToMicrosoftAds/);
    assert.match(src, /recordDirectMicrosoftAdsUpload/);
    assert.match(src, /microsoft_ads_upload_ok/);
  });
});
