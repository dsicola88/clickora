import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));

describe("google-ads disconnect inventory", () => {
  it("disconnectGoogle purges before disconnect and fails closed", () => {
    const src = readFileSync(path.join(here, "oauth.controller.ts"), "utf8");
    assert.match(src, /purgeGoogleAdsInventoryOnDisconnect/);
    assert.match(src, /purged_campaigns/);
    const purgeIdx = src.indexOf("purgeGoogleAdsInventoryOnDisconnect(body.data.projectId)");
    const disconnectIdx = src.indexOf('status: "disconnected"', purgeIdx);
    assert.ok(purgeIdx > 0 && disconnectIdx > purgeIdx, "purge must run before disconnect upsert");
    assert.match(src, /status\(500\)\.json/);
  });

  it("Integrations clear token purges fail-closed before clearing connection", () => {
    const src = readFileSync(
      path.join(here, "../controllers/integrations.controller.ts"),
      "utf8",
    );
    assert.match(src, /purgeGoogleAdsInventoryOnDisconnect/);
    assert.match(src, /purged_studio_campaigns/);
    assert.doesNotMatch(
      src,
      /clear_google_ads_refresh_token[\s\S]{0,1200}detachStaleGoogleCampaignLinks/,
    );
    const clearBlock = src.slice(
      src.indexOf("if (d.clear_google_ads_refresh_token) {"),
      src.indexOf("if (Object.keys(data).length > 0)"),
    );
    assert.match(clearBlock, /purgeGoogleAdsInventoryOnDisconnect/);
    assert.match(clearBlock, /status\(500\)/);
    const purgeAt = clearBlock.indexOf("purgeGoogleAdsInventoryOnDisconnect");
    const connAt = clearBlock.indexOf("paidAdsGoogleAdsConnection.updateMany");
    assert.ok(purgeAt >= 0 && connAt > purgeAt, "purge before connection disconnect");
  });

  it("purge helper deletes platform google_ads only", () => {
    const src = readFileSync(path.join(here, "google-ads-detach-stale.ts"), "utf8");
    assert.match(src, /export async function purgeGoogleAdsInventoryOnDisconnect/);
    assert.match(src, /platform:\s*"google_ads"/);
    assert.match(src, /deleteMany/);
  });

  it("Studio UI confirms local purge on disconnect", () => {
    const pages = readFileSync(
      path.join(here, "../../../frontend/src/pages/dpilot/DpilotPaidPages.tsx"),
      "utf8",
    );
    const grid = readFileSync(
      path.join(here, "../../../frontend/src/pages/dpilot/DpilotPaidOauthGrid.tsx"),
      "utf8",
    );
    assert.match(pages, /disconnectConfirm/);
    assert.match(grid, /disconnectConfirm/);
  });
});
