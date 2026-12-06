import { GoogleAdsApi, ResourceNames, enums, services } from "google-ads-api";
import type { User } from "@prisma/client";
import { Prisma } from "@prisma/client";
import { systemPrisma } from "../../lib/prisma";
import { pickOrderIdFromPayload } from "../../lib/affiliatePostbackParsers";
import { stringFieldsFromJson } from "../../lib/clickEventContext";
import { decryptSecretField } from "../../lib/fieldEncryption";
import { notifyUserConversionSyncFailure } from "../../lib/syncFailureAlerts";
import {
  GOOGLE_ADS_REPORTING_PLATFORM_NOT_READY,
  GOOGLE_ADS_REPORTING_USER_CUSTOMER_ID_REQUIRED,
  GOOGLE_ADS_REPORTING_USER_OAUTH_REQUIRED,
  googleAdsErrorText,
  humanizeGoogleAdsApiError,
  plainGoogleAdsError,
} from "./googleAdsApiErrors";
import { onlyDigits } from "../../lib/stringPrimitives";
import {
  assembleVisibleGoogleAdsAccounts,
  clientAccountFromCustomerClientRow,
  resolveMccCustomerSelection,
  savedCustomerBelongsToAuthorization,
  type ProbedAdsKind,
  type VisibleGoogleAdsAccount,
} from "./googleAdsMccSelection";

const DIGITS_ONLY = /^\d+$/;

function safeSerializeGoogleAdsResponse(response: unknown): unknown {
  try {
    return JSON.parse(
      JSON.stringify(response, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
    );
  } catch {
    return { note: "unserializable_response" };
  }
}

/** Formato esperado pela API: `yyyy-MM-dd HH:mm:ss±HH:mm` */
export function formatGoogleAdsConversionDateTime(d: Date): string {
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mi = String(d.getUTCMinutes()).padStart(2, "0");
  const ss = String(d.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}+00:00`;
}

export type GoogleAdsApiCredentials = {
  developerToken: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  loginCustomerId?: string;
};

export type GoogleAdsClientEnv = Pick<GoogleAdsApiCredentials, "developerToken" | "clientId" | "clientSecret" | "loginCustomerId">;

/** Cliente OAuth do projecto Cloud. Developer token opcional (sunset set/2026). Refresh token pode vir do utilizador. */
export function getGoogleAdsApiClientConfigFromEnv(): GoogleAdsClientEnv | null {
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN?.trim() ?? "";
  /** Preferir GOOGLE_ADS_*; CLIENT_ID / CLIENT_SECRET são fallback para deploys onde só o par OAuth foi colocado com nomes curtos. */
  const clientId =
    process.env.GOOGLE_ADS_CLIENT_ID?.trim() || process.env.CLIENT_ID?.trim();
  const clientSecret =
    process.env.GOOGLE_ADS_CLIENT_SECRET?.trim() || process.env.CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  /** MCC nunca vem do env — só `User.googleAdsLoginCustomerId` (solo = omitir). */
  return { developerToken, clientId, clientSecret, loginCustomerId: undefined };
}

export function buildGoogleAdsCredentialsForUser(user: Pick<User, "googleAdsRefreshToken">): GoogleAdsApiCredentials | null {
  const base = getGoogleAdsApiClientConfigFromEnv();
  const refresh = resolveUserGoogleAdsRefreshToken(user);
  if (!base || !refresh) return null;
  return {
    developerToken: base.developerToken,
    clientId: base.clientId,
    clientSecret: base.clientSecret,
    refreshToken: refresh,
    loginCustomerId: undefined,
  };
}

/**
 * Refresh token do utilizador (Integrações). Sem fallback ao env do servidor —
 * esse fallback ligava contas SaaS à conta Google do host e inventava inventário.
 * Scripts/ops que precisem do env leem `GOOGLE_ADS_REFRESH_TOKEN` directamente.
 */
export function resolveUserGoogleAdsRefreshToken(user: Pick<User, "googleAdsRefreshToken">): string | null {
  const raw = user.googleAdsRefreshToken?.trim();
  const fromUser = raw ? decryptSecretField(raw) : null;
  return fromUser?.trim() || null;
}

export type GoogleAdsUserSettings = Pick<
  User,
  | "googleAdsEnabled"
  | "googleAdsCustomerId"
  | "googleAdsConversionActionId"
  | "googleAdsLoginCustomerId"
  | "googleAdsRefreshToken"
>;

/** True quando o envio server-side para o Google Ads pode ser tentado (env + utilizador). */
export function isGoogleAdsClickUploadReadyForUser(user: GoogleAdsUserSettings): boolean {
  if (!user.googleAdsEnabled) return false;
  if (!getGoogleAdsApiClientConfigFromEnv()) return false;
  if (!resolveUserGoogleAdsRefreshToken(user)) return false;
  const cid = onlyDigits(user.googleAdsCustomerId);
  if (!cid || !DIGITS_ONLY.test(cid)) return false;
  if (!user.googleAdsConversionActionId?.trim()) return false;
  return true;
}

/** GAQL: datas como YYYYMMDD (UTC alinhado ao intervalo do dashboard). */
export function formatGaqlDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

/** Código estável para o cliente distinguir plataforma vs. passos do utilizador (evita mensagens genéricas). */
export type GoogleAdsReportingUnavailableCode =
  | "google_ads_platform_not_configured"
  | "google_ads_oauth_required"
  | "google_ads_customer_id_required";

/**
 * Porque os relatórios GAQL / métricas de conta não estão disponíveis, com mensagem adequada ao público.
 * `null` quando pode pedir-se dados à API.
 */
export function getGoogleAdsReportingUnavailability(user: GoogleAdsUserSettings): {
  message: string;
  code: GoogleAdsReportingUnavailableCode;
} | null {
  if (!getGoogleAdsApiClientConfigFromEnv()) {
    return { message: GOOGLE_ADS_REPORTING_PLATFORM_NOT_READY, code: "google_ads_platform_not_configured" };
  }
  if (!resolveUserGoogleAdsRefreshToken(user)) {
    return { message: GOOGLE_ADS_REPORTING_USER_OAUTH_REQUIRED, code: "google_ads_oauth_required" };
  }
  const cid = onlyDigits(user.googleAdsCustomerId);
  if (!cid || !DIGITS_ONLY.test(cid)) {
    return { message: GOOGLE_ADS_REPORTING_USER_CUSTOMER_ID_REQUIRED, code: "google_ads_customer_id_required" };
  }
  return null;
}

/**
 * Métricas da conta (relatórios) — não exige `googleAdsEnabled` nem ação de conversão;
 * só customer ID + OAuth + credenciais API no servidor.
 */
export function isGoogleAdsMetricsReadyForUser(user: GoogleAdsUserSettings): boolean {
  return getGoogleAdsReportingUnavailability(user) === null;
}

export type GoogleAdsAccountMetrics = {
  impressions: number;
  clicks: number;
  conversions: number;
  /** Valores monetários nesta conta usam sempre `currency_code` (moeda da conta Google Ads — USD, EUR, BRL…). */
  cost_micros: number;
  /** ISO 4217, ex. USD ou BRL — vem da API (Google pode não disponibilizar em casos extremos). */
  currency_code: string | null;
};

export async function fetchGoogleAdsAccountMetrics(input: {
  user: GoogleAdsUserSettings;
  from: Date;
  to: Date;
}): Promise<{ ok: true; metrics: GoogleAdsAccountMetrics } | { ok: false; error: string }> {
  const block = getGoogleAdsReportingUnavailability(input.user);
  if (block) {
    return { ok: false, error: block.message };
  }
  const creds = buildGoogleAdsCredentialsForUser(input.user);
  if (!creds) {
    return {
      ok: false,
      error:
        "A ligação ao Google Ads ainda não está disponível. Contacte o suporte.",
    };
  }

  const customerId = onlyDigits(input.user.googleAdsCustomerId)!;
  const login = onlyDigits(input.user.googleAdsLoginCustomerId);

  const fromStr = formatGaqlDate(input.from);
  const toStr = formatGaqlDate(input.to);

  const client = new GoogleAdsApi({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    developer_token: creds.developerToken,
  });

  const customer = client.Customer({
    customer_id: customerId,
    refresh_token: creds.refreshToken,
    ...(login ? { login_customer_id: login } : {}),
  });

  const gaqlMetrics = `
    SELECT
      segments.date,
      metrics.impressions,
      metrics.clicks,
      metrics.conversions,
      metrics.cost_micros
    FROM customer
    WHERE segments.date BETWEEN '${fromStr}' AND '${toStr}'
  `;
  /** Moeda de faturação da conta (custos sempre nesta-divisa). */
  const gaqlCurrency = `SELECT customer.currency_code FROM customer LIMIT 1`;

  try {
    const [rows, currencyRows] = await Promise.all([customer.query(gaqlMetrics), customer.query(gaqlCurrency)]);
    let impressions = 0;
    let clicks = 0;
    let conversions = 0;
    let cost_micros = 0;
    const list = Array.isArray(rows) ? rows : [];
    for (const row of list) {
      const m = row.metrics as
        | { impressions?: unknown; clicks?: unknown; conversions?: unknown; cost_micros?: unknown }
        | undefined;
      if (!m) continue;
      impressions += Number(m.impressions ?? 0);
      clicks += Number(m.clicks ?? 0);
      conversions += Number(m.conversions ?? 0);
      cost_micros += Number(m.cost_micros ?? 0);
    }

    let currency_code: string | null = null;
    const crList = Array.isArray(currencyRows) ? currencyRows : [];
    const first = crList[0] as Record<string, unknown> | undefined;
    if (first) {
      const cust = first.customer as { currency_code?: unknown; currencyCode?: unknown } | undefined;
      const raw = cust?.currency_code ?? cust?.currencyCode;
      if (typeof raw === "string") {
        const t = raw.trim().toUpperCase();
        currency_code = /^[A-Z]{3}$/.test(t) ? t : null;
      }
    }

    return {
      ok: true,
      metrics: { impressions, clicks, conversions, cost_micros, currency_code },
    };
  } catch (e) {
    return { ok: false, error: googleAdsErrorText(e) };
  }
}

/**
 * Pós-processamento de `POST /track/postback/google-ads`: já tem gclid no corpo, envia à API sem linha em `conversions`.
 */
export async function syncDirectGclidConversionToGoogleAds(input: {
  userId: string;
  presellPageId: string;
  gclid: string;
  conversionValue: number;
  currencyCode: string;
  orderId: string;
  conversionDateTime: Date;
}): Promise<{ attempted: boolean; ok: boolean; error?: string }> {
  const user = await systemPrisma.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      googleAdsEnabled: true,
      googleAdsCustomerId: true,
      googleAdsConversionActionId: true,
      googleAdsLoginCustomerId: true,
      googleAdsRefreshToken: true,
    },
  });
  if (!user || !isGoogleAdsClickUploadReadyForUser(user)) {
    return { attempted: false, ok: false, error: "google_ads_not_ready" };
  }

  const customerId = onlyDigits(user.googleAdsCustomerId)!;
  const actionId = user.googleAdsConversionActionId!.trim();
  const creds = buildGoogleAdsCredentialsForUser(user)!;
  const loginCustomerId = onlyDigits(user.googleAdsLoginCustomerId);

  const payloadLog = {
    source: "google_ads_postback",
    presell_page_id: input.presellPageId,
    gclid: input.gclid,
    order_id: input.orderId,
    value: input.conversionValue,
    currency: input.currencyCode,
    requested_at: new Date().toISOString(),
  };

  await systemPrisma.postbackLog.create({
    data: {
      userId: user.id,
      presellPageId: input.presellPageId,
      platform: "google_ads_offline_upload_direct",
      status: "pending",
      message: "request",
      payload: payloadLog as Prisma.InputJsonValue,
    },
  });

  const result = await uploadClickConversionToGoogleAds(creds, {
    customerId,
    conversionActionId: actionId,
    loginCustomerId,
    gclid: input.gclid,
    conversionDateTime: input.conversionDateTime,
    conversionValue: input.conversionValue,
    currencyCode: input.currencyCode,
    orderId: input.orderId,
  });

  if (result.ok) {
    await systemPrisma.postbackLog.create({
      data: {
        userId: user.id,
        presellPageId: input.presellPageId,
        platform: "google_ads_offline_upload_direct",
        status: "success",
        message: "Google Ads upload OK (postback direto)",
        payload: { ...payloadLog, response: result.raw } as Prisma.InputJsonValue,
      },
    });
    return { attempted: true, ok: true };
  }
  await systemPrisma.postbackLog.create({
    data: {
      userId: user.id,
      presellPageId: input.presellPageId,
      platform: "google_ads_offline_upload_direct",
      status: "error",
      message: result.error.slice(0, 500),
      payload: { ...payloadLog, error: result.error, raw: result.raw } as Prisma.InputJsonValue,
    },
  });
  return { attempted: true, ok: false, error: result.error };
}

export type UploadClickConversionParams = {
  customerId: string;
  conversionActionId: string;
  loginCustomerId?: string | null;
  gclid?: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
  conversionDateTime: Date;
  conversionValue: number;
  currencyCode: string;
  orderId: string;
};

export type UploadClickConversionResult =
  | { ok: true; raw: unknown }
  | { ok: false; error: string; raw?: unknown };

async function exchangeGoogleAdsRefreshToken(creds: GoogleAdsApiCredentials): Promise<
  { ok: true; accessToken: string } | { ok: false; error: string }
> {
  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        refresh_token: creds.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const json = (await res.json()) as { access_token?: string; error?: string; error_description?: string };
    if (!res.ok || !json.access_token) {
      return {
        ok: false,
        error: json.error_description || json.error || `oauth_token_${res.status}`,
      };
    }
    return { ok: true, accessToken: json.access_token };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Data Manager API (events:ingest) — caminho oficial para conversões offline desde Jun 2026.
 * UploadClickConversions ficou limitado a tokens já allowlisted.
 */
async function uploadClickConversionViaDataManager(
  creds: GoogleAdsApiCredentials,
  params: UploadClickConversionParams & { customerId: string; actionId: string; login: string | null },
): Promise<UploadClickConversionResult> {
  const token = await exchangeGoogleAdsRefreshToken(creds);
  if (!token.ok) return { ok: false, error: `oauth: ${token.error}` };

  const destination: Record<string, unknown> = {
    operatingAccount: { accountType: "GOOGLE_ADS", accountId: params.customerId },
    productDestinationId: params.actionId,
  };
  if (params.login) {
    destination.loginAccount = { accountType: "GOOGLE_ADS", accountId: params.login };
  }

  const adIdentifiers = pickGoogleClickIdentifier(params);

  const eventTimestamp = params.conversionDateTime.toISOString().replace(/\.\d{3}Z$/, "Z");
  const body = {
    destinations: [destination],
    events: [
      {
        adIdentifiers,
        eventTimestamp,
        conversionValue: Number(params.conversionValue) || 0,
        currency: params.currencyCode.toUpperCase().slice(0, 3),
        transactionId: params.orderId.slice(0, 200),
        eventSource: "WEB",
      },
    ],
  };

  try {
    const res = await fetch("https://datamanager.googleapis.com/v1/events:ingest", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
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
      const err = errObj?.error;
      const msg =
        err && typeof err === "object" && typeof (err as { message?: unknown }).message === "string"
          ? String((err as { message: string }).message)
          : typeof errObj?.message === "string"
            ? errObj.message
            : rawText.slice(0, 2000) || `datamanager_http_${res.status}`;
      return { ok: false, error: msg.slice(0, 2000), raw };
    }
    return { ok: true, raw };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** O Google rejeita uploads com mais de um identificador: gclid tem prioridade, depois gbraid, depois wbraid. */
export function pickGoogleClickIdentifier(ids: {
  gclid?: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
}): { gclid: string } | { gbraid: string } | { wbraid: string } | Record<string, never> {
  const gclid = ids.gclid?.trim();
  if (gclid) return { gclid };
  const gbraid = ids.gbraid?.trim();
  if (gbraid) return { gbraid };
  const wbraid = ids.wbraid?.trim();
  if (wbraid) return { wbraid };
  return {};
}

/** Legacy ConversionUploadService — só para tokens ainda allowlisted. */
async function uploadClickConversionViaLegacyAdsApi(
  creds: GoogleAdsApiCredentials,
  params: UploadClickConversionParams & { customerId: string; actionId: string; login: string | null },
): Promise<UploadClickConversionResult> {
  const client = new GoogleAdsApi({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    developer_token: creds.developerToken,
  });
  const customer = client.Customer({
    customer_id: params.customerId,
    refresh_token: creds.refreshToken,
    ...(params.login ? { login_customer_id: params.login } : {}),
  });

  const conversion_action = ResourceNames.conversionAction(params.customerId, params.actionId);
  const conversion_date_time = formatGoogleAdsConversionDateTime(params.conversionDateTime);
  const clickConv: Record<string, unknown> = {
    conversion_action,
    conversion_date_time,
    conversion_value: params.conversionValue,
    currency_code: params.currencyCode.toUpperCase().slice(0, 3),
    order_id: params.orderId.slice(0, 200),
    ...pickGoogleClickIdentifier(params),
  };

  const request = new services.UploadClickConversionsRequest({
    customer_id: params.customerId,
    partial_failure: true,
    conversions: [clickConv],
  });

  try {
    const response = await customer.conversionUploads.uploadClickConversions(request);
    const serial = safeSerializeGoogleAdsResponse(response);
    const partial = response.partial_failure_error as { message?: string; details?: unknown[] } | null | undefined;
    if (partial && (partial.message || (partial.details && partial.details.length))) {
      const msg = partial.message || JSON.stringify(partial.details?.[0] ?? partial);
      return { ok: false, error: msg.slice(0, 2000), raw: serial };
    }
    return { ok: true, raw: serial };
  } catch (e) {
    return { ok: false, error: googleAdsErrorText(e), raw: e };
  }
}

/**
 * Envia conversão offline (clique) → Google Ads.
 * Preferência: Data Manager API; fallback: UploadClickConversions (tokens allowlisted).
 */
export async function uploadClickConversionToGoogleAds(
  creds: GoogleAdsApiCredentials,
  params: UploadClickConversionParams,
): Promise<UploadClickConversionResult> {
  const customerId = onlyDigits(params.customerId);
  const actionId = params.conversionActionId.replace(/\D/g, "");
  const login = onlyDigits(params.loginCustomerId ?? undefined);

  if (!customerId || !DIGITS_ONLY.test(customerId)) {
    return { ok: false, error: "google_ads_customer_id inválido" };
  }
  if (!actionId) {
    return { ok: false, error: "google_ads_conversion_action_id inválido" };
  }

  const hasClickId = Boolean(
    params.gclid?.trim() || params.gbraid?.trim() || params.wbraid?.trim(),
  );
  if (!hasClickId) {
    return { ok: false, error: "Sem gclid/gbraid/wbraid" };
  }

  const normalized = { ...params, customerId, actionId, login: login ?? null };
  const viaDm = await uploadClickConversionViaDataManager(creds, normalized);
  if (viaDm.ok) return viaDm;

  const dmErr = viaDm.error.toLowerCase();
  const needsLegacy =
    dmErr.includes("not allowlisted") ||
    dmErr.includes("uploadclickconversions") ||
    dmErr.includes("insufficient") ||
    dmErr.includes("access_denied") ||
    dmErr.includes("datamanager") ||
    dmErr.includes("permission") ||
    dmErr.includes("scope");

  // Tokens antigos (só adwords) ou DM indisponível → tenta legacy; se ambos falham, devolve o erro DM (mais actual).
  if (needsLegacy) {
    const viaLegacy = await uploadClickConversionViaLegacyAdsApi(creds, normalized);
    if (viaLegacy.ok) return viaLegacy;
    // Preferir mensagem DM se legacy também bloqueou por allowlist.
    const legErr = viaLegacy.error.toLowerCase();
    if (legErr.includes("data manager") || legErr.includes("allowlisted") || legErr.includes("existing users")) {
      return {
        ok: false,
        error: `${viaDm.error} | Religue Google Ads na Clickora para conceder o scope datamanager.`,
        raw: { data_manager: viaDm.raw, legacy: viaLegacy.raw },
      };
    }
    return {
      ok: false,
      error: `data_manager: ${viaDm.error} | legacy: ${viaLegacy.error}`,
      raw: { data_manager: viaDm.raw, legacy: viaLegacy.raw },
    };
  }

  return viaDm;
}

/**
 * Após criar `Conversion` aprovada no webhook de afiliados: envia para o Google Ads se configurado.
 * Idempotente se `googleAdsSync === sent`.
 */
export async function syncConversionToGoogleAds(conversionId: string): Promise<void> {
  const conv = await systemPrisma.conversion.findUnique({
    where: { id: conversionId },
    include: {
      click: true,
      user: true,
      presell: true,
    },
  });

  if (!conv || conv.status !== "approved") return;
  if (conv.googleAdsSync === "sent") return;
  if (!conv.click) {
    await markGoogleAdsSkip(conv.id, "skipped_no_gclid", {
      reason: "Conversão sem clique associado (não atribuída) — sem gclid/gbraid/wbraid para upload.",
    });
    return;
  }

  const user = conv.user;
  if (!user.googleAdsEnabled) {
    await markGoogleAdsSkip(conv.id, "skipped_disabled", {
      reason: "A integração Google Ads (upload por clique) está desactivada na conta.",
    });
    return;
  }

  const customerId = onlyDigits(user.googleAdsCustomerId);
  const actionId = user.googleAdsConversionActionId?.trim();
  if (!customerId || !actionId) {
    await markGoogleAdsSkip(conv.id, "skipped_no_config", {
      reason: "Indique o número da conta Google Ads em Integrações → Google Ads.",
    });
    return;
  }

  const creds = buildGoogleAdsCredentialsForUser(user);
  if (!creds) {
    await markGoogleAdsSkip(conv.id, "skipped_no_config", {
      reason:
        "A ligação ao Google Ads ainda não está disponível. Contacte o suporte.",
    });
    return;
  }

  const meta = (conv.click.metadata || {}) as Record<string, unknown>;
  const gclid = typeof meta.gclid === "string" ? meta.gclid : null;
  const gbraid = typeof meta.gbraid === "string" ? meta.gbraid : null;
  const wbraid = typeof meta.wbraid === "string" ? meta.wbraid : null;

  if (!gclid?.trim() && !gbraid?.trim() && !wbraid?.trim()) {
    await markGoogleAdsSkip(conv.id, "skipped_no_gclid", {
      reason:
        "O clique não contém gclid, gbraid nem wbraid. Active a etiquetagem automática e as campanhas com rastreio de cliques de pesquisa.",
    });
    return;
  }

  const flat = stringFieldsFromJson(conv.metadata);
  const orderId = conv.externalOrderId?.trim() || pickOrderIdFromPayload(flat) || conv.id;
  const amount = conv.amount != null ? Number(conv.amount) : 0;
  const currency = (conv.currency || "USD").toUpperCase().slice(0, 3);

  const loginCustomerId = onlyDigits(user.googleAdsLoginCustomerId);

  const payloadLog = {
    conversion_id: conv.id,
    click_id: conv.clickId,
    customer_id: customerId,
    order_id: orderId,
    gclid: gclid || null,
    gbraid: gbraid || null,
    wbraid: wbraid || null,
    value: amount,
    currency,
    requested_at: new Date().toISOString(),
  };

  await systemPrisma.postbackLog.create({
    data: {
      userId: user.id,
      presellPageId: conv.presellId,
      platform: "google_ads_offline_upload",
      status: "pending",
      message: "request",
      payload: payloadLog as Prisma.InputJsonValue,
    },
  });

  // Google exige conversion_date_time ≥ instante do clique; venda atrasada no postback
  // usa createdAt da conversão, nunca antes do clique.
  const conversionDateTime =
    conv.click.createdAt.getTime() > conv.createdAt.getTime()
      ? new Date(conv.click.createdAt.getTime() + 1000)
      : conv.createdAt;

  const result = await uploadClickConversionToGoogleAds(creds, {
    customerId,
    conversionActionId: actionId,
    loginCustomerId,
    gclid,
    gbraid,
    wbraid,
    conversionDateTime,
    conversionValue: amount,
    currencyCode: currency,
    orderId,
  });

  if (result.ok) {
    await systemPrisma.conversion.update({
      where: { id: conv.id },
      data: {
        googleAdsSync: "sent",
        googleAdsSyncedAt: new Date(),
        googleAdsSyncDetail: { ok: true, response: result.raw } as Prisma.InputJsonValue,
      },
    });
    await systemPrisma.postbackLog.create({
      data: {
        userId: user.id,
        presellPageId: conv.presellId,
        platform: "google_ads_offline_upload",
        status: "success",
        message: "Google Ads upload OK",
        payload: { ...payloadLog, response: result.raw } as Prisma.InputJsonValue,
      },
    });
  } else {
    await systemPrisma.conversion.update({
      where: { id: conv.id },
      data: {
        googleAdsSync: "failed",
        googleAdsSyncedAt: new Date(),
        googleAdsSyncDetail: { ok: false, error: result.error, raw: result.raw } as Prisma.InputJsonValue,
      },
    });
    await systemPrisma.postbackLog.create({
      data: {
        userId: user.id,
        presellPageId: conv.presellId,
        platform: "google_ads_offline_upload",
        status: "error",
        message: result.error.slice(0, 500),
        payload: { ...payloadLog, error: result.error, raw: result.raw } as Prisma.InputJsonValue,
      },
    });
    notifyUserConversionSyncFailure(user.id, {
      platform: "google_ads",
      conversionId: conv.id,
      error: result.error,
    });
    // Propaga para a fila persistente reintentar (antes o job marcava «sent» sem retry).
    throw new Error(`google_ads_upload_failed: ${result.error.slice(0, 300)}`);
  }
}

export type UploadConversionRestatementParams = {
  customerId: string;
  conversionActionId: string;
  loginCustomerId?: string | null;
  orderId: string;
  adjustmentDateTime: Date;
  restatedValue: number;
  currencyCode: string;
  gclid?: string | null;
  originalConversionDateTime?: Date | null;
};

/**
 * RESTATEMENT — corrige o valor de uma conversão já enviada (ex.: comissão parcial / ajuste de rede).
 */
export async function uploadConversionRestatementToGoogleAds(
  creds: GoogleAdsApiCredentials,
  params: UploadConversionRestatementParams,
): Promise<UploadClickConversionResult> {
  const customerId = onlyDigits(params.customerId);
  const actionId = params.conversionActionId.replace(/\D/g, "");
  const login = onlyDigits(params.loginCustomerId ?? undefined);
  const orderId = params.orderId.trim().slice(0, 200);

  if (!customerId || !DIGITS_ONLY.test(customerId)) {
    return { ok: false, error: "google_ads_customer_id inválido" };
  }
  if (!actionId) {
    return { ok: false, error: "google_ads_conversion_action_id inválido" };
  }
  if (!orderId) {
    return { ok: false, error: "order_id em falta para restatement" };
  }

  const client = new GoogleAdsApi({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    developer_token: creds.developerToken,
  });

  const customer = client.Customer({
    customer_id: customerId,
    refresh_token: creds.refreshToken,
    ...(login ? { login_customer_id: login } : {}),
  });

  const conversion_action = ResourceNames.conversionAction(customerId, actionId);
  const adjustment: Record<string, unknown> = {
    adjustment_type: enums.ConversionAdjustmentType.RESTATEMENT,
    conversion_action,
    adjustment_date_time: formatGoogleAdsConversionDateTime(params.adjustmentDateTime),
    order_id: orderId,
    restatement_value: {
      adjusted_value: params.restatedValue,
      currency_code: params.currencyCode.toUpperCase().slice(0, 3),
    },
  };
  if (params.gclid?.trim() && params.originalConversionDateTime) {
    adjustment.gclid_date_time_pair = {
      gclid: params.gclid.trim(),
      conversion_date_time: formatGoogleAdsConversionDateTime(params.originalConversionDateTime),
    };
  }

  const request = new services.UploadConversionAdjustmentsRequest({
    customer_id: customerId,
    partial_failure: true,
    conversion_adjustments: [adjustment],
  });

  try {
    const response = await customer.conversionAdjustmentUploads.uploadConversionAdjustments(request);
    const serial = safeSerializeGoogleAdsResponse(response);
    const partial = response.partial_failure_error as { message?: string; details?: unknown[] } | null | undefined;
    if (partial && (partial.message || (partial.details && partial.details.length))) {
      const msg = partial.message || JSON.stringify(partial.details?.[0] ?? partial);
      return { ok: false, error: msg.slice(0, 2000), raw: serial };
    }
    return { ok: true, raw: serial };
  } catch (e) {
    const msg = plainGoogleAdsError(e);
    return { ok: false, error: msg, raw: e };
  }
}

/**
 * Após alterar o valor de uma Conversion já enviada ao Google: RESTATEMENT.
 */
export async function restateConversionToGoogleAds(conversionId: string): Promise<void> {
  const conv = await systemPrisma.conversion.findUnique({
    where: { id: conversionId },
    include: { click: true, user: true },
  });
  if (!conv || conv.status !== "approved") return;
  if (conv.googleAdsSync !== "sent" && conv.googleAdsSync !== "restated") return;

  const user = conv.user;
  if (!user.googleAdsEnabled) return;
  const customerId = onlyDigits(user.googleAdsCustomerId);
  const actionId = user.googleAdsConversionActionId?.trim();
  if (!customerId || !actionId) return;
  const creds = buildGoogleAdsCredentialsForUser(user);
  if (!creds) return;

  const flat = stringFieldsFromJson(conv.metadata);
  const orderId = conv.externalOrderId?.trim() || pickOrderIdFromPayload(flat) || conv.id;
  const meta = (conv.click?.metadata || {}) as Record<string, unknown>;
  const gclid = typeof meta.gclid === "string" ? meta.gclid : null;
  const amount = conv.amount != null ? Number(conv.amount) : 0;
  const currency = (conv.currency || "USD").toUpperCase().slice(0, 3);
  const loginCustomerId = onlyDigits(user.googleAdsLoginCustomerId);
  const detail = (conv.googleAdsSyncDetail || {}) as Record<string, unknown>;

  const result = await uploadConversionRestatementToGoogleAds(creds, {
    customerId,
    conversionActionId: actionId,
    loginCustomerId,
    orderId,
    adjustmentDateTime: new Date(),
    restatedValue: amount,
    currencyCode: currency,
    gclid,
    originalConversionDateTime: conv.createdAt,
  });

  await systemPrisma.conversion.update({
    where: { id: conv.id },
    data: {
      googleAdsSync: result.ok ? "restated" : conv.googleAdsSync,
      googleAdsSyncedAt: new Date(),
      googleAdsSyncDetail: {
        ...detail,
        restatement: result.ok ? "sent" : "failed",
        restatement_error: result.ok ? undefined : result.error,
        restatement_raw: result.raw,
        restated_value: amount,
      } as Prisma.InputJsonValue,
    },
  });

  await systemPrisma.postbackLog.create({
    data: {
      userId: user.id,
      presellPageId: conv.presellId,
      platform: "google_ads_conversion_restatement",
      status: result.ok ? "success" : "error",
      message: result.ok ? "Google Ads RESTATEMENT OK" : (result.error || "fail").slice(0, 500),
      payload: {
        conversion_id: conv.id,
        order_id: orderId,
        value: amount,
        ok: result.ok,
      } as Prisma.InputJsonValue,
    },
  });
  if (!result.ok) throw new Error(`google_ads_restatement_failed: ${(result.error || "fail").slice(0, 300)}`);
}

async function markGoogleAdsSkip(
  conversionId: string,
  code: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await systemPrisma.conversion.update({
    where: { id: conversionId },
    data: {
      googleAdsSync: code,
      googleAdsSyncedAt: new Date(),
      googleAdsSyncDetail: detail as Prisma.InputJsonValue,
    },
  });
}

export type UploadConversionRetractionParams = {
  customerId: string;
  conversionActionId: string;
  loginCustomerId?: string | null;
  orderId: string;
  adjustmentDateTime: Date;
  /** Fallback se a API exigir gclid + data da conversão original. */
  gclid?: string | null;
  originalConversionDateTime?: Date | null;
};

/**
 * RETRACTION no Google Ads (refund/chargeback) — remove a conversão offline correspondente ao order_id.
 */
export async function uploadConversionRetractionToGoogleAds(
  creds: GoogleAdsApiCredentials,
  params: UploadConversionRetractionParams,
): Promise<UploadClickConversionResult> {
  const customerId = onlyDigits(params.customerId);
  const actionId = params.conversionActionId.replace(/\D/g, "");
  const login = onlyDigits(params.loginCustomerId ?? undefined);
  const orderId = params.orderId.trim().slice(0, 200);

  if (!customerId || !DIGITS_ONLY.test(customerId)) {
    return { ok: false, error: "google_ads_customer_id inválido" };
  }
  if (!actionId) {
    return { ok: false, error: "google_ads_conversion_action_id inválido" };
  }
  if (!orderId) {
    return { ok: false, error: "order_id em falta para retraction" };
  }

  const client = new GoogleAdsApi({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    developer_token: creds.developerToken,
  });

  const customer = client.Customer({
    customer_id: customerId,
    refresh_token: creds.refreshToken,
    ...(login ? { login_customer_id: login } : {}),
  });

  const conversion_action = ResourceNames.conversionAction(customerId, actionId);
  const adjustment: Record<string, unknown> = {
    adjustment_type: enums.ConversionAdjustmentType.RETRACTION,
    conversion_action,
    adjustment_date_time: formatGoogleAdsConversionDateTime(params.adjustmentDateTime),
    order_id: orderId,
  };
  if (params.gclid?.trim() && params.originalConversionDateTime) {
    adjustment.gclid_date_time_pair = {
      gclid: params.gclid.trim(),
      conversion_date_time: formatGoogleAdsConversionDateTime(params.originalConversionDateTime),
    };
  }

  const request = new services.UploadConversionAdjustmentsRequest({
    customer_id: customerId,
    partial_failure: true,
    conversion_adjustments: [adjustment],
  });

  try {
    const response = await customer.conversionAdjustmentUploads.uploadConversionAdjustments(request);
    const serial = safeSerializeGoogleAdsResponse(response);
    const partial = response.partial_failure_error as { message?: string; details?: unknown[] } | null | undefined;
    if (partial && (partial.message || (partial.details && partial.details.length))) {
      const msg = partial.message || JSON.stringify(partial.details?.[0] ?? partial);
      return { ok: false, error: msg.slice(0, 2000), raw: serial };
    }
    return { ok: true, raw: serial };
  } catch (e) {
    const msg = plainGoogleAdsError(e);
    return { ok: false, error: msg, raw: e };
  }
}

/**
 * Após marcar Conversion como refunded: envia RETRACTION ao Google Ads se a venda tinha sido enviada.
 */
export async function retractConversionFromGoogleAds(conversionId: string): Promise<void> {
  const conv = await systemPrisma.conversion.findUnique({
    where: { id: conversionId },
    include: { click: true, user: true },
  });
  if (!conv || conv.status !== "refunded") return;

  const detail = (conv.googleAdsSyncDetail || {}) as Record<string, unknown>;
  if (detail.retraction === "sent" || conv.googleAdsSync === "retracted") return;

  const user = conv.user;
  if (!user.googleAdsEnabled) return;

  const customerId = onlyDigits(user.googleAdsCustomerId);
  const actionId = user.googleAdsConversionActionId?.trim();
  if (!customerId || !actionId) return;

  const creds = buildGoogleAdsCredentialsForUser(user);
  if (!creds) return;

  /** Só retracta se a conversão chegou a ser enviada (ou tenta sempre com order_id — Google ignora se não existir). */
  const countedAtGoogle = conv.googleAdsSync === "sent" || conv.googleAdsSync === "restated";
  if (!countedAtGoogle && conv.googleAdsSync !== "failed") {
    await systemPrisma.conversion.update({
      where: { id: conv.id },
      data: {
        googleAdsSyncDetail: {
          ...detail,
          retraction: "skipped_never_uploaded",
        } as Prisma.InputJsonValue,
      },
    });
    return;
  }

  const flat = stringFieldsFromJson(conv.metadata);
  const orderId = conv.externalOrderId?.trim() || pickOrderIdFromPayload(flat) || conv.id;
  const meta = (conv.click?.metadata || {}) as Record<string, unknown>;
  const gclid = typeof meta.gclid === "string" ? meta.gclid : null;
  const loginCustomerId = onlyDigits(user.googleAdsLoginCustomerId);

  const result = await uploadConversionRetractionToGoogleAds(creds, {
    customerId,
    conversionActionId: actionId,
    loginCustomerId,
    orderId,
    adjustmentDateTime: new Date(),
    gclid,
    originalConversionDateTime: conv.createdAt,
  });

  await systemPrisma.conversion.update({
    where: { id: conv.id },
    data: {
      googleAdsSync: result.ok ? "retracted" : conv.googleAdsSync,
      googleAdsSyncedAt: new Date(),
      googleAdsSyncDetail: {
        ...detail,
        retraction: result.ok ? "sent" : "failed",
        retraction_error: result.ok ? undefined : result.error,
        retraction_raw: result.raw,
      } as Prisma.InputJsonValue,
    },
  });

  await systemPrisma.postbackLog.create({
    data: {
      userId: user.id,
      presellPageId: conv.presellId,
      platform: "google_ads_conversion_retraction",
      status: result.ok ? "success" : "error",
      message: result.ok ? "Google Ads RETRACTION OK" : (result.error || "fail").slice(0, 500),
      payload: {
        conversion_id: conv.id,
        order_id: orderId,
        ok: result.ok,
      } as Prisma.InputJsonValue,
    },
  });
  /** Upload original falhado → nada a retractar no Google; só repete se a venda lá está contada. */
  if (!result.ok && countedAtGoogle) {
    throw new Error(`google_ads_retraction_failed: ${(result.error || "fail").slice(0, 300)}`);
  }
}

const CLICKORA_OFFLINE_ACTION_NAME = "Clickora Offline (GCLID)";

export type GoogleAdsBootstrapResult = {
  ok: boolean;
  customer_id: string | null;
  login_customer_id: string | null;
  conversion_action_id: string | null;
  conversion_action_created: boolean;
  enabled: boolean;
  can_upload: boolean;
  accounts_found: number;
  detail: string;
};

/**
 * Após OAuth: escolhe conta Ads, garante ação UPLOAD_CLICKS, activa importação automática.
 * Minimiza passos manuais no Google Ads UI.
 */
type AdsProbeClient = {
  Customer: (opts: { customer_id: string; refresh_token: string; login_customer_id?: string }) => {
    query: (gaql: string) => Promise<unknown>;
  };
};

type ProbedAdsAccount = { id: string; name: string; kind: "manager" | "direct" | "needs_manager" | "unknown" };

function managerLoginRequired(err: unknown): boolean {
  const text = plainGoogleAdsError(err).toLowerCase();
  return (
    text.includes("login-customer-id") ||
    text.includes("permission to access customer") ||
    text.includes("user doesn't have permission") ||
    text.includes("permission_denied")
  );
}

async function readCustomerProbe(
  client: AdsProbeClient,
  refreshToken: string,
  id: string,
  loginCustomerId?: string,
): Promise<{ name: string; manager: boolean }> {
  const customer = client.Customer({
    customer_id: id,
    refresh_token: refreshToken,
    ...(loginCustomerId ? { login_customer_id: loginCustomerId } : {}),
  });
  const rows = (await customer.query(`
    SELECT customer.id, customer.descriptive_name, customer.manager
    FROM customer
    LIMIT 1
  `)) as Array<{ customer?: { descriptive_name?: string; manager?: boolean } }>;
  const cust = rows?.[0]?.customer;
  return {
    name: cust?.descriptive_name?.trim() || id,
    manager: cust?.manager === true,
  };
}

async function probeGoogleAdsAccounts(
  client: AdsProbeClient,
  refreshToken: string,
  ids: string[],
): Promise<ProbedAdsAccount[]> {
  const accounts: ProbedAdsAccount[] = [];
  for (const id of ids) {
    try {
      const row = await readCustomerProbe(client, refreshToken, id);
      accounts.push({ id, name: row.name, kind: row.manager ? "manager" : "direct" });
    } catch (e) {
      if (!managerLoginRequired(e)) {
        accounts.push({ id, name: id, kind: "unknown" });
        continue;
      }
      try {
        // Uma MCC muitas vezes só responde se o login-customer-id for o próprio ID.
        const row = await readCustomerProbe(client, refreshToken, id, id);
        if (row.manager) {
          accounts.push({ id, name: row.name, kind: "manager" });
        } else {
          accounts.push({ id, name: row.name, kind: "needs_manager" });
        }
      } catch {
        accounts.push({ id, name: id, kind: "unknown" });
      }
    }
  }
  return accounts;
}

const CLIENT_LIST_QUERIES = [
  `SELECT
      customer_client.client_customer,
      customer_client.id,
      customer_client.descriptive_name,
      customer_client.manager,
      customer_client.level,
      customer_client.status
    FROM customer_client
    WHERE customer_client.level <= 1
    LIMIT 50`,
  `SELECT customer_client.client_customer, customer_client.manager
    FROM customer_client
    LIMIT 50`,
];

async function listEnabledClientAccounts(
  client: AdsProbeClient,
  refreshToken: string,
  managers: ProbedAdsAccount[],
): Promise<{ children: { id: string; name: string; managerId: string }[]; failed: boolean }> {
  const children: { id: string; name: string; managerId: string }[] = [];
  let failed = false;
  for (const manager of managers) {
    const mc = client.Customer({
      customer_id: manager.id,
      refresh_token: refreshToken,
      login_customer_id: manager.id,
    });
    let rows: unknown[] | null = null;
    let lastError: unknown = null;
    for (const gaql of CLIENT_LIST_QUERIES) {
      try {
        const listed = await mc.query(gaql);
        rows = Array.isArray(listed) ? listed : [];
        lastError = null;
        break;
      } catch (e) {
        lastError = e;
      }
    }
    if (!rows) {
      failed = true;
      console.warn("[bootstrapGoogleAdsAfterOAuth] customer_client", lastError);
      continue;
    }
    for (const row of rows) {
      const child = clientAccountFromCustomerClientRow(row, manager.id);
      if (!child || children.some((item) => item.id === child.id)) continue;
      children.push(child);
    }
  }
  return { children, failed };
}

async function listEnabledClientAccountIds(
  client: AdsProbeClient,
  refreshToken: string,
  managers: ProbedAdsAccount[],
): Promise<string[]> {
  const listed = await listEnabledClientAccounts(client, refreshToken, managers);
  return listed.children.map((child) => child.id);
}

export async function listGoogleAdsAccountsForUser(userId: string): Promise<{
  ok: boolean;
  detail: string;
  accounts: VisibleGoogleAdsAccount[];
}> {
  const user = await systemPrisma.user.findUnique({
    where: { id: userId },
    select: { googleAdsRefreshToken: true },
  });
  const creds = user ? buildGoogleAdsCredentialsForUser(user) : null;
  if (!creds) {
    return { ok: false, detail: "oauth_or_server_config_missing", accounts: [] };
  }
  const client = new GoogleAdsApi({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    developer_token: creds.developerToken,
  });
  let resourceNames: string[] = [];
  try {
    const listed = await client.listAccessibleCustomers(creds.refreshToken);
    if (Array.isArray(listed)) resourceNames = listed as string[];
    else if (listed && typeof listed === "object") {
      const rn = (listed as { resource_names?: unknown }).resource_names;
      if (Array.isArray(rn)) resourceNames = rn.map(String);
    }
  } catch (e) {
    return {
      ok: false,
      detail: humanizeGoogleAdsApiError(plainGoogleAdsError(e)),
      accounts: [],
    };
  }
  const accessibleIds = resourceNames
    .map((resource) => /customers\/(\d+)/.exec(resource)?.[1] ?? null)
    .filter((id): id is string => Boolean(id))
    .slice(0, 40);
  const probed = await probeGoogleAdsAccounts(client, creds.refreshToken, accessibleIds);
  const candidates = probed.filter((account) => account.kind !== "direct");
  const listed = await listEnabledClientAccounts(client, creds.refreshToken, candidates);
  const managersWithChildren = new Set(listed.children.map((child) => child.managerId));
  const visibleProbe = probed.map((account) =>
    managersWithChildren.has(account.id)
      ? { ...account, kind: "manager" as ProbedAdsKind }
      : account,
  );
  const accounts = assembleVisibleGoogleAdsAccounts({ probed: visibleProbe, children: listed.children });
  const hasClient = accounts.some((account) => account.role === "client");
  return {
    ok: true,
    detail:
      !hasClient && listed.failed
        ? "Não foi possível ler as contas dentro da MCC. Use «Atualizar conexão» dentro de um minuto."
        : "",
    accounts,
  };
}

async function managerLoginForClient(
  client: AdsProbeClient,
  refreshToken: string,
  clientId: string,
  managers: ProbedAdsAccount[],
): Promise<string | null> {
  if (managers.length === 1) return managers[0]!.id;
  for (const manager of managers) {
    try {
      const customer = client.Customer({
        customer_id: clientId,
        refresh_token: refreshToken,
        login_customer_id: manager.id,
      });
      await customer.query(`SELECT customer.id FROM customer LIMIT 1`);
      return manager.id;
    } catch {
      /* tenta a gestora seguinte */
    }
  }
  return null;
}

export async function bootstrapGoogleAdsAfterOAuth(userId: string): Promise<GoogleAdsBootstrapResult> {
  const empty = (detail: string): GoogleAdsBootstrapResult => ({
    ok: false,
    customer_id: null,
    login_customer_id: null,
    conversion_action_id: null,
    conversion_action_created: false,
    enabled: false,
    can_upload: false,
    accounts_found: 0,
    detail,
  });

  const user = await systemPrisma.user.findUnique({
    where: { id: userId },
    select: {
      googleAdsEnabled: true,
      googleAdsCustomerId: true,
      googleAdsConversionActionId: true,
      googleAdsLoginCustomerId: true,
      googleAdsRefreshToken: true,
    },
  });
  if (!user) return empty("user_not_found");

  const creds = buildGoogleAdsCredentialsForUser(user);
  if (!creds) return empty("oauth_or_server_config_missing");

  const client = new GoogleAdsApi({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    developer_token: creds.developerToken,
  });

  let resourceNames: string[] = [];
  try {
    const listed = await client.listAccessibleCustomers(creds.refreshToken);
    if (Array.isArray(listed)) {
      resourceNames = listed as string[];
    } else if (listed && typeof listed === "object") {
      const rn = (listed as { resource_names?: unknown }).resource_names;
      if (Array.isArray(rn)) resourceNames = rn.map(String);
    }
  } catch (e) {
    const msg = plainGoogleAdsError(e);
    return empty(`list_accounts_failed: ${humanizeGoogleAdsApiError(msg)}`);
  }

  const accessibleIds = resourceNames
    .map((r) => {
      const m = /customers\/(\d+)/.exec(r);
      return m?.[1] ?? null;
    })
    .filter((x): x is string => Boolean(x));

  if (accessibleIds.length === 0) {
    return empty("Nenhuma conta Google Ads acessível com este login.");
  }

  let loginCustomerId: string | null = onlyDigits(user.googleAdsLoginCustomerId);
  let customerId: string | null = onlyDigits(user.googleAdsCustomerId);

  /** Sempre incluir a conta escolhida à mão — slice(0,25) apagava IDs válidos (ex. 160… → 583…). */
  const probeIds = [
    ...new Set(
      [customerId, ...accessibleIds.slice(0, 40)].filter((id): id is string => Boolean(id)),
    ),
  ];
  const accounts = await probeGoogleAdsAccounts(client, creds.refreshToken, probeIds);
  const managers = accounts.filter((a) => a.kind === "manager");
  let clients = accounts.filter((a) => a.kind === "direct" || a.kind === "needs_manager");

  const releaseStaleCustomer = async (login: string | null) => {
    customerId = null;
    loginCustomerId = login;
    await systemPrisma.user.update({
      where: { id: userId },
      data: {
        googleAdsCustomerId: null,
        googleAdsLoginCustomerId: login,
        googleAdsEnabled: false,
      },
    });
  };

  if (customerId && !accounts.some((account) => account.id === customerId)) {
    if (accessibleIds.includes(customerId)) {
      /** Acessível mas o probe falhou sem MCC — manter e tratar como needs_manager. */
      const row: ProbedAdsAccount = { id: customerId, name: customerId, kind: "needs_manager" };
      accounts.push(row);
      clients.push(row);
    }
  }

  if (customerId) {
    const probed = accounts.find((account) => account.id === customerId);
    if (probed?.kind === "unknown" && accessibleIds.includes(customerId)) {
      probed.kind = "needs_manager";
      clients.push(probed);
    }
    if (
      !savedCustomerBelongsToAuthorization({
        savedCustomerId: customerId,
        accessibleIds,
        probedKind: probed?.kind,
      })
    ) {
      const managed = managers.length
        ? (await listEnabledClientAccounts(client, creds.refreshToken, managers)).find(
            (child) => child.id === customerId,
          )
        : undefined;
      if (managed) {
        /** Conta escolhida na lista da MCC: não está em listAccessibleCustomers, mas a MCC a gere. */
        const row: ProbedAdsAccount = probed ?? { id: customerId, name: managed.name, kind: "needs_manager" };
        row.kind = "needs_manager";
        row.name = managed.name || row.name;
        if (!probed) accounts.push(row);
        if (!clients.some((account) => account.id === customerId)) clients.push(row);
        loginCustomerId = managed.managerId;
      } else {
        /** Login novo (MCC) não vê a conta gravada. Não a manter como needs_manager. */
        clients = clients.filter((account) => account.id !== customerId);
        await releaseStaleCustomer(managers.length === 1 ? managers[0]!.id : null);
      }
    }
  }

  if (!customerId) {
    if (clients.length > 1) {
      return {
        ok: false,
        customer_id: null,
        login_customer_id: loginCustomerId,
        conversion_action_id: null,
        conversion_action_created: false,
        enabled: false,
        can_upload: false,
        accounts_found: accounts.length,
        detail: `Encontrámos várias contas de anúncios (${clients.map((account) => account.id).join(", ")}). Indique o número da conta e use «Actualizar ligação».`,
      };
    }
    if (clients.length === 1) {
      customerId = clients[0]!.id;
      if (!loginCustomerId && clients[0]!.kind === "needs_manager") {
        loginCustomerId = await managerLoginForClient(client, creds.refreshToken, customerId, managers);
      }
    } else if (clients.length > 1) {
      return {
        ok: false,
        customer_id: null,
        login_customer_id: loginCustomerId,
        conversion_action_id: null,
        conversion_action_created: false,
        enabled: false,
        can_upload: false,
        accounts_found: accounts.length,
        detail: `Encontrámos várias contas de anúncios (${clients.map((account) => account.id).join(", ")}). Indique o número da conta cliente em Integrações e use «Actualizar ligação».`,
      };
    } else {
      /** Só MCC no probe — listar filhos; exigir exactamente 1 cliente (nunca escolher o 1.º em silêncio). */
      const childIds = await listEnabledClientAccountIds(client, creds.refreshToken, managers);
      if (managers.length === 1) {
        const picked = resolveMccCustomerSelection({
          selectedId: managers[0]!.id,
          selectedKind: "manager",
          childIds,
        });
        if (!picked.ok) {
          await releaseStaleCustomer(picked.loginCustomerId);
          return {
            ...empty(picked.detail),
            accounts_found: accounts.length + childIds.length,
            customer_id: null,
            login_customer_id: picked.loginCustomerId,
          };
        }
        customerId = picked.customerId;
        loginCustomerId = picked.loginCustomerId;
      } else if (childIds.length === 1) {
        customerId = childIds[0]!;
        loginCustomerId = managers[0]?.id ?? loginCustomerId;
      } else if (childIds.length > 1) {
        return {
          ok: false,
          customer_id: null,
          login_customer_id: managers[0]?.id ?? loginCustomerId,
          conversion_action_id: null,
          conversion_action_created: false,
          enabled: false,
          can_upload: false,
          accounts_found: accounts.length + childIds.length,
          detail: `Conta gestor com várias contas cliente (${childIds.join(", ")}). Indique em Integrações o número da conta onde estão os anúncios (não a MCC).`,
        };
      } else {
        return {
          ...empty(
            "Ligou uma conta que gere outras, mas não há conta de anúncios acessível. Escolha a conta onde estão os anúncios e volte a ligar.",
          ),
          accounts_found: accounts.length,
          login_customer_id: managers[0]?.id ?? loginCustomerId,
        };
      }
    }
  }

  let chosen = accounts.find((a) => a.id === customerId);
  if (chosen?.kind === "manager" && customerId) {
    const childIds = await listEnabledClientAccountIds(client, creds.refreshToken, [chosen]);
    const picked = resolveMccCustomerSelection({
      selectedId: customerId,
      selectedKind: "manager",
      childIds,
    });
    if (!picked.ok) {
      return {
        ...empty(picked.detail),
        accounts_found: accounts.length + childIds.length,
        customer_id: childIds.length === 0 ? customerId : null,
        login_customer_id: picked.loginCustomerId,
      };
    }
    loginCustomerId = picked.loginCustomerId;
    customerId = picked.customerId;
    chosen = accounts.find((a) => a.id === customerId) ?? {
      id: customerId,
      name: customerId,
      kind: "needs_manager",
    };
  }
  if (chosen?.kind === "direct") {
    loginCustomerId = null;
  } else if (customerId && !loginCustomerId && chosen?.kind === "needs_manager") {
    loginCustomerId = await managerLoginForClient(client, creds.refreshToken, customerId, managers);
  }

  const loginAttempts: Array<string | null> = [];
  const pushLogin = (id: string | null) => {
    if (loginAttempts.some((item) => item === id)) return;
    loginAttempts.push(id);
  };
  if (chosen?.kind === "needs_manager" || chosen?.kind === "unknown") {
    for (const manager of managers) pushLogin(manager.id);
    for (const other of accounts) {
      if (other.id !== customerId) pushLogin(other.id);
    }
    pushLogin(loginCustomerId);
  } else {
    pushLogin(loginCustomerId);
    for (const manager of managers) pushLogin(manager.id);
    for (const other of accounts) {
      if (other.id !== customerId) pushLogin(other.id);
    }
  }

  let customer = client.Customer({
    customer_id: customerId!,
    refresh_token: creds.refreshToken,
    ...(loginAttempts[0] ? { login_customer_id: loginAttempts[0] } : {}),
  });

  let conversionActionId = onlyDigits(user.googleAdsConversionActionId);
  let conversionActionCreated = false;
  let conversionError: unknown = null;

  for (const attempt of loginAttempts) {
    customer = client.Customer({
      customer_id: customerId!,
      refresh_token: creds.refreshToken,
      ...(attempt ? { login_customer_id: attempt } : {}),
    });
    loginCustomerId = attempt;
    try {
      const actions = await customer.query(`
      SELECT
        conversion_action.id,
        conversion_action.name,
        conversion_action.type,
        conversion_action.status
      FROM conversion_action
      WHERE conversion_action.type = 'UPLOAD_CLICKS'
        AND conversion_action.status != 'REMOVED'
      ORDER BY conversion_action.id
      LIMIT 50
    `);
    const list = Array.isArray(actions) ? actions : [];
    type ActionRow = { id: string; name: string };
    const parsed: ActionRow[] = [];
    for (const row of list) {
      const a = row.conversion_action as { id?: unknown; name?: string; status?: string } | undefined;
      const id = onlyDigits(String(a?.id ?? ""));
      if (!id) continue;
      parsed.push({ id, name: a?.name?.trim() || id });
    }
    const prefer =
      parsed.find((a) => a.name.toLowerCase().includes("clickora")) ||
      parsed.find((a) => /offline|upload|gclid|import/i.test(a.name)) ||
      parsed[0];
    if (prefer) {
      conversionActionId = prefer.id;
    } else {
      const created = await customer.conversionActions.create([
        {
          name: CLICKORA_OFFLINE_ACTION_NAME,
          type: enums.ConversionActionType.UPLOAD_CLICKS,
          category: enums.ConversionActionCategory.PURCHASE,
          status: enums.ConversionActionStatus.ENABLED,
          click_through_lookback_window_days: 30,
          value_settings: {
            default_value: 0,
            always_use_default_value: false,
          },
        },
      ]);
      const results = (created as { results?: Array<{ resource_name?: string }> })?.results;
      const rn = results?.[0]?.resource_name || "";
      const m = /conversionActions\/(\d+)/.exec(rn);
      if (!m?.[1]) {
        return {
          ...empty("Não foi possível criar a ação de conversão offline na conta Google Ads."),
          accounts_found: accounts.length,
          customer_id: customerId,
          login_customer_id: loginCustomerId,
        };
      }
      conversionActionId = m[1];
      conversionActionCreated = true;
    }
      conversionError = null;
      break;
    } catch (e) {
      conversionError = e;
      if (!managerLoginRequired(e)) break;
    }
  }

  if (
    conversionError &&
    managerLoginRequired(conversionError) &&
    managers.length === 1 &&
    customerId &&
    chosen?.kind !== "direct"
  ) {
    const childIds = await listEnabledClientAccountIds(client, creds.refreshToken, managers);
    if (childIds.length > 0 && !childIds.includes(customerId)) {
      const managerId = managers[0]!.id;
      await releaseStaleCustomer(managerId);
      const picked = resolveMccCustomerSelection({
        selectedId: managerId,
        selectedKind: "manager",
        childIds,
      });
      if (!picked.ok) {
        return {
          ...empty(picked.detail),
          accounts_found: accounts.length + childIds.length,
          customer_id: null,
          login_customer_id: picked.loginCustomerId,
        };
      }
      customerId = picked.customerId;
      loginCustomerId = picked.loginCustomerId;
      chosen = {
        id: customerId,
        name: customerId,
        kind: "needs_manager",
      };
      conversionError = null;
      customer = client.Customer({
        customer_id: customerId,
        refresh_token: creds.refreshToken,
        login_customer_id: managerId,
      });
      try {
        const actions = await customer.query(`
          SELECT conversion_action.id, conversion_action.name, conversion_action.status
          FROM conversion_action
          WHERE conversion_action.type = 'UPLOAD_CLICKS'
            AND conversion_action.status != 'REMOVED'
          LIMIT 50
        `);
        const list = Array.isArray(actions) ? actions : [];
        const parsed: Array<{ id: string; name: string }> = [];
        for (const row of list) {
          const a = row.conversion_action as { id?: unknown; name?: string } | undefined;
          const id = onlyDigits(String(a?.id ?? ""));
          if (id) parsed.push({ id, name: a?.name?.trim() || id });
        }
        const prefer =
          parsed.find((a) => a.name.toLowerCase().includes("clickora")) ||
          parsed.find((a) => /offline|upload|gclid|import/i.test(a.name)) ||
          parsed[0];
        if (prefer) {
          conversionActionId = prefer.id;
        } else {
          const created = await customer.conversionActions.create([
            {
              name: CLICKORA_OFFLINE_ACTION_NAME,
              type: enums.ConversionActionType.UPLOAD_CLICKS,
              category: enums.ConversionActionCategory.PURCHASE,
              status: enums.ConversionActionStatus.ENABLED,
              click_through_lookback_window_days: 30,
              value_settings: { default_value: 0, always_use_default_value: false },
            },
          ]);
          const results = (created as { results?: Array<{ resource_name?: string }> })?.results;
          const rn = results?.[0]?.resource_name || "";
          const createdId = /conversionActions\/(\d+)/.exec(rn)?.[1];
          if (!createdId) {
            return {
              ...empty("Não foi possível criar a ação de conversão offline na conta Google Ads."),
              accounts_found: accounts.length,
              customer_id: customerId,
              login_customer_id: loginCustomerId,
            };
          }
          conversionActionId = createdId;
          conversionActionCreated = true;
        }
      } catch (e) {
        conversionError = e;
      }
    }
  }

  if (conversionError) {
    const msg = plainGoogleAdsError(conversionError);
    const managerIds = managers.map((account) => account.id).join(", ");
    const visible = accounts.map((a) => a.id).join(", ") || "nenhuma";
    const hint = managerIds
      ? ` Indique ${managerIds} em «Conta de gestor». A conta ${customerId} não abriu com esta autorização.`
      : ` A conta ${customerId} não abriu. Contas desta autorização: ${visible}. Se for gerida por outra, indique o número dessa MCC em «Conta de gestor».`;
    return {
      ...empty(`${humanizeGoogleAdsApiError(msg)}${hint}`),
      accounts_found: accounts.length,
      customer_id: customerId,
      login_customer_id: loginCustomerId,
    };
  }

  const updated = await systemPrisma.user.update({
    where: { id: userId },
    data: {
      googleAdsCustomerId: customerId,
      googleAdsLoginCustomerId: loginCustomerId,
      googleAdsConversionActionId: conversionActionId,
      googleAdsEnabled: true,
    },
    select: {
      googleAdsEnabled: true,
      googleAdsCustomerId: true,
      googleAdsConversionActionId: true,
      googleAdsLoginCustomerId: true,
      googleAdsRefreshToken: true,
    },
  });

  return {
    ok: true,
    customer_id: customerId,
    login_customer_id: loginCustomerId,
    conversion_action_id: conversionActionId,
    conversion_action_created: conversionActionCreated,
    enabled: true,
    can_upload: isGoogleAdsClickUploadReadyForUser(updated),
    accounts_found: accounts.length,
    detail: `Conta ${customerId}${
      loginCustomerId ? `. Conta gestora ${loginCustomerId}` : ". Conta gestora não indicada"
    }. O envio das vendas está activo.`,
  };
}
