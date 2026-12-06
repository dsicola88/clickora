import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  signMicrosoftAdsOAuthState,
  verifyMicrosoftAdsOAuthState,
} from "../../lib/microsoftAdsOAuthFlow";

describe("microsoftAdsOAuthFlow state", () => {
  it("assina e verifica state HMAC", () => {
    process.env.JWT_SECRET = "test-microsoft-ads-oauth-secret";
    const state = signMicrosoftAdsOAuthState("user-abc");
    const decoded = verifyMicrosoftAdsOAuthState(state);
    assert.deepEqual(decoded, { userId: "user-abc" });
  });

  it("rejeita state adulterado", () => {
    process.env.JWT_SECRET = "test-microsoft-ads-oauth-secret";
    const state = signMicrosoftAdsOAuthState("user-abc");
    const bad = `${state.slice(0, -4)}xxxx`;
    assert.equal(verifyMicrosoftAdsOAuthState(bad), null);
  });
});
