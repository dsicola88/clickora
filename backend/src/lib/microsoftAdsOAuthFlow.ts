import crypto from "node:crypto";
import { getMicrosoftAdsApiClientConfigFromEnv } from "../modules/microsoftAds/microsoftAds.service";
import { getPrimaryFrontendOrigin, publicApiBaseForAdsOAuth } from "./googleAdsOAuthFlow";

type StatePayload = { u: string; exp: number };

export function signMicrosoftAdsOAuthState(userId: string): string {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) throw new Error("JWT_SECRET em falta");
  const exp = Math.floor(Date.now() / 1000) + 15 * 60;
  const p: StatePayload = { u: userId, exp };
  const pStr = JSON.stringify(p);
  const sig = crypto.createHmac("sha256", secret).update(pStr).digest("base64url");
  return Buffer.from(JSON.stringify({ p: pStr, s: sig }), "utf8").toString("base64url");
}

export function verifyMicrosoftAdsOAuthState(state: string): { userId: string } | null {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) return null;
  try {
    const raw = Buffer.from(state, "base64url").toString("utf8");
    const { p: pStr, s } = JSON.parse(raw) as { p: string; s: string };
    const sig = crypto.createHmac("sha256", secret).update(pStr).digest("base64url");
    if (s !== sig) return null;
    const p = JSON.parse(pStr) as StatePayload;
    if (typeof p.u !== "string" || typeof p.exp !== "number") return null;
    if (Math.floor(Date.now() / 1000) > p.exp) return null;
    return { userId: p.u };
  } catch {
    return null;
  }
}

export function getMicrosoftAdsOAuthRedirectUri(): string {
  const o = process.env.MICROSOFT_ADS_OAUTH_REDIRECT_URI?.trim();
  if (o) return o.replace(/\/$/, "");
  const base = publicApiBaseForAdsOAuth();
  if (!base) {
    throw new Error(
      "A ligação ao Microsoft Ads não está disponível neste momento. Tente novamente dentro de instantes.",
    );
  }
  return `${base}/integrations/microsoft-ads/oauth/callback`;
}

export { getPrimaryFrontendOrigin };

export function buildMicrosoftAdsAuthorizeUrl(state: string): { authorizeUrl: string } {
  const cfg = getMicrosoftAdsApiClientConfigFromEnv();
  if (!cfg) throw new Error("Microsoft Ads API client não configurado no servidor");
  const redirectUri = getMicrosoftAdsOAuthRedirectUri();
  const tenant = process.env.MICROSOFT_ADS_OAUTH_TENANT?.trim() || "common";
  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    response_mode: "query",
    scope: ["https://ads.microsoft.com/msads.manage", "offline_access"].join(" "),
    state,
    prompt: "select_account",
  });
  return {
    authorizeUrl: `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/authorize?${params}`,
  };
}

export async function exchangeMicrosoftAdsAuthorizationCode(
  code: string,
): Promise<{ refresh_token?: string; error?: string }> {
  const cfg = getMicrosoftAdsApiClientConfigFromEnv();
  if (!cfg) return { error: "server_config" };
  let redirectUri: string;
  try {
    redirectUri = getMicrosoftAdsOAuthRedirectUri();
  } catch {
    return { error: "redirect_uri" };
  }
  const tenant = process.env.MICROSOFT_ADS_OAUTH_TENANT?.trim() || "common";
  try {
    const res = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          scope: ["https://ads.microsoft.com/msads.manage", "offline_access"].join(" "),
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    const json = (await res.json()) as {
      refresh_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !json.refresh_token) {
      return { error: json.error_description || json.error || `token_${res.status}` };
    }
    return { refresh_token: json.refresh_token };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
