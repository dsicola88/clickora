/**
 * Microsoft Advertising — OAuth + ApplyOfflineConversions (msclkid).
 * Espelha o padrão Google Ads: sync pós-postback afiliado via fila.
 */
import type { User } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { systemPrisma } from "../../lib/prisma";
import { decryptSecretField } from "../../lib/fieldEncryption";

export type MicrosoftAdsApiCredentials = {
  clientId: string;
  clientSecret: string;
  developerToken: string;
  refreshToken: string;
};

export function getMicrosoftAdsApiClientConfigFromEnv(): {
  clientId: string;
  clientSecret: string;
  developerToken: string;
} | null {
  const clientId =
    process.env.MICROSOFT_ADS_CLIENT_ID?.trim() || process.env.BING_ADS_CLIENT_ID?.trim() || "";
  const clientSecret =
    process.env.MICROSOFT_ADS_CLIENT_SECRET?.trim() || process.env.BING_ADS_CLIENT_SECRET?.trim() || "";
  const developerToken =
    process.env.MICROSOFT_ADS_DEVELOPER_TOKEN?.trim() ||
    process.env.BING_ADS_DEVELOPER_TOKEN?.trim() ||
    "";
  if (!clientId || !clientSecret || !developerToken) return null;
  return { clientId, clientSecret, developerToken };
}

export function resolveUserMicrosoftAdsRefreshToken(
  user: Pick<User, "microsoftAdsRefreshToken">,
): string | null {
  const raw = user.microsoftAdsRefreshToken?.trim();
  if (!raw) return null;
  return decryptSecretField(raw) || raw;
}

export function buildMicrosoftAdsCredentialsForUser(
  user: Pick<User, "microsoftAdsRefreshToken">,
): MicrosoftAdsApiCredentials | null {
  const cfg = getMicrosoftAdsApiClientConfigFromEnv();
  const refresh = resolveUserMicrosoftAdsRefreshToken(user);
  if (!cfg || !refresh) return null;
  return { ...cfg, refreshToken: refresh };
}

export function isMicrosoftAdsUploadReadyForUser(
  user: Pick<
    User,
    | "microsoftAdsEnabled"
    | "microsoftAdsAccountId"
    | "microsoftAdsCustomerId"
    | "microsoftAdsConversionName"
    | "microsoftAdsRefreshToken"
  >,
): boolean {
  if (!user.microsoftAdsEnabled) return false;
  if (!onlyDigits(user.microsoftAdsAccountId)) return false;
  if (!onlyDigits(user.microsoftAdsCustomerId)) return false;
  if (!user.microsoftAdsConversionName?.trim()) return false;
  return Boolean(buildMicrosoftAdsCredentialsForUser(user));
}

function onlyDigits(v: string | null | undefined): string | null {
  const d = String(v || "").replace(/\D/g, "");
  return d.length >= 1 ? d : null;
}

function stringFieldsFromJson(meta: unknown): Record<string, string> {
  if (!meta || typeof meta !== "object") return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(meta as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

function pickOrderIdFromPayload(flat: Record<string, string>): string | null {
  for (const k of ["order_id", "orderId", "transaction_id", "txid", "external_id"]) {
    if (flat[k]) return flat[k];
  }
  return null;
}

async function exchangeMicrosoftAdsRefreshToken(
  creds: MicrosoftAdsApiCredentials,
): Promise<{ ok: true; accessToken: string } | { ok: false; error: string }> {
  const tenant = process.env.MICROSOFT_ADS_OAUTH_TENANT?.trim() || "common";
  try {
    const res = await fetch(
      `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          client_id: creds.clientId,
          client_secret: creds.clientSecret,
          refresh_token: creds.refreshToken,
          grant_type: "refresh_token",
          scope: ["https://ads.microsoft.com/msads.manage", "offline_access"].join(" "),
        }),
        signal: AbortSignal.timeout(30_000),
      },
    );
    const json = (await res.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !json.access_token) {
      return { ok: false, error: json.error_description || json.error || `oauth_${res.status}` };
    }
    return { ok: true, accessToken: json.access_token };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type UploadMicrosoftOfflineConversionParams = {
  accountId: string;
  customerId: string;
  conversionName: string;
  msclkid: string;
  conversionDateTime: Date;
  conversionValue: number;
  currencyCode: string;
};

export type UploadMicrosoftOfflineConversionResult =
  | { ok: true; raw: unknown }
  | { ok: false; error: string; raw?: unknown };

/**
 * Campaign Management v13 ApplyOfflineConversions (REST).
 * @see https://learn.microsoft.com/en-us/advertising/campaign-management-service/applyofflineconversions
 */
export async function uploadOfflineConversionToMicrosoftAds(
  creds: MicrosoftAdsApiCredentials,
  params: UploadMicrosoftOfflineConversionParams,
): Promise<UploadMicrosoftOfflineConversionResult> {
  const token = await exchangeMicrosoftAdsRefreshToken(creds);
  if (!token.ok) return { ok: false, error: `oauth: ${token.error}` };

  const conversionTime = params.conversionDateTime.toISOString().replace(/\.\d{3}Z$/, "Z");
  const body = {
    OfflineConversions: [
      {
        ConversionName: params.conversionName.trim(),
        ConversionTime: conversionTime,
        ConversionValue: Number(params.conversionValue) || 0,
        ConversionCurrencyCode: params.currencyCode.toUpperCase().slice(0, 3),
        MicrosoftClickId: params.msclkid.trim(),
      },
    ],
  };

  const base =
    process.env.MICROSOFT_ADS_API_BASE?.trim() ||
    "https://campaign.api.bingads.microsoft.com/CampaignManagement/v13";

  try {
    const res = await fetch(`${base.replace(/\/$/, "")}/OfflineConversions/Apply`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        DeveloperToken: creds.developerToken,
        CustomerId: params.customerId,
        CustomerAccountId: params.accountId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
    const rawText = await res.text();
    let raw: unknown = rawText;
    try {
      raw = rawText ? JSON.parse(rawText) : {};
    } catch {
      /* keep text */
    }
    if (!res.ok) {
      const errObj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
      const msg =
        (typeof errObj?.Message === "string" && errObj.Message) ||
        (typeof errObj?.message === "string" && errObj.message) ||
        `http_${res.status}`;
      return { ok: false, error: msg, raw };
    }
    const partialErrors =
      raw && typeof raw === "object"
        ? (raw as { PartialErrors?: unknown[] }).PartialErrors
        : undefined;
    if (Array.isArray(partialErrors) && partialErrors.length > 0) {
      return { ok: false, error: "partial_errors", raw };
    }
    return { ok: true, raw };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function markMicrosoftAdsSkip(
  conversionId: string,
  code: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await systemPrisma.conversion.update({
    where: { id: conversionId },
    data: {
      microsoftAdsSync: code,
      microsoftAdsSyncedAt: new Date(),
      microsoftAdsSyncDetail: detail as Prisma.InputJsonValue,
    },
  });
}

/**
 * Após Conversion aprovada: envia offline conversion à Microsoft se msclkid + config.
 */
export async function syncConversionToMicrosoftAds(conversionId: string): Promise<void> {
  const conv = await systemPrisma.conversion.findUnique({
    where: { id: conversionId },
    include: { click: true, user: true },
  });
  if (!conv || conv.status !== "approved") return;
  if (
    conv.microsoftAdsSync === "sent" ||
    conv.microsoftAdsSync === "skipped_direct_upload" ||
    conv.microsoftAdsSync === "skipped_ads_direct" ||
    conv.microsoftAdsSync === "skipped_test_sale"
  ) {
    return;
  }
  const user = conv.user;
  if (!user.microsoftAdsEnabled) {
    await markMicrosoftAdsSkip(conv.id, "skipped_disabled", {
      reason: "Integração Microsoft Ads desactivada na conta.",
    });
    return;
  }

  const accountId = onlyDigits(user.microsoftAdsAccountId);
  const customerId = onlyDigits(user.microsoftAdsCustomerId);
  const conversionName = user.microsoftAdsConversionName?.trim();
  if (!accountId || !customerId || !conversionName) {
    await markMicrosoftAdsSkip(conv.id, "skipped_no_config", {
      reason: "Indique Account ID, Customer ID e nome do goal Offline em Integrações → Microsoft Ads.",
    });
    return;
  }

  const creds = buildMicrosoftAdsCredentialsForUser(user);
  if (!creds) {
    await markMicrosoftAdsSkip(conv.id, "skipped_no_config", {
      reason: "OAuth Microsoft Ads em falta ou API do servidor sem MICROSOFT_ADS_* configurado.",
    });
    return;
  }

  const clickMeta = (conv.click?.metadata || {}) as Record<string, unknown>;
  const convMeta = stringFieldsFromJson(conv.metadata);
  const fromClick = typeof clickMeta.msclkid === "string" ? clickMeta.msclkid.trim() : "";
  const fromConv = convMeta.msclkid || "";
  const msclkid = fromClick || fromConv;
  if (!msclkid || /^\{/.test(msclkid)) {
    await markMicrosoftAdsSkip(conv.id, "skipped_no_msclkid", {
      reason: conv.click
        ? "O clique não contém msclkid real. Active auto-tagging Microsoft Ads (MSCLKID) na conta."
        : "Conversão sem clique associado e sem msclkid no metadata — sem ID para upload.",
    });
    return;
  }

  const flat = convMeta;
  const orderId = conv.externalOrderId?.trim() || pickOrderIdFromPayload(flat) || conv.id;
  const amount = conv.amount != null ? Number(conv.amount) : 0;
  const currency = (conv.currency || "USD").toUpperCase().slice(0, 3);
  const clickAt = conv.click?.createdAt;
  const conversionDateTime =
    clickAt && clickAt.getTime() > conv.createdAt.getTime()
      ? new Date(clickAt.getTime() + 1000)
      : conv.createdAt;

  const payloadLog = {
    conversion_id: conv.id,
    click_id: conv.clickId,
    account_id: accountId,
    customer_id: customerId,
    order_id: orderId,
    msclkid,
    value: amount,
    currency,
    conversion_name: conversionName,
    requested_at: new Date().toISOString(),
  };

  await systemPrisma.postbackLog.create({
    data: {
      userId: user.id,
      presellPageId: conv.presellId,
      platform: "microsoft_ads_offline_upload",
      status: "pending",
      message: "request",
      payload: payloadLog as Prisma.InputJsonValue,
    },
  });

  const result = await uploadOfflineConversionToMicrosoftAds(creds, {
    accountId,
    customerId,
    conversionName,
    msclkid,
    conversionDateTime,
    conversionValue: amount,
    currencyCode: currency,
  });

  if (result.ok) {
    await systemPrisma.conversion.update({
      where: { id: conv.id },
      data: {
        microsoftAdsSync: "sent",
        microsoftAdsSyncedAt: new Date(),
        microsoftAdsSyncDetail: { ok: true, response: result.raw } as Prisma.InputJsonValue,
      },
    });
    await systemPrisma.postbackLog.create({
      data: {
        userId: user.id,
        presellPageId: conv.presellId,
        platform: "microsoft_ads_offline_upload",
        status: "success",
        message: "Microsoft Ads offline upload OK",
        payload: { ...payloadLog, response: result.raw } as Prisma.InputJsonValue,
      },
    });
  } else {
    await systemPrisma.conversion.update({
      where: { id: conv.id },
      data: {
        microsoftAdsSync: "failed",
        microsoftAdsSyncedAt: new Date(),
        microsoftAdsSyncDetail: {
          ok: false,
          error: result.error,
          raw: result.raw,
        } as Prisma.InputJsonValue,
      },
    });
    await systemPrisma.postbackLog.create({
      data: {
        userId: user.id,
        presellPageId: conv.presellId,
        platform: "microsoft_ads_offline_upload",
        status: "error",
        message: result.error.slice(0, 500),
        payload: { ...payloadLog, error: result.error, raw: result.raw } as Prisma.InputJsonValue,
      },
    });
  }
}

/** Postback directo Microsoft: já tem msclkid no corpo. */
export async function syncDirectMsclkidConversionToMicrosoftAds(input: {
  userId: string;
  presellPageId: string;
  msclkid: string;
  conversionValue: number;
  currencyCode: string;
  orderId: string;
  conversionDateTime: Date;
  conversionName?: string | null;
}): Promise<{ attempted: boolean; ok: boolean; error?: string }> {
  const user = await systemPrisma.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      microsoftAdsEnabled: true,
      microsoftAdsAccountId: true,
      microsoftAdsCustomerId: true,
      microsoftAdsConversionName: true,
      microsoftAdsRefreshToken: true,
    },
  });
  if (!user || !isMicrosoftAdsUploadReadyForUser(user)) {
    return { attempted: false, ok: false, error: "microsoft_ads_not_ready" };
  }
  const creds = buildMicrosoftAdsCredentialsForUser(user)!;
  const accountId = onlyDigits(user.microsoftAdsAccountId)!;
  const customerId = onlyDigits(user.microsoftAdsCustomerId)!;
  const conversionName =
    (input.conversionName || "").trim() || user.microsoftAdsConversionName!.trim();

  const result = await uploadOfflineConversionToMicrosoftAds(creds, {
    accountId,
    customerId,
    conversionName,
    msclkid: input.msclkid,
    conversionDateTime: input.conversionDateTime,
    conversionValue: input.conversionValue,
    currencyCode: input.currencyCode,
  });
  return { attempted: true, ok: result.ok, error: result.ok ? undefined : result.error };
}
