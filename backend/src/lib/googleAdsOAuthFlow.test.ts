import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  getGoogleAdsOAuthRedirectUri,
  PRODUCTION_GOOGLE_ADS_OAUTH_REDIRECT_URI,
} from "./googleAdsOAuthFlow";
import { getMicrosoftAdsOAuthRedirectUri } from "./microsoftAdsOAuthFlow";

const KEYS = [
  "API_PUBLIC_URL",
  "PUBLIC_API_URL",
  "BACKEND_PUBLIC_URL",
  "GOOGLE_ADS_OAUTH_REDIRECT_URI",
  "MICROSOFT_ADS_OAUTH_REDIRECT_URI",
  "NODE_ENV",
] as const;

const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));

function clear(): void {
  for (const k of KEYS) delete process.env[k];
}

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("getGoogleAdsOAuthRedirectUri", () => {
  it("usa o redirect explícito quando existe", () => {
    clear();
    process.env.GOOGLE_ADS_OAUTH_REDIRECT_URI =
      "https://www.dclickora.com/api/integrations/google-ads/oauth/callback/";
    assert.equal(
      getGoogleAdsOAuthRedirectUri(),
      "https://www.dclickora.com/api/integrations/google-ads/oauth/callback",
    );
  });

  it("acrescenta /api quando a base pública não o traz", () => {
    clear();
    process.env.PUBLIC_API_URL = "https://clickora-production-f24a0a3c.up.railway.app";
    assert.equal(
      getGoogleAdsOAuthRedirectUri(),
      "https://clickora-production-f24a0a3c.up.railway.app/api/integrations/google-ads/oauth/callback",
    );
  });

  it("em produção, sem variáveis, usa o callback do site", () => {
    clear();
    process.env.NODE_ENV = "production";
    assert.equal(getGoogleAdsOAuthRedirectUri(), PRODUCTION_GOOGLE_ADS_OAUTH_REDIRECT_URI);
  });

  it("fora de produção, sem base, falha com mensagem para o utilizador", () => {
    clear();
    process.env.NODE_ENV = "development";
    assert.throws(() => getGoogleAdsOAuthRedirectUri(), /Google Ads não está disponível/);
  });
});

describe("getMicrosoftAdsOAuthRedirectUri", () => {
  it("em produção, sem variáveis, usa o callback do site", () => {
    clear();
    process.env.NODE_ENV = "production";
    assert.equal(
      getMicrosoftAdsOAuthRedirectUri(),
      "https://www.dclickora.com/api/integrations/microsoft-ads/oauth/callback",
    );
  });
});
