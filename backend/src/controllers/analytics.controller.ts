import { Request, Response } from "express";
import { Prisma, type EventType } from "@prisma/client";
import prisma, { systemPrisma } from "../lib/prisma";
import { createPostbackToken } from "../lib/postbackToken";
import { publicApiBaseFromRequest, trackApiBaseForUser } from "../lib/publicApiBase";
import {
  fetchGoogleAdsAccountMetrics,
  getGoogleAdsApiClientConfigFromEnv,
  isGoogleAdsClickUploadReadyForUser,
  isGoogleAdsMetricsReadyForUser,
} from "../modules/googleAds/googleAds.service";
import { fetchGoogleAdsInsightsBundle, fetchGoogleAdsKeywordInsights } from "../modules/googleAds/googleAdsInsights.service";
import {
  sumPersistedAdGroupCosts,
  sumPersistedKeywordCosts,
  sumPersistedSpend,
} from "../modules/affiliateOps/costSync.service";
import { geoLookupFromIp } from "../lib/countryFromIp";
import { locationForStoredClick } from "../lib/cdn77Visitor";
import { sqlVisitorCountry } from "../lib/edgeCountrySql";
import {
  resolveClickVisitorEvidence,
  situationLabelFromEvidence,
} from "../lib/clickVisitorEvidence";
import { resolveTrafficType } from "../lib/networkClickId";
import { isUnreplacedAdMacro, normalizeUtmDimension } from "../lib/adUrlMacros";
import { formatDeviceLabel, parseUserAgent } from "../lib/parseUserAgent";
import { sendCsvDownload } from "../lib/csvExport";
import { decodeTimeIdCursor, encodeTimeIdCursor, whereOlderThanTimeIdCursor } from "../lib/cursorPagination";
import { isMetaCapiReadyForUser } from "../modules/metaCapi/metaCapi.service";
import { isTikTokEventsReadyForUser } from "../modules/tiktokEvents/tiktokEvents.service";
import { billingUserId } from "../lib/requestContext";
import { countPlanClicksThisMonth } from "../lib/planClickQuota";
import { buildMediaBuyerAlerts, computePerf } from "../lib/campaignPerf";
import { buildAccountHealth, loadPeriodSnapshot } from "../lib/accountHealth";
import { loadConversionFunnel } from "../lib/conversionFunnel";
import { loadVisitorIpReport, type VisitorIpTrafficFilter } from "../lib/visitorIpReport";
import { allocatePeriodSpendByClicks } from "../lib/allocateSpendByClicks";
import { loadSyncHealth, loadSyncQueueHealth } from "../lib/syncHealth";
import { listApprovedConversionsWithGclid } from "../lib/conversionLedger";
import {
  mergeDimensionClicksWithSales,
  reconcileDimensionAgainstLedger,
} from "../lib/ledgerDimensionTruth";
import {
  formatGoogleAdsOfflineImportCellTime,
  roundGoogleAdsOfflineImportValue,
  sqlClickKeywordBucket,
} from "../lib/analyticsHelpers";

type AnalyticsSummaryItem = {
  presell_id: string;
  clicks: number;
  impressions: number;
  ctr: number;
  conversions: number;
  revenue: number;
  /** Conversões / cliques (0–100). */
  conversion_rate: number;
};

function mapTrackingEventForApi(e: {
  id: string;
  presellPageId: string | null;
  eventType: EventType;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  referrer: string | null;
  country: string | null;
  ipAddress: string | null;
  device: string | null;
  userAgent?: string | null;
  createdAt: Date;
  metadata: Prisma.JsonValue;
}) {
  const metadata = (e.metadata || {}) as Record<string, unknown>;
  const gclid = typeof metadata.gclid === "string" ? metadata.gclid : null;
  const msclkid = typeof metadata.msclkid === "string" ? metadata.msclkid : null;
  const fbclid = typeof metadata.fbclid === "string" ? metadata.fbclid : null;
  const ttclid = typeof metadata.ttclid === "string" ? metadata.ttclid : null;
  const utm_source =
    typeof metadata.utm_source === "string" ? metadata.utm_source : (e.source ?? null);
  const rawTerm = typeof metadata.utm_term === "string" ? metadata.utm_term.trim() : "";
  const rawContent = typeof metadata.utm_content === "string" ? metadata.utm_content.trim() : "";
  const geo = geoLookupFromIp(e.ipAddress ?? null);
  const storedCountry = e.country && String(e.country).trim() ? String(e.country).trim().toUpperCase() : null;
  // Situação vem de resolveClickVisitorEvidence (inclui cloud mesmo com geo CDN77).
  // locationForStoredClick ignora `datacenter`; passamos null para não sugerir país de cloud.
  const visitorEvidence = resolveClickVisitorEvidence({
    ipAddress: e.ipAddress,
    userAgent: e.userAgent,
    metadata,
  });
  const located = locationForStoredClick({
    ip: e.ipAddress,
    storedCountry,
    countrySource: metadata.country_source,
    datacenter: null,
    geo,
  });
  const country = located.country;
  const region = located.region;
  const city = located.city;
  const utm_campaign =
    (e.campaign && String(e.campaign).trim()) ||
    (typeof metadata.campaign === "string" && metadata.campaign.trim() ? metadata.campaign.trim() : null) ||
    (typeof metadata.utm_campaign === "string" && metadata.utm_campaign.trim()
      ? metadata.utm_campaign.trim()
      : null);
  const gbraidMeta = typeof metadata.gbraid === "string" ? metadata.gbraid : null;
  const wbraidMeta = typeof metadata.wbraid === "string" ? metadata.wbraid : null;
  const traffic_type = resolveTrafficType({
    source: e.source,
    medium: e.medium,
    utm_source,
    gclid,
    msclkid,
    fbclid,
    ttclid,
    gbraid: gbraidMeta,
    wbraid: wbraidMeta,
  });
  const uaParsed = parseUserAgent(e.userAgent);
  const metaBrowser = typeof metadata.browser === "string" ? metadata.browser : null;
  const metaOs = typeof metadata.os === "string" ? metadata.os : null;
  const metaDeviceLabel = typeof metadata.device_label === "string" ? metadata.device_label : null;
  const browser = metaBrowser || uaParsed.browser;
  const os = metaOs || uaParsed.os;
  const device_label =
    metaDeviceLabel ||
    formatDeviceLabel({ device: e.device || uaParsed.device, browser, os }) ||
    e.device ||
    null;
  const redirectRaw = typeof metadata.redirect_to === "string" ? metadata.redirect_to.trim() : "";
  let checkout_page: string | null = redirectRaw || null;
  let checkout_host: string | null = null;
  if (checkout_page) {
    try {
      const u = new URL(checkout_page);
      checkout_host = u.hostname.replace(/^www\./i, "");
    } catch {
      /* keep full string */
    }
  }
  return {
    id: e.id,
    presell_id: e.presellPageId,
    event_type: e.eventType,
    source: e.source,
    medium: e.medium,
    campaign: e.campaign,
    referrer: e.referrer,
    country,
    region,
    city,
    ip_address: e.ipAddress,
    device: e.device,
    device_label,
    browser,
    os,
    /** URL da oferta / checkout para onde o visitante foi enviado (hoplink). */
    checkout_page,
    checkout_host,
    created_at: e.createdAt.toISOString(),
    metadata: e.metadata ?? {},
    utm_source,
    utm_term: rawTerm || null,
    utm_term_macro: isUnreplacedAdMacro(rawTerm),
    utm_content: rawContent || null,
    utm_content_macro: isUnreplacedAdMacro(rawContent),
    utm_campaign: utm_campaign || null,
    gclid,
    msclkid,
    traffic_type,
    /** Situação: só evidência recompute de IP + UA (não inventa a partir de metadata solto). */
    is_bot: visitorEvidence.is_bot,
    bot_label: visitorEvidence.bot_label,
    unqualified: visitorEvidence.unqualified,
    unqualified_reason: visitorEvidence.unqualified_reason,
    ip_network: visitorEvidence.ip_network,
  };
}

function mapConversionForApi(
  c: Prisma.ConversionGetPayload<{
    include: {
      click: {
        select: {
          id: true;
          metadata: true;
          source: true;
          medium: true;
          campaign: true;
          referrer: true;
        };
      };
    };
  }>,
) {
  const meta = (c.metadata || {}) as Record<string, unknown>;
  const clickMeta = (c.click?.metadata || {}) as Record<string, unknown>;
  const gclid = typeof clickMeta.gclid === "string" ? clickMeta.gclid : null;
  const wbraid = typeof clickMeta.wbraid === "string" ? clickMeta.wbraid : null;
  const gbraid = typeof clickMeta.gbraid === "string" ? clickMeta.gbraid : null;
  const msclkidFromClick = typeof clickMeta.msclkid === "string" ? clickMeta.msclkid : null;
  const msclkidFromConv = typeof meta.msclkid === "string" ? meta.msclkid : null;
  const msclkid = msclkidFromClick || msclkidFromConv;
  const hasClickId = Boolean(
    (gclid && gclid.trim() && !/^\{/.test(gclid.trim())) ||
      (gbraid && gbraid.trim() && !/^\{/.test(gbraid.trim())) ||
      (wbraid && wbraid.trim() && !/^\{/.test(wbraid.trim())) ||
      (msclkid && msclkid.trim() && !/^\{/.test(msclkid.trim())),
  );
  const platform = typeof meta.platform === "string" ? meta.platform : "—";

  const utm_term_raw = normalizeUtmDimension(
    typeof clickMeta.utm_term === "string" ? clickMeta.utm_term : null,
  ) || "";
  const utm_content_raw = normalizeUtmDimension(
    typeof clickMeta.utm_content === "string" ? clickMeta.utm_content : null,
  ) || "";

  const clickSource = c.click
    ? (c.click.source && String(c.click.source).trim()) ||
      (typeof clickMeta.utm_source === "string" && clickMeta.utm_source.trim() ? clickMeta.utm_source.trim() : "") ||
      null
    : null;
  const clickMedium = c.click
    ? (c.click.medium && String(c.click.medium).trim()) ||
      (typeof clickMeta.medium === "string" && clickMeta.medium.trim() ? clickMeta.medium.trim() : "") ||
      null
    : null;
  const clickCampaign = c.click
    ? (c.click.campaign && String(c.click.campaign).trim()) ||
      (typeof clickMeta.campaign === "string" && clickMeta.campaign.trim() ? clickMeta.campaign.trim() : "") ||
      null
    : null;

  const postbackCampaign = typeof c.campaign === "string" && c.campaign.trim() ? c.campaign.trim() : null;

  /** Keyword = só utm_term do clique; nunca misturar com campanha do postback. */
  const keyword = utm_term_raw || "—";

  const originParts = [clickSource, clickMedium, clickCampaign].filter(Boolean);
  const origin =
    c.attribution === "unattributed"
      ? "não atribuída"
      : originParts.length
        ? originParts.join(" / ")
        : "—";

  const redirectRaw = typeof clickMeta.redirect_to === "string" ? clickMeta.redirect_to.trim() : "";
  let checkout_page: string | null = redirectRaw || null;
  let checkout_host: string | null = null;
  if (checkout_page) {
    try {
      checkout_host = new URL(checkout_page).hostname.replace(/^www\./i, "");
    } catch {
      /* ignore */
    }
  }

  const amount = c.amount != null ? Number(c.amount) : null;
  return {
    id: c.id,
    created_at: c.createdAt.toISOString(),
    click_id: c.clickId,
    presell_id: c.presellId,
    attribution: c.attribution,
    is_test_sale: c.status === "test_sale",
    external_order_id: c.externalOrderId,
    keyword,
    utm_source: clickSource,
    utm_medium: clickMedium,
    utm_campaign: clickCampaign,
    utm_term: utm_term_raw || null,
    utm_content: utm_content_raw || null,
    postback_campaign: postbackCampaign,
    origin,
    checkout_page,
    checkout_host,
    commission: amount != null && Number.isFinite(amount) ? amount : null,
    currency: c.currency ?? "USD",
    platform,
    google_ads_sync: c.googleAdsSync,
    meta_capi_sync: c.metaCapiSync,
    tiktok_events_sync: c.tiktokEventsSync,
    microsoft_ads_sync: c.microsoftAdsSync,
    google_ads_sync_error: syncErrorFromDetail(c.googleAdsSyncDetail),
    meta_capi_sync_error: syncErrorFromDetail(c.metaCapiSyncDetail),
    tiktok_events_sync_error: syncErrorFromDetail(c.tiktokEventsSyncDetail),
    microsoft_ads_sync_error: syncErrorFromDetail(c.microsoftAdsSyncDetail),
    has_gclid: hasClickId,
    gclid: gclid || null,
    msclkid: msclkid || null,
    /** Ligação ao Ads Studio quando o clique foi atribuído a uma campanha Paid. */
    paid_ads_campaign_id:
      typeof clickMeta.paid_ads_campaign_id === "string" && clickMeta.paid_ads_campaign_id.trim()
        ? clickMeta.paid_ads_campaign_id.trim()
        : typeof clickCampaign === "string" &&
            /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
              clickCampaign.trim(),
            )
          ? clickCampaign.trim()
          : null,
  };
}

function syncErrorFromDetail(detail: unknown): string | null {
  if (!detail || typeof detail !== "object" || Array.isArray(detail)) return null;
  const err = (detail as Record<string, unknown>).error;
  if (typeof err !== "string") return null;
  const t = err.trim();
  return t ? t.slice(0, 500) : null;
}

/**
 * Prisma `NOT { metadata path equals true }` gera SQL com NULL → exclui eventos
 * sem a chave `is_bot` / `exclude_from_kpi` (quase todos). O dashboard usa COALESCE;
 * estes helpers alinham Relatórios ao mesmo critério.
 */
function sqlExcludeBotAndKpiNoise(includeBots: boolean): Prisma.Sql {
  if (includeBots) return Prisma.empty;
  // Alinhado a planClickQuota / campaignPerf: bots e exclude_from_kpi fora do KPI.
  // Relatórios Situação / IPs Google Ads: o FE passa include_bots=1 para ver Cloud + Bot.
  return Prisma.sql`
    AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
    AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
  `;
}

type TrackingEventListRow = {
  id: string;
  presell_page_id: string | null;
  event_type: EventType;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  referrer: string | null;
  country: string | null;
  ip_address: string | null;
  device: string | null;
  user_agent: string | null;
  created_at: Date;
  metadata: Prisma.JsonValue;
};

function mapDbTrackingEventRow(r: TrackingEventListRow) {
  return mapTrackingEventForApi({
    id: r.id,
    presellPageId: r.presell_page_id,
    eventType: r.event_type,
    source: r.source,
    medium: r.medium,
    campaign: r.campaign,
    referrer: r.referrer,
    country: r.country,
    ipAddress: r.ip_address,
    device: r.device,
    userAgent: r.user_agent,
    createdAt: r.created_at,
    metadata: r.metadata,
  });
}

export const analyticsController = {
  async getSummary(req: Request, res: Response) {
    const { from, to, presell_id, all } = req.query;
    const userId = billingUserId(req);
    const wantAll =
      all === "1" || all === "true" || all === "yes";

    /**
     * Sem `from`/`to` e sem `all=1`, limita a 90 dias para evitar full-scan de
     * tracking_events sob concorrência. Clientes que precisam de histórico completo
     * passam `all=1` ou um intervalo explícito.
     */
    const DEFAULT_SUMMARY_DAYS = 90;
    let rangeStart =
      from && typeof from === "string" && !Number.isNaN(new Date(from).getTime())
        ? new Date(from)
        : null;
    let rangeEnd =
      to && typeof to === "string" && !Number.isNaN(new Date(to).getTime()) ? new Date(to) : null;
    if (!wantAll && !rangeStart && !rangeEnd) {
      rangeStart = new Date(Date.now() - DEFAULT_SUMMARY_DAYS * 24 * 60 * 60 * 1000);
    }
    const presellId = presell_id && typeof presell_id === "string" ? presell_id : null;

    const convWhere: Prisma.ConversionWhereInput = { userId, status: "approved" };
    if (presellId) convWhere.presellId = presellId;
    if (rangeStart || rangeEnd) {
      convWhere.createdAt = {};
      if (rangeStart) convWhere.createdAt.gte = rangeStart;
      if (rangeEnd) convWhere.createdAt.lte = rangeEnd;
    }

    try {
      const [eventRows, conversionRows, convByCampaign] = await Promise.all([
        systemPrisma.$queryRaw<
          Array<{ presell_page_id: string | null; event_type: string; cnt: bigint }>
        >(Prisma.sql`
          SELECT presell_page_id, event_type::text AS event_type, COUNT(*)::bigint AS cnt
          FROM tracking_events
          WHERE user_id = ${userId}
            ${presellId ? Prisma.sql`AND presell_page_id = ${presellId}` : Prisma.empty}
            ${rangeStart ? Prisma.sql`AND created_at >= ${rangeStart}` : Prisma.empty}
            ${rangeEnd ? Prisma.sql`AND created_at <= ${rangeEnd}` : Prisma.empty}
            ${sqlExcludeBotAndKpiNoise(false)}
          GROUP BY presell_page_id, event_type
        `),
        prisma.conversion.groupBy({
          by: ["presellId"],
          where: convWhere,
          _count: true,
          _sum: { amount: true },
        }),
        prisma.conversion.groupBy({
          by: ["campaign"],
          where: convWhere,
          _count: true,
          _sum: { amount: true },
        }),
      ]);

      const events = eventRows.map((r) => ({
        presellPageId: r.presell_page_id,
        eventType: r.event_type as EventType,
        _count: Number(r.cnt),
      }));

      // Group by presell (+ bucket explícito para vendas sem atribuição)
      const empty = (pid: string): AnalyticsSummaryItem => ({
        presell_id: pid,
        clicks: 0,
        impressions: 0,
        ctr: 0,
        conversions: 0,
        revenue: 0,
        conversion_rate: 0,
      });
      const summaryMap: Record<string, AnalyticsSummaryItem> = {};
      for (const e of events) {
        const pid = e.presellPageId || "unknown";
        if (!summaryMap[pid]) summaryMap[pid] = empty(pid);
        if (e.eventType === "click") summaryMap[pid].clicks = e._count;
        if (e.eventType === "impression") summaryMap[pid].impressions = e._count;
      }
      /** Só vendas aprovadas (postback) — não somar eventos tracking conversion/sale (evita 2×). */
      for (const c of conversionRows) {
        const pid = c.presellId || "unattributed";
        if (!summaryMap[pid]) summaryMap[pid] = empty(pid);
        summaryMap[pid].conversions += c._count;
        const amt = c._sum.amount;
        if (amt != null) summaryMap[pid].revenue += Number(amt);
      }

      const result = Object.values(summaryMap).map((s) => ({
        ...s,
        ctr: s.impressions > 0 ? (s.clicks / s.impressions) * 100 : 0,
        conversion_rate: s.clicks > 0 ? (s.conversions / s.clicks) * 100 : 0,
      }));

      const byCampaignMap: Record<string, { campaign: string; conversions: number; revenue: number }> = {};
      for (const row of convByCampaign) {
        const campaign = row.campaign?.trim() || "(sem campanha)";
        byCampaignMap[campaign] = {
          campaign,
          conversions: row._count,
          revenue: row._sum.amount != null ? Number(row._sum.amount) : 0,
        };
      }

      // Compat: clientes antigos esperam array. Com ?detail=1 devolve objecto com by_campaign.
      if (req.query.detail === "1" || req.query.detail === "true") {
        return res.json({
          by_presell: result,
          by_campaign: Object.values(byCampaignMap),
          range: {
            from: rangeStart?.toISOString() ?? null,
            to: rangeEnd?.toISOString() ?? null,
            all: wantAll,
          },
        });
      }

      res.json(result);
    } catch (err) {
      console.error("[analytics.getSummary]", err instanceof Error ? err.message : err);
      return res.status(503).json({ error: "Analytics temporariamente indisponível. Tente novamente." });
    }
  },

  async getEvents(req: Request, res: Response) {
    const { event_type, presell_id, source, campaign, limit, from, to, format, cursor, include_bots } =
      req.query;
    const userId = billingUserId(req);
    const formatStr = typeof format === "string" ? format.toLowerCase() : "";
    const wantCsv = formatStr === "csv" || formatStr === "text/csv";
    const includeBots =
      include_bots === "1" || include_bots === "true" || include_bots === "yes";

    let rangeStart: Date | null = null;
    let rangeEnd: Date | null = null;
    if (from && typeof from === "string") {
      const d = new Date(from);
      d.setHours(0, 0, 0, 0);
      if (!Number.isNaN(d.getTime())) rangeStart = d;
    }
    if (to && typeof to === "string") {
      const d = new Date(to);
      d.setHours(23, 59, 59, 999);
      if (!Number.isNaN(d.getTime())) rangeEnd = d;
    }
    const eventTypeRaw = event_type && typeof event_type === "string" ? event_type : null;
    const eventTypes = eventTypeRaw
      ? eventTypeRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const presellId = presell_id && typeof presell_id === "string" ? presell_id : null;
    const sourceFilter =
      source && typeof source === "string" && source.trim() ? source.trim() : null;
    const campaignFilter =
      campaign && typeof campaign === "string" && campaign.trim() ? campaign.trim() : null;

    const eventTypeWhere =
      eventTypes.length === 1
        ? Prisma.sql`AND event_type::text = ${eventTypes[0]}`
        : eventTypes.length > 1
          ? Prisma.sql`AND event_type::text IN (${Prisma.join(eventTypes.map((t) => Prisma.sql`${t}`))})`
          : Prisma.empty;

    const baseWhere = Prisma.sql`
      WHERE user_id = ${userId}
        ${eventTypeWhere}
        ${presellId ? Prisma.sql`AND presell_page_id = ${presellId}` : Prisma.empty}
        ${sourceFilter ? Prisma.sql`AND source = ${sourceFilter}` : Prisma.empty}
        ${campaignFilter ? Prisma.sql`AND campaign = ${campaignFilter}` : Prisma.empty}
        ${rangeStart ? Prisma.sql`AND created_at >= ${rangeStart}` : Prisma.empty}
        ${rangeEnd ? Prisma.sql`AND created_at <= ${rangeEnd}` : Prisma.empty}
        ${sqlExcludeBotAndKpiNoise(includeBots)}
    `;

    if (wantCsv) {
      const decoded = typeof cursor === "string" ? decodeTimeIdCursor(cursor) : null;
      if (cursor && typeof cursor === "string" && !decoded) {
        return res.status(400).json({ error: "cursor inválido" });
      }

      const pageSize = Math.min(Math.max(Number(limit) || 10000, 1), 10000);
      const cursorSql =
        decoded != null
          ? Prisma.sql`AND (
              created_at < ${new Date(decoded.t)}
              OR (created_at = ${new Date(decoded.t)} AND id < ${decoded.id}::uuid)
            )`
          : Prisma.empty;

      const events = await systemPrisma.$queryRaw<TrackingEventListRow[]>(Prisma.sql`
        SELECT
          id,
          presell_page_id,
          event_type,
          source,
          medium,
          campaign,
          referrer,
          country,
          ip_address,
          device,
          user_agent,
          created_at,
          metadata
        FROM tracking_events
        ${baseWhere}
        ${cursorSql}
        ORDER BY created_at DESC, id DESC
        LIMIT ${pageSize + 1}
      `);

      const hasMore = events.length > pageSize;
      const page = hasMore ? events.slice(0, pageSize) : events;
      const rows = page.map(mapDbTrackingEventRow);

      const last = page.length > 0 ? page[page.length - 1]! : null;
      const nextCursor = hasMore && last ? encodeTimeIdCursor(last.created_at, last.id) : null;

      const evLabel = eventTypes.length ? eventTypes.join("-") : "all";
      const fromS = from && typeof from === "string" ? from : "start";
      const toS = to && typeof to === "string" ? to : "end";
      const filename = `tracking-events_${evLabel}_${fromS}_${toS}.csv`;
      const headers = [
        "id",
        "presell_id",
        "event_type",
        "created_at",
        "country",
        "region",
        "city",
        "source",
        "medium",
        "campaign",
        "referrer",
        "utm_source",
        "utm_term",
        "utm_content",
        "utm_campaign",
        "device",
        "device_label",
        "browser",
        "os",
        "checkout_page",
        "checkout_host",
        "ip_address",
        "traffic_type",
        "gclid",
        "msclkid",
        "situacao",
        "is_bot",
        "bot_label",
        "unqualified",
        "ip_network",
        "unqualified_reason",
        "metadata_json",
      ];
      const dataRows = rows.map((r) => {
        const metaJson = JSON.stringify(r.metadata ?? {});
        const situacao = situationLabelFromEvidence({
          is_bot: Boolean(r.is_bot),
          bot_label: r.bot_label ?? null,
          unqualified: Boolean((r as { unqualified?: boolean }).unqualified),
          ip_network: (r as { ip_network?: string | null }).ip_network ?? null,
        });
        return [
          r.id,
          r.presell_id,
          r.event_type,
          r.created_at,
          r.country,
          (r as { region?: string | null }).region ?? "",
          (r as { city?: string | null }).city ?? "",
          r.source,
          r.medium,
          r.campaign,
          r.referrer,
          r.utm_source,
          r.utm_term,
          r.utm_content,
          r.utm_campaign,
          r.device,
          (r as { device_label?: string | null }).device_label ?? "",
          (r as { browser?: string | null }).browser ?? "",
          (r as { os?: string | null }).os ?? "",
          (r as { checkout_page?: string | null }).checkout_page ?? "",
          (r as { checkout_host?: string | null }).checkout_host ?? "",
          r.ip_address,
          r.traffic_type,
          r.gclid,
          r.msclkid,
          situacao,
          r.is_bot,
          r.bot_label,
          (r as { unqualified?: boolean }).unqualified ?? false,
          (r as { ip_network?: string | null }).ip_network ?? "",
          (r as { unqualified_reason?: string | null }).unqualified_reason ?? "",
          metaJson,
        ];
      });
      return sendCsvDownload(res, filename, headers, dataRows, { nextCursor });
    }

    const take = Math.min(Number(limit) || 200, 500);
    const events = await systemPrisma.$queryRaw<TrackingEventListRow[]>(Prisma.sql`
      SELECT
        id,
        presell_page_id,
        event_type,
        source,
        medium,
        campaign,
        referrer,
        country,
        ip_address,
        device,
        user_agent,
        created_at,
        metadata
      FROM tracking_events
      ${baseWhere}
      ORDER BY created_at DESC
      LIMIT ${take}
    `);
    res.json(events.map(mapDbTrackingEventRow));
  },

  /** Lista conversões aprovadas (postback) com dados do clique e sync Google Ads / Meta CAPI. */
  async listConversions(req: Request, res: Response) {
    const userId = billingUserId(req);
    const { from, to, missing_gclid, limit, format, cursor, test_sales } = req.query;
    const formatStr = typeof format === "string" ? format.toLowerCase() : "";
    const wantCsv = formatStr === "csv" || formatStr === "text/csv";
    const wantMissingGclid = missing_gclid === "1" || missing_gclid === "true";
    /** Vendas de teste: lista própria, nunca misturada com aprovadas (totais, CSV, upload Google). */
    const wantTestSales = !wantCsv && !wantMissingGclid && (test_sales === "1" || test_sales === "true");

    const csvHeaders = [
      "id",
      "created_at",
      "click_id",
      "presell_id",
      "origin",
      "checkout_page",
      "checkout_host",
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "postback_campaign",
      "keyword",
      "commission",
      "currency",
      "platform",
      "google_ads_sync",
      "meta_capi_sync",
      "tiktok_events_sync",
      "has_gclid",
      "gclid",
    ];

    const buildConversionWhere = (): Prisma.ConversionWhereInput => {
      const where: Prisma.ConversionWhereInput = { userId, status: wantTestSales ? "test_sale" : "approved" };
      if (from || to) {
        where.createdAt = {};
        if (from && typeof from === "string") {
          const d = new Date(from);
          d.setHours(0, 0, 0, 0);
          if (!Number.isNaN(d.getTime())) where.createdAt.gte = d;
        }
        if (to && typeof to === "string") {
          const d = new Date(to);
          d.setHours(23, 59, 59, 999);
          if (!Number.isNaN(d.getTime())) where.createdAt.lte = d;
        }
      }
      return where;
    };

    const clickInclude = {
      click: {
        select: {
          id: true,
          metadata: true,
          source: true,
          medium: true,
          campaign: true,
          referrer: true,
        },
      },
    } as const;

    /** CSV + sem gclid: filtro em SQL + cursor (não depende de pós-filtro na memória). */
    if (wantCsv && wantMissingGclid) {
      const decoded = typeof cursor === "string" ? decodeTimeIdCursor(cursor) : null;
      if (cursor && typeof cursor === "string" && !decoded) {
        return res.status(400).json({ error: "cursor inválido" });
      }

      const pageSize = Math.min(Math.max(Number(limit) || 10000, 1), 10000);

      let fromD: Date | undefined;
      let toD: Date | undefined;
      if (from && typeof from === "string") {
        const d = new Date(from);
        d.setHours(0, 0, 0, 0);
        if (!Number.isNaN(d.getTime())) fromD = d;
      }
      if (to && typeof to === "string") {
        const d = new Date(to);
        d.setHours(23, 59, 59, 999);
        if (!Number.isNaN(d.getTime())) toD = d;
      }

      const cursorSql = decoded
        ? Prisma.sql`AND (
            c.created_at < ${new Date(decoded.t)}::timestamptz
            OR (c.created_at = ${new Date(decoded.t)}::timestamptz AND c.id < ${decoded.id}::uuid)
          )`
        : Prisma.sql``;

      const fromSql = fromD ? Prisma.sql`AND c.created_at >= ${fromD}::timestamptz` : Prisma.sql``;
      const toSql = toD ? Prisma.sql`AND c.created_at <= ${toD}::timestamptz` : Prisma.sql``;

      const idRows = await prisma.$queryRaw<{ id: string; created_at: Date }[]>(Prisma.sql`
        SELECT c.id, c.created_at
        FROM conversions c
        INNER JOIN tracking_events t ON t.id = c.click_id
        WHERE c.user_id = ${userId}
        AND c.status = 'approved'
        AND (
          NULLIF(TRIM(COALESCE(t.metadata->>'gclid', '')), '') IS NULL
          AND NULLIF(TRIM(COALESCE(t.metadata->>'gbraid', '')), '') IS NULL
          AND NULLIF(TRIM(COALESCE(t.metadata->>'wbraid', '')), '') IS NULL
        )
        ${fromSql}
        ${toSql}
        ${cursorSql}
        ORDER BY c.created_at DESC, c.id DESC
        LIMIT ${pageSize + 1}
      `);

      const hasMore = idRows.length > pageSize;
      const slice = idRows.slice(0, pageSize);
      const ids = slice.map((r) => r.id);

      const fromS = from && typeof from === "string" ? from : "start";
      const toS = to && typeof to === "string" ? to : "end";
      const filename = `conversions_no-click-id_${fromS}_${toS}.csv`;

      if (ids.length === 0) {
        return sendCsvDownload(res, filename, csvHeaders, [], { nextCursor: null });
      }

      const convRows = await prisma.conversion.findMany({
        where: { id: { in: ids } },
        include: clickInclude,
      });
      const order = new Map(ids.map((id, i) => [id, i]));
      convRows.sort((a, b) => (order.get(a.id)! - order.get(b.id)!));

      const filtered = convRows.map((c) => mapConversionForApi(c));
      const dataRows = filtered.map((r) => [
        r.id,
        r.created_at,
        r.click_id,
        r.presell_id,
        r.origin,
        r.checkout_page,
        r.checkout_host,
        r.utm_source,
        r.utm_medium,
        r.utm_campaign,
        r.utm_term,
        r.utm_content,
        r.postback_campaign,
        r.keyword,
        r.commission,
        r.currency,
        r.platform,
        r.google_ads_sync,
        r.meta_capi_sync,
        r.tiktok_events_sync,
        r.has_gclid,
        r.gclid,
      ]);

      const last = slice[slice.length - 1]!;
      const nextCursor = hasMore ? encodeTimeIdCursor(new Date(last.created_at), last.id) : null;
      return sendCsvDownload(res, filename, csvHeaders, dataRows, { nextCursor });
    }

    if (wantCsv && !wantMissingGclid) {
      const decoded = typeof cursor === "string" ? decodeTimeIdCursor(cursor) : null;
      if (cursor && typeof cursor === "string" && !decoded) {
        return res.status(400).json({ error: "cursor inválido" });
      }

      const where = buildConversionWhere();
      if (decoded) {
        where.AND = [whereOlderThanTimeIdCursor(decoded)];
      }

      const pageSize = Math.min(Math.max(Number(limit) || 10000, 1), 10000);
      const rows = await prisma.conversion.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: pageSize + 1,
        include: clickInclude,
      });

      const hasMore = rows.length > pageSize;
      const page = hasMore ? rows.slice(0, pageSize) : rows;
      const filtered = page.map((c) => mapConversionForApi(c));

      const last = page.length > 0 ? page[page.length - 1]! : null;
      const nextCursor = hasMore && last ? encodeTimeIdCursor(last.createdAt, last.id) : null;

      const fromS = from && typeof from === "string" ? from : "start";
      const toS = to && typeof to === "string" ? to : "end";
      const filename = `conversions_${fromS}_${toS}.csv`;
      const dataRows = filtered.map((r) => [
        r.id,
        r.created_at,
        r.click_id,
        r.presell_id,
        r.origin,
        r.checkout_page,
        r.checkout_host,
        r.utm_source,
        r.utm_medium,
        r.utm_campaign,
        r.utm_term,
        r.utm_content,
        r.postback_campaign,
        r.keyword,
        r.commission,
        r.currency,
        r.platform,
        r.google_ads_sync,
        r.meta_capi_sync,
        r.tiktok_events_sync,
        r.has_gclid,
        r.gclid,
      ]);
      return sendCsvDownload(res, filename, csvHeaders, dataRows, { nextCursor });
    }

    const where = buildConversionWhere();
    const take = Math.min(Number(limit) || (wantMissingGclid ? 2000 : 200), wantMissingGclid ? 3000 : 500);

    const rows = await prisma.conversion.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      include: clickInclude,
    });

    const out = rows.map((c) => mapConversionForApi(c));
    const filtered = wantMissingGclid ? out.filter((r) => !r.has_gclid) : out;
    res.json(filtered);
  },

  async getDashboard(req: Request, res: Response) {
    const userId = billingUserId(req);
    const fromQ = req.query.from?.toString();
    const toQ = req.query.to?.toString();

    const endOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(23, 59, 59, 999);
      return x;
    };

    let rangeStart: Date;
    let rangeEnd: Date;
    if (fromQ && toQ) {
      rangeStart = new Date(fromQ);
      rangeStart.setHours(0, 0, 0, 0);
      rangeEnd = endOfDay(new Date(toQ));
      if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime()) || rangeStart > rangeEnd) {
        return res.status(400).json({ error: "Intervalo de datas inválido (use from e to em formato YYYY-MM-DD)" });
      }
    } else {
      rangeEnd = endOfDay(new Date());
      rangeStart = new Date(rangeEnd);
      rangeStart.setDate(rangeStart.getDate() - 14);
      rangeStart.setHours(0, 0, 0, 0);
    }

    try {
    const [aggRow, linkedRow, platformDistRow, chartRows, countryPerfRows, devicePerfRows, sourcePerfRows, keywordPerfRows] =
      await Promise.all([
      // Uma passagem na tabela: contagens + receita em metadata (evita findMany gigante + 502 no proxy).
      systemPrisma.$queryRaw<
        Array<{
          clicks: bigint;
          impressions: bigint;
          tracking_conversions: bigint;
          revenue_tracking: unknown;
        }>
      >(Prisma.sql`
        SELECT
          COUNT(*) FILTER (
            WHERE event_type::text = 'click'
              AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
              AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
          ) AS clicks,
          COUNT(*) FILTER (
            WHERE event_type::text = 'impression'
              AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
              AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
          ) AS impressions,
          COUNT(*) FILTER (
            WHERE event_type::text IN ('conversion', 'sale')
              AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
              AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
          ) AS tracking_conversions,
          COALESCE(
            SUM(
              CASE
                WHEN event_type::text IN ('conversion', 'sale')
                  AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
              AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
                  AND (metadata->>'value') IS NOT NULL
                  AND TRIM(metadata->>'value') ~ '^-?[0-9]+(\\.[0-9]*)?$'
                THEN (metadata->>'value')::double precision
                ELSE 0::double precision
              END
            ),
            0::double precision
          ) AS revenue_tracking
        FROM tracking_events
        WHERE user_id = ${userId}
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
      `),
      systemPrisma.$queryRaw<Array<{ cnt: bigint; revenue_sum: unknown }>>(Prisma.sql`
        SELECT
          COUNT(*)::bigint AS cnt,
          COALESCE(SUM(amount), 0) AS revenue_sum
        FROM conversions
        WHERE user_id = ${userId}
          AND status = 'approved'
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
      `),
      systemPrisma.$queryRaw<Array<{ cnt: bigint }>>(Prisma.sql`
        SELECT COUNT(DISTINCT LOWER(TRIM(metadata->>'platform')))::bigint AS cnt
        FROM conversions
        WHERE user_id = ${userId}
          AND status = 'approved'
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
          AND metadata IS NOT NULL
          AND TRIM(COALESCE(metadata->>'platform', '')) <> ''
      `),
      systemPrisma.$queryRaw<Array<{ day: Date; event_type: string; ct: bigint }>>(Prisma.sql`
        SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
               event_type::text AS event_type,
               COUNT(*)::bigint AS ct
        FROM tracking_events
        WHERE user_id = ${userId}
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
          AND event_type::text IN ('click', 'impression')
          AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
          /** chart "visitors" = cliques raiz (sem doble-count lander após rotador). */
          AND (
            event_type::text <> 'click'
            OR metadata->>'parent_rotator_click_id' IS NULL
          )
        GROUP BY 1, 2
        ORDER BY 1 ASC
      `),
      systemPrisma.$queryRaw<
        Array<{ country: string; clicks: bigint; sales: bigint; revenue: unknown }>
      >(Prisma.sql`
        SELECT
          COALESCE(${sqlVisitorCountry("te")}, '(sem país)') AS country,
          COUNT(*)::bigint AS clicks,
          COUNT(c.id)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM tracking_events te
        LEFT JOIN conversions c
          ON c.click_id = te.id
         AND c.user_id = te.user_id
         AND c.status = 'approved'
        WHERE te.user_id = ${userId}
          AND te.created_at >= ${rangeStart}
          AND te.created_at <= ${rangeEnd}
          AND te.event_type::text = 'click'
          AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
          AND te.metadata->>'parent_rotator_click_id' IS NULL
        GROUP BY 1
        ORDER BY revenue DESC, sales DESC, clicks DESC
        LIMIT 50
      `),
      systemPrisma.$queryRaw<
        Array<{ device: string; clicks: bigint; sales: bigint; revenue: unknown }>
      >(Prisma.sql`
        SELECT
          COALESCE(NULLIF(LOWER(TRIM(te.device)), ''), '(desconhecido)') AS device,
          COUNT(*)::bigint AS clicks,
          COUNT(c.id)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM tracking_events te
        LEFT JOIN conversions c
          ON c.click_id = te.id
         AND c.user_id = te.user_id
         AND c.status = 'approved'
        WHERE te.user_id = ${userId}
          AND te.created_at >= ${rangeStart}
          AND te.created_at <= ${rangeEnd}
          AND te.event_type::text = 'click'
          AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
          AND te.metadata->>'parent_rotator_click_id' IS NULL
        GROUP BY 1
        ORDER BY revenue DESC, sales DESC, clicks DESC
        LIMIT 20
      `),
      systemPrisma.$queryRaw<
        Array<{ source: string; clicks: bigint; sales: bigint; revenue: unknown }>
      >(Prisma.sql`
        SELECT
          COALESCE(
            NULLIF(TRIM(te.metadata->>'utm_source'), ''),
            NULLIF(TRIM(te.source), ''),
            '(sem fonte)'
          ) AS source,
          COUNT(*)::bigint AS clicks,
          COUNT(c.id)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM tracking_events te
        LEFT JOIN conversions c
          ON c.click_id = te.id
         AND c.user_id = te.user_id
         AND c.status = 'approved'
        WHERE te.user_id = ${userId}
          AND te.created_at >= ${rangeStart}
          AND te.created_at <= ${rangeEnd}
          AND te.event_type::text = 'click'
          AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
          AND te.metadata->>'parent_rotator_click_id' IS NULL
        GROUP BY 1
        ORDER BY revenue DESC, sales DESC, clicks DESC
        LIMIT 40
      `),
      systemPrisma.$queryRaw<
        Array<{ keyword: string; clicks: bigint; sales: bigint; revenue: unknown }>
      >(Prisma.sql`
        SELECT
          COALESCE(
            NULLIF(
              CASE
                WHEN TRIM(COALESCE(te.metadata->>'utm_term', '')) ~ '^\{[a-zA-Z0-9_.]+\}$' THEN NULL
                WHEN TRIM(COALESCE(te.metadata->>'utm_term', '')) ~ '^\{\{[a-zA-Z0-9_.]+\}\}$' THEN NULL
                WHEN TRIM(COALESCE(te.metadata->>'utm_term', '')) ~* '^%7B[a-zA-Z0-9_.]+%7D$' THEN NULL
                ELSE TRIM(te.metadata->>'utm_term')
              END,
              ''
            ),
            '(sem keyword)'
          ) AS keyword,
          COUNT(*)::bigint AS clicks,
          COUNT(c.id)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM tracking_events te
        LEFT JOIN conversions c
          ON c.click_id = te.id
         AND c.user_id = te.user_id
         AND c.status = 'approved'
        WHERE te.user_id = ${userId}
          AND te.created_at >= ${rangeStart}
          AND te.created_at <= ${rangeEnd}
          AND te.event_type::text = 'click'
          AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
          AND te.metadata->>'parent_rotator_click_id' IS NULL
        GROUP BY 1
        ORDER BY revenue DESC, sales DESC, clicks DESC
        LIMIT 40
      `),
    ]);

    const [checkoutCountryRows, offerRows, checkoutOfferRows, checkoutDayRows, conversionDayRows, unattributedSaleRow, rotatorArmPerfRows, salesByCountryRows, salesByDeviceRows, salesBySourceRows, salesByKeywordRows, salesByOfferRows] = await Promise.all([
      systemPrisma.$queryRaw<Array<{ country: string; checkouts: bigint }>>(Prisma.sql`
        SELECT
          COALESCE(
            ${sqlVisitorCountry("clk")},
            ${sqlVisitorCountry("lead")},
            '(sem país)'
          ) AS country,
          COUNT(*)::bigint AS checkouts
        FROM tracking_events lead
        LEFT JOIN tracking_events clk
          ON clk.user_id = lead.user_id
         AND clk.id::text = NULLIF(TRIM(COALESCE(lead.metadata->>'attributed_click_id', '')), '')
        WHERE lead.user_id = ${userId}
          AND lead.created_at >= ${rangeStart}
          AND lead.created_at <= ${rangeEnd}
          AND lead.event_type::text = 'lead'
          AND lead.metadata->>'funnel_step' = 'checkout'
          AND NOT COALESCE((lead.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((lead.metadata->>'exclude_from_kpi') = 'true', false)
        GROUP BY 1
      `),
      systemPrisma.$queryRaw<
        Array<{ presell_id: string; offer: string; clicks: bigint; sales: bigint; revenue: unknown }>
      >(Prisma.sql`
        SELECT
          COALESCE(p.id::text, '') AS presell_id,
          COALESCE(NULLIF(TRIM(p.title), ''), '(sem oferta)') AS offer,
          COUNT(*)::bigint AS clicks,
          COUNT(c.id)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM tracking_events te
        LEFT JOIN presell_pages p
          ON p.id = te.presell_page_id
         AND p.user_id = te.user_id
        LEFT JOIN conversions c
          ON c.click_id = te.id
         AND c.user_id = te.user_id
         AND c.status = 'approved'
        WHERE te.user_id = ${userId}
          AND te.created_at >= ${rangeStart}
          AND te.created_at <= ${rangeEnd}
          AND te.event_type::text = 'click'
          AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
          AND te.metadata->>'parent_rotator_click_id' IS NULL
        GROUP BY 1, 2
        ORDER BY clicks DESC, sales DESC
        LIMIT 40
      `),
      systemPrisma.$queryRaw<Array<{ presell_id: string; offer: string; checkouts: bigint }>>(Prisma.sql`
        SELECT
          COALESCE(p.id::text, '') AS presell_id,
          COALESCE(NULLIF(TRIM(p.title), ''), '(sem oferta)') AS offer,
          COUNT(*)::bigint AS checkouts
        FROM tracking_events lead
        LEFT JOIN tracking_events clk
          ON clk.user_id = lead.user_id
         AND clk.id::text = NULLIF(TRIM(COALESCE(lead.metadata->>'attributed_click_id', '')), '')
        LEFT JOIN presell_pages p
          ON p.id = COALESCE(clk.presell_page_id, lead.presell_page_id)
         AND p.user_id = lead.user_id
        WHERE lead.user_id = ${userId}
          AND lead.created_at >= ${rangeStart}
          AND lead.created_at <= ${rangeEnd}
          AND lead.event_type::text = 'lead'
          AND lead.metadata->>'funnel_step' = 'checkout'
          AND NOT COALESCE((lead.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((lead.metadata->>'exclude_from_kpi') = 'true', false)
        GROUP BY 1, 2
      `),
      systemPrisma.$queryRaw<Array<{ day: Date; ct: bigint }>>(Prisma.sql`
        SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
               COUNT(*)::bigint AS ct
        FROM tracking_events
        WHERE user_id = ${userId}
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
          AND event_type::text = 'lead'
          AND metadata->>'funnel_step' = 'checkout'
          AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      systemPrisma.$queryRaw<Array<{ day: Date; ct: bigint; rev: unknown }>>(Prisma.sql`
        SELECT (created_at AT TIME ZONE 'UTC')::date AS day,
               COUNT(*)::bigint AS ct,
               COALESCE(SUM(amount), 0) AS rev
        FROM conversions
        WHERE user_id = ${userId}
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
          AND status = 'approved'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      systemPrisma.$queryRaw<Array<{ sales: bigint; revenue: unknown }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS sales,
               COALESCE(SUM(amount), 0) AS revenue
        FROM conversions
        WHERE user_id = ${userId}
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
          AND status = 'approved'
          AND click_id IS NULL
      `),
      /** Braços do rotador + caps (dimensão Voluum-class). */
      systemPrisma.$queryRaw<
        Array<{
          arm_id: string;
          arm_label: string;
          rotator_name: string;
          max_clicks: number | null;
          clicks_delivered: number;
          clicks: bigint;
          sales: bigint;
          revenue: unknown;
        }>
      >(Prisma.sql`
        SELECT
          COALESCE(NULLIF(TRIM(te.metadata->>'rotator_arm_id'), ''), '(sem braço)') AS arm_id,
          COALESCE(
            NULLIF(TRIM(arm.label), ''),
            NULLIF(TRIM(te.metadata->>'rotator_arm_label'), ''),
            COALESCE(NULLIF(TRIM(te.metadata->>'rotator_arm_id'), ''), '(sem braço)')
          ) AS arm_label,
          COALESCE(NULLIF(TRIM(rot.name), ''), '(rotador)') AS rotator_name,
          arm.max_clicks AS max_clicks,
          COALESCE(arm.clicks_delivered, 0) AS clicks_delivered,
          COUNT(*)::bigint AS clicks,
          COUNT(c.id)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM tracking_events te
        LEFT JOIN traffic_rotator_arms arm
          ON arm.id::text = NULLIF(TRIM(te.metadata->>'rotator_arm_id'), '')
        LEFT JOIN traffic_rotators rot
          ON rot.id = arm.rotator_id
         AND rot.user_id = te.user_id
        LEFT JOIN conversions c
          ON c.user_id = te.user_id
         AND c.status = 'approved'
         AND (
           c.click_id = te.id
           OR c.click_id IN (
             SELECT child.id
             FROM tracking_events child
             WHERE child.user_id = te.user_id
               AND child.event_type::text = 'click'
               AND child.metadata->>'parent_rotator_click_id' = te.id::text
           )
         )
        WHERE te.user_id = ${userId}
          AND te.created_at >= ${rangeStart}
          AND te.created_at <= ${rangeEnd}
          AND te.event_type::text = 'click'
          AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
          AND NULLIF(TRIM(te.metadata->>'rotator_arm_id'), '') IS NOT NULL
          /** Só hops raiz do rotador — lander CTA herda arm_id via parent e não deve dobrar CVR. */
          AND te.metadata->>'parent_rotator_click_id' IS NULL
        GROUP BY 1, 2, 3, 4, 5
        ORDER BY clicks DESC, sales DESC
        LIMIT 40
      `).catch(() => [] as Array<{
        arm_id: string;
        arm_label: string;
        rotator_name: string;
        max_clicks: number | null;
        clicks_delivered: number;
        clicks: bigint;
        sales: bigint;
        revenue: unknown;
      }>),
      /** Vendas canónicas por dimensão (Conversion.createdAt) — fecha confiança vs totais. */
      systemPrisma.$queryRaw<Array<{ country: string; sales: bigint; revenue: unknown }>>(Prisma.sql`
        SELECT
          COALESCE(${sqlVisitorCountry("te")}, '(sem país)') AS country,
          COUNT(*)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM conversions c
        LEFT JOIN tracking_events te
          ON te.id = c.click_id
         AND te.user_id = c.user_id
        WHERE c.user_id = ${userId}
          AND c.status = 'approved'
          AND c.created_at >= ${rangeStart}
          AND c.created_at <= ${rangeEnd}
        GROUP BY 1
      `),
      systemPrisma.$queryRaw<Array<{ device: string; sales: bigint; revenue: unknown }>>(Prisma.sql`
        SELECT
          COALESCE(NULLIF(LOWER(TRIM(te.device)), ''), '(desconhecido)') AS device,
          COUNT(*)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM conversions c
        LEFT JOIN tracking_events te
          ON te.id = c.click_id
         AND te.user_id = c.user_id
        WHERE c.user_id = ${userId}
          AND c.status = 'approved'
          AND c.created_at >= ${rangeStart}
          AND c.created_at <= ${rangeEnd}
        GROUP BY 1
      `),
      systemPrisma.$queryRaw<Array<{ source: string; sales: bigint; revenue: unknown }>>(Prisma.sql`
        SELECT
          COALESCE(
            NULLIF(TRIM(te.metadata->>'utm_source'), ''),
            NULLIF(TRIM(te.source), ''),
            '(sem fonte)'
          ) AS source,
          COUNT(*)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM conversions c
        LEFT JOIN tracking_events te
          ON te.id = c.click_id
         AND te.user_id = c.user_id
        WHERE c.user_id = ${userId}
          AND c.status = 'approved'
          AND c.created_at >= ${rangeStart}
          AND c.created_at <= ${rangeEnd}
        GROUP BY 1
      `),
      systemPrisma.$queryRaw<Array<{ keyword: string; sales: bigint; revenue: unknown }>>(Prisma.sql`
        SELECT
          ${sqlClickKeywordBucket("te")} AS keyword,
          COUNT(*)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM conversions c
        LEFT JOIN tracking_events te
          ON te.id = c.click_id
         AND te.user_id = c.user_id
        WHERE c.user_id = ${userId}
          AND c.status = 'approved'
          AND c.created_at >= ${rangeStart}
          AND c.created_at <= ${rangeEnd}
        GROUP BY 1
      `),
      systemPrisma.$queryRaw<
        Array<{ presell_id: string; offer: string; sales: bigint; revenue: unknown }>
      >(Prisma.sql`
        SELECT
          COALESCE(p.id::text, '') AS presell_id,
          COALESCE(NULLIF(TRIM(p.title), ''), '(sem oferta)') AS offer,
          COUNT(*)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM conversions c
        LEFT JOIN presell_pages p
          ON p.id = c.presell_id
         AND p.user_id = c.user_id
        WHERE c.user_id = ${userId}
          AND c.status = 'approved'
          AND c.created_at >= ${rangeStart}
          AND c.created_at <= ${rangeEnd}
        GROUP BY 1, 2
      `),
    ]);

    /** Colunas de integração em `users` podem faltar na BD (P2022) — não pode derrubar o dashboard inteiro. */
    type PipelineUser = {
      googleAdsEnabled: boolean;
      googleAdsCustomerId: string | null;
      googleAdsConversionActionId: string | null;
      googleAdsLoginCustomerId: string | null;
      googleAdsRefreshToken: string | null;
      metaCapiEnabled: boolean;
      metaPixelId: string | null;
      metaAccessToken: string | null;
      tiktokEventsEnabled: boolean;
      tiktokPixelId: string | null;
      tiktokEventsAccessToken: string | null;
    };
    let pipelineUser: PipelineUser | null = null;
    try {
      pipelineUser = await systemPrisma.user.findUnique({
        where: { id: userId },
        select: {
          googleAdsEnabled: true,
          googleAdsCustomerId: true,
          googleAdsConversionActionId: true,
          googleAdsLoginCustomerId: true,
          googleAdsRefreshToken: true,
          metaCapiEnabled: true,
          metaPixelId: true,
          metaAccessToken: true,
          tiktokEventsEnabled: true,
          tiktokPixelId: true,
          tiktokEventsAccessToken: true,
        },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2022") {
        console.warn("[analytics.getDashboard] users.* integration columns missing (P2022); pipeline flags off");
      } else {
        throw e;
      }
    }

    const a = aggRow[0];
    const clicks = Number(a?.clicks ?? 0);
    const impressions = Number(a?.impressions ?? 0);
    const trackingConversions = Number(a?.tracking_conversions ?? 0);
    const revenueTracking = Number(a?.revenue_tracking ?? 0);

    const l = linkedRow[0];
    /** Fonte canónica de vendas/receita: postbacks aprovados (tabela conversions) — sem somar eventos tracking (evita 2×). */
    const linkedConvCount = Number(l?.cnt ?? 0);
    const revenueLinked = l?.revenue_sum != null ? Number(l.revenue_sum) : 0;
    const revenue = revenueLinked;
    const affiliatePlatformsCount = Number(platformDistRow[0]?.cnt ?? 0);
    const conversions = linkedConvCount;

    const chartMap: Record<string, { clicks: number; impressions: number; conversions: number }> = {};
    for (const row of chartRows) {
      const date =
        row.day instanceof Date ? row.day.toISOString().split("T")[0] : String(row.day).slice(0, 10);
      if (!chartMap[date]) chartMap[date] = { clicks: 0, impressions: 0, conversions: 0 };
      const n = Number(row.ct);
      if (row.event_type === "click") chartMap[date].clicks = n;
      if (row.event_type === "impression") chartMap[date].impressions = n;
    }

    const checkoutByDay = new Map<string, number>();
    for (const row of checkoutDayRows) {
      const date = row.day instanceof Date ? row.day.toISOString().split("T")[0] : String(row.day).slice(0, 10);
      checkoutByDay.set(date, Number(row.ct));
    }
    const conversionByDay = new Map<string, { count: number; revenue: number }>();
    for (const row of conversionDayRows) {
      const date = row.day instanceof Date ? row.day.toISOString().split("T")[0] : String(row.day).slice(0, 10);
      const revenue = Number(row.rev ?? 0);
      conversionByDay.set(date, {
        count: Number(row.ct),
        revenue: Number.isFinite(revenue) ? Math.round(revenue * 100) / 100 : 0,
      });
    }
    for (const date of [...checkoutByDay.keys(), ...conversionByDay.keys()]) {
      if (!chartMap[date]) chartMap[date] = { clicks: 0, impressions: 0, conversions: 0 };
    }

    const chart_data = Object.entries(chartMap)
      .map(([date, data]) => ({
        date,
        clicks: data.clicks,
        impressions: data.impressions,
        checkouts: checkoutByDay.get(date) ?? 0,
        conversions: conversionByDay.get(date)?.count ?? 0,
        sale_revenue: conversionByDay.get(date)?.revenue ?? 0,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const apiBase = publicApiBaseFromRequest(req);
    const trackApiBase = await trackApiBaseForUser(req, userId);
    const postbackToken = createPostbackToken(userId);

    const googleAdsLive = pipelineUser ? isGoogleAdsClickUploadReadyForUser(pipelineUser) : false;
    const metaCapiLive = pipelineUser ? isMetaCapiReadyForUser(pipelineUser) : false;
    const tiktokEventsLive = pipelineUser ? isTikTokEventsReadyForUser(pipelineUser) : false;

    let google_ads_metrics: {
      impressions: number;
      clicks: number;
      conversions: number;
      cost_micros: number;
      currency_code: string | null;
    } | null = null;
    let google_ads_metrics_error: string | null = null;

    if (pipelineUser && isGoogleAdsMetricsReadyForUser(pipelineUser)) {
      const g = await fetchGoogleAdsAccountMetrics({
        user: pipelineUser,
        from: rangeStart,
        to: rangeEnd,
      });
      if (g.ok) {
        google_ads_metrics = g.metrics;
      } else {
        google_ads_metrics_error = g.error;
      }
    }

    const unattributedSales = Number(unattributedSaleRow[0]?.sales ?? 0);
    const unattributedRevenue = Number(unattributedSaleRow[0]?.revenue ?? 0);

    const checkoutByCountry = new Map(checkoutCountryRows.map((row) => [row.country, Number(row.checkouts)]));
    const countryMerged = mergeDimensionClicksWithSales(
      countryPerfRows.map((row) => ({ key: row.country, clicks: Number(row.clicks) })),
      salesByCountryRows.map((row) => ({
        key: row.country,
        sales: Number(row.sales),
        revenue: Number(row.revenue ?? 0),
      })),
    );
    const country_performance = countryMerged.map((row) => {
      const checkouts = checkoutByCountry.get(row.key) ?? 0;
      checkoutByCountry.delete(row.key);
      return {
        country: row.key,
        clicks: row.clicks,
        checkouts,
        sales: row.sales,
        revenue: Math.round(row.revenue * 100) / 100,
        epc: row.clicks > 0 ? Math.round((row.revenue / row.clicks) * 10000) / 10000 : null,
        cvr: row.clicks > 0 ? Math.round((row.sales / row.clicks) * 10000) / 100 : null,
      };
    });
    for (const [country, checkouts] of checkoutByCountry) {
      if (checkouts <= 0) continue;
      country_performance.push({
        country,
        clicks: 0,
        checkouts,
        sales: 0,
        revenue: 0,
        epc: null,
        cvr: null,
      });
    }
    country_performance.sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || b.clicks - a.clicks);
    const checkout_visitors = country_performance.reduce((n, row) => n + row.checkouts, 0);

    const checkoutByOffer = new Map(
      checkoutOfferRows.map((row) => [row.presell_id || row.offer, { offer: row.offer, checkouts: Number(row.checkouts) }]),
    );
    const offerClickByKey = new Map<string, { offer: string; clicks: number }>();
    for (const row of offerRows) {
      const key = row.presell_id || row.offer;
      const prev = offerClickByKey.get(key);
      offerClickByKey.set(key, {
        offer: row.offer,
        clicks: (prev?.clicks ?? 0) + Number(row.clicks),
      });
    }
    const offerSaleByKey = new Map<string, { offer: string; sales: number; revenue: number }>();
    for (const row of salesByOfferRows) {
      const key = row.presell_id || row.offer;
      const prev = offerSaleByKey.get(key);
      offerSaleByKey.set(key, {
        offer: row.offer,
        sales: (prev?.sales ?? 0) + Number(row.sales),
        revenue: Math.round(((prev?.revenue ?? 0) + Number(row.revenue ?? 0)) * 100) / 100,
      });
    }
    const offerKeys = new Set([...offerClickByKey.keys(), ...offerSaleByKey.keys()]);
    const offer_performance = [...offerKeys].map((key) => {
      const clicksD = offerClickByKey.get(key)?.clicks ?? 0;
      const salesD = offerSaleByKey.get(key)?.sales ?? 0;
      const revD = offerSaleByKey.get(key)?.revenue ?? 0;
      const offer = offerSaleByKey.get(key)?.offer ?? offerClickByKey.get(key)?.offer ?? "(sem oferta)";
      const checkouts = checkoutByOffer.get(key)?.checkouts ?? 0;
      checkoutByOffer.delete(key);
      return {
        presell_id: key || null,
        offer,
        clicks: clicksD,
        checkouts,
        sales: salesD,
        revenue: Math.round(revD * 100) / 100,
        epc: clicksD > 0 ? Math.round((revD / clicksD) * 10000) / 10000 : null,
        cvr: clicksD > 0 ? Math.round((salesD / clicksD) * 10000) / 100 : null,
      };
    });
    for (const [key, extra] of checkoutByOffer) {
      if (extra.checkouts <= 0) continue;
      offer_performance.push({
        presell_id: key || null,
        offer: extra.offer,
        clicks: 0,
        checkouts: extra.checkouts,
        sales: 0,
        revenue: 0,
        epc: null,
        cvr: null,
      });
    }
    offer_performance.sort((a, b) => b.clicks - a.clicks || b.checkouts - a.checkouts || b.revenue - a.revenue);

    const deviceMerged = mergeDimensionClicksWithSales(
      devicePerfRows.map((row) => ({ key: row.device, clicks: Number(row.clicks) })),
      salesByDeviceRows.map((row) => ({
        key: row.device,
        sales: Number(row.sales),
        revenue: Number(row.revenue ?? 0),
      })),
    );
    const device_performance = deviceMerged
      .map((row) => ({
        device: row.key,
        clicks: row.clicks,
        sales: row.sales,
        revenue: Math.round(row.revenue * 100) / 100,
        epc: row.clicks > 0 ? Math.round((row.revenue / row.clicks) * 10000) / 10000 : null,
        cvr: row.clicks > 0 ? Math.round((row.sales / row.clicks) * 10000) / 100 : null,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || b.clicks - a.clicks);

    const sourceMerged = mergeDimensionClicksWithSales(
      sourcePerfRows.map((row) => ({ key: row.source, clicks: Number(row.clicks) })),
      salesBySourceRows.map((row) => ({
        key: row.source,
        sales: Number(row.sales),
        revenue: Number(row.revenue ?? 0),
      })),
    );
    const source_performance = sourceMerged
      .map((row) => ({
        source: row.key,
        clicks: row.clicks,
        sales: row.sales,
        revenue: Math.round(row.revenue * 100) / 100,
        epc: row.clicks > 0 ? Math.round((row.revenue / row.clicks) * 10000) / 10000 : null,
        cvr: row.clicks > 0 ? Math.round((row.sales / row.clicks) * 10000) / 100 : null,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || b.clicks - a.clicks);

    let rotator_arm_performance: Array<{
      arm_id: string;
      arm_label: string;
      rotator_name: string;
      max_clicks: number | null;
      clicks_delivered: number;
      cap_remaining: number | null;
      cap_pct: number | null;
      clicks: number;
      sales: number;
      revenue: number;
      cost: number | null;
      profit: number | null;
      roas: number | null;
      epc: number | null;
      cvr: number | null;
    }> = rotatorArmPerfRows.map((row) => {
      const clicksD = Number(row.clicks);
      const salesD = Number(row.sales);
      const revD = Number(row.revenue ?? 0);
      const maxCap = row.max_clicks != null ? Number(row.max_clicks) : null;
      const delivered = Number(row.clicks_delivered ?? 0);
      const cap_remaining =
        maxCap != null && Number.isFinite(maxCap) ? Math.max(0, maxCap - delivered) : null;
      const cap_pct =
        maxCap != null && maxCap > 0
          ? Math.min(100, Math.round((delivered / maxCap) * 1000) / 10)
          : null;
      return {
        arm_id: row.arm_id,
        arm_label: row.arm_label,
        rotator_name: row.rotator_name,
        max_clicks: maxCap,
        clicks_delivered: delivered,
        cap_remaining,
        cap_pct,
        clicks: clicksD,
        sales: salesD,
        revenue: Math.round(revD * 100) / 100,
        cost: null as number | null,
        profit: null as number | null,
        roas: null as number | null,
        epc: clicksD > 0 ? Math.round((revD / clicksD) * 10000) / 10000 : null,
        cvr: clicksD > 0 ? Math.round((salesD / clicksD) * 10000) / 100 : null,
      };
    });

    /** Rollup por rotador (pai) — mesma JOIN de vendas que braços; só hops raiz. */
    let rotator_performance: Array<{
      rotator_id: string;
      rotator_name: string;
      clicks: number;
      sales: number;
      revenue: number;
      cost: number | null;
      profit: number | null;
      roas: number | null;
      epc: number | null;
      cvr: number | null;
    }> = [];
    let entry_clicks = clicks;
    try {
      const [rotatorPerfRows, entryRows] = await Promise.all([
        systemPrisma.$queryRaw<
          Array<{
            rotator_id: string;
            rotator_name: string;
            clicks: bigint;
            sales: bigint;
            revenue: unknown;
          }>
        >(Prisma.sql`
          SELECT
            COALESCE(NULLIF(TRIM(te.metadata->>'rotator_id'), ''), '(sem rotador)') AS rotator_id,
            COALESCE(NULLIF(TRIM(rot.name), ''), COALESCE(NULLIF(TRIM(te.metadata->>'rotator_id'), ''), '(sem rotador)')) AS rotator_name,
            COUNT(*)::bigint AS clicks,
            COUNT(c.id)::bigint AS sales,
            COALESCE(SUM(c.amount), 0) AS revenue
          FROM tracking_events te
          LEFT JOIN traffic_rotators rot
            ON rot.id::text = NULLIF(TRIM(te.metadata->>'rotator_id'), '')
           AND rot.user_id = te.user_id
          LEFT JOIN conversions c
            ON c.user_id = te.user_id
           AND c.status = 'approved'
           AND (
             c.click_id = te.id
             OR c.click_id IN (
               SELECT child.id
               FROM tracking_events child
               WHERE child.user_id = te.user_id
                 AND child.event_type::text = 'click'
                 AND child.metadata->>'parent_rotator_click_id' = te.id::text
             )
           )
          WHERE te.user_id = ${userId}
            AND te.created_at >= ${rangeStart}
            AND te.created_at <= ${rangeEnd}
            AND te.event_type::text = 'click'
            AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
            AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
            AND NULLIF(TRIM(te.metadata->>'rotator_id'), '') IS NOT NULL
            AND te.metadata->>'parent_rotator_click_id' IS NULL
          GROUP BY 1, 2
          ORDER BY clicks DESC, sales DESC
          LIMIT 40
        `),
        systemPrisma.$queryRaw<Array<{ entry_clicks: bigint }>>(Prisma.sql`
          SELECT COUNT(*)::bigint AS entry_clicks
          FROM tracking_events te
          WHERE te.user_id = ${userId}
            AND te.created_at >= ${rangeStart}
            AND te.created_at <= ${rangeEnd}
            AND te.event_type::text = 'click'
            AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
            AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
            AND te.metadata->>'parent_rotator_click_id' IS NULL
        `),
      ]);
      rotator_performance = rotatorPerfRows.map((row) => {
        const clicksD = Number(row.clicks);
        const salesD = Number(row.sales);
        const revD = Number(row.revenue ?? 0);
        return {
          rotator_id: row.rotator_id,
          rotator_name: row.rotator_name,
          clicks: clicksD,
          sales: salesD,
          revenue: Math.round(revD * 100) / 100,
          cost: null as number | null,
          profit: null as number | null,
          roas: null as number | null,
          epc: clicksD > 0 ? Math.round((revD / clicksD) * 10000) / 10000 : null,
          cvr: clicksD > 0 ? Math.round((salesD / clicksD) * 10000) / 100 : null,
        };
      });
      entry_clicks = Number(entryRows[0]?.entry_clicks ?? clicks);
    } catch (e) {
      console.warn("[analytics.getDashboard] rotator_performance / entry_clicks", e);
    }

    /** Compat: mapa simples de cliques por país (UI antiga / Home). */
    const clicks_by_country = country_performance.map((row) => {
      const raw = row.country?.trim();
      if (!raw || raw === "(sem país)") return { country_code: null as string | null, clicks: row.clicks };
      const u = raw.toUpperCase();
      const country_code = u.length === 2 && /^[A-Z]{2}$/.test(u) ? u : null;
      return { country_code, clicks: row.clicks };
    });

    const keywordMerged = mergeDimensionClicksWithSales(
      keywordPerfRows.map((row) => ({ key: row.keyword, clicks: Number(row.clicks) })),
      salesByKeywordRows.map((row) => ({
        key: row.keyword,
        sales: Number(row.sales),
        revenue: Number(row.revenue ?? 0),
      })),
    );
    const keyword_performance = keywordMerged
      .map((row) => ({
        keyword: row.key,
        clicks: row.clicks,
        sales: row.sales,
        revenue: Math.round(row.revenue * 100) / 100,
        cost: null as number | null,
        profit: null as number | null,
        roas: null as number | null,
        epc: row.clicks > 0 ? Math.round((row.revenue / row.clicks) * 10000) / 10000 : null,
        cvr: row.clicks > 0 ? Math.round((row.sales / row.clicks) * 10000) / 100 : null,
      }))
      .sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || b.clicks - a.clicks);

    /** Junta custo: preferir tabela diária persistida; fallback GAQL live. */
    try {
      const persistedKw = await sumPersistedKeywordCosts({
        userId,
        from: rangeStart,
        to: rangeEnd,
      });
      if (persistedKw.size > 0) {
        for (const row of keyword_performance) {
          if (row.keyword === "(sem keyword)") continue;
          const cost = persistedKw.get(row.keyword.trim().toLowerCase());
          if (cost == null) continue;
          row.cost = Math.round(cost * 100) / 100;
          row.profit = Math.round((row.revenue - cost) * 100) / 100;
          row.roas = cost > 0 ? Math.round((row.revenue / cost) * 100) / 100 : null;
        }
        keyword_performance.sort((a, b) => (b.profit ?? b.revenue) - (a.profit ?? a.revenue));
      } else if (pipelineUser && isGoogleAdsMetricsReadyForUser(pipelineUser)) {
        const kwG = await fetchGoogleAdsKeywordInsights({
          user: pipelineUser,
          from: rangeStart,
          to: rangeEnd,
        });
        if (kwG.ok && kwG.rows.length) {
          const costByKw = new Map<string, number>();
          for (const r of kwG.rows) {
            const key = (r.keyword || "").trim().toLowerCase();
            if (!key || key === "—") continue;
            const euros = (Number(r.cost_micros) || 0) / 1_000_000;
            costByKw.set(key, (costByKw.get(key) || 0) + euros);
          }
          for (const row of keyword_performance) {
            if (row.keyword === "(sem keyword)") continue;
            const cost = costByKw.get(row.keyword.trim().toLowerCase());
            if (cost == null) continue;
            row.cost = Math.round(cost * 100) / 100;
            row.profit = Math.round((row.revenue - cost) * 100) / 100;
            row.roas = cost > 0 ? Math.round((row.revenue / cost) * 100) / 100 : null;
          }
          keyword_performance.sort((a, b) => (b.profit ?? b.revenue) - (a.profit ?? a.revenue));
        }
      }
    } catch (e) {
      console.warn("[analytics.getDashboard] keyword cost join falhou", e);
    }

    /** P&L por ad group (utm_content ≈ nome do grupo / custo Google ad_group). */
    let ad_group_performance: Array<{
      ad_group: string;
      clicks: number;
      sales: number;
      revenue: number;
      cost: number | null;
      profit: number | null;
      roas: number | null;
    }> = [];
    try {
      const agRows = await systemPrisma.$queryRaw<
        Array<{ ad_group: string; clicks: bigint; sales: bigint; revenue: unknown }>
      >(Prisma.sql`
        SELECT
          COALESCE(
            NULLIF(
              CASE
                WHEN TRIM(COALESCE(te.metadata->>'utm_content', '')) ~ '^\{[a-zA-Z0-9_.]+\}$' THEN NULL
                WHEN TRIM(COALESCE(te.metadata->>'utm_content', '')) ~ '^\{\{[a-zA-Z0-9_.]+\}\}$' THEN NULL
                WHEN TRIM(COALESCE(te.metadata->>'utm_content', '')) ~* '^%7B[a-zA-Z0-9_.]+%7D$' THEN NULL
                ELSE TRIM(te.metadata->>'utm_content')
              END,
              ''
            ),
            '(sem ad group)'
          ) AS ad_group,
          COUNT(*)::bigint AS clicks,
          COUNT(c.id)::bigint AS sales,
          COALESCE(SUM(c.amount), 0) AS revenue
        FROM tracking_events te
        LEFT JOIN conversions c
          ON c.click_id = te.id
         AND c.user_id = te.user_id
         AND c.status = 'approved'
        WHERE te.user_id = ${userId}
          AND te.created_at >= ${rangeStart}
          AND te.created_at <= ${rangeEnd}
          AND te.event_type::text = 'click'
          AND NOT COALESCE((te.metadata->>'is_bot') = 'true', false)
          AND NOT COALESCE((te.metadata->>'exclude_from_kpi') = 'true', false)
          AND te.metadata->>'parent_rotator_click_id' IS NULL
        GROUP BY 1
        ORDER BY revenue DESC
        LIMIT 40
      `);
      const costAg = await sumPersistedAdGroupCosts({
        userId,
        from: rangeStart,
        to: rangeEnd,
      });
      ad_group_performance = agRows.map((row) => {
        const clicksAg = Number(row.clicks);
        const salesAg = Number(row.sales);
        const revAg = Number(row.revenue ?? 0);
        const cost =
          row.ad_group === "(sem ad group)"
            ? null
            : costAg.get(row.ad_group.trim().toLowerCase()) ?? null;
        const costR = cost != null ? Math.round(cost * 100) / 100 : null;
        return {
          ad_group: row.ad_group,
          clicks: clicksAg,
          sales: salesAg,
          revenue: Math.round(revAg * 100) / 100,
          cost: costR,
          profit: costR != null ? Math.round((revAg - costR) * 100) / 100 : null,
          roas: costR != null && costR > 0 ? Math.round((revAg / costR) * 100) / 100 : null,
        };
      });
    } catch (e) {
      console.warn("[analytics.getDashboard] ad_group_performance", e);
    }

    /** Quota de cliques do plano (mês civil UTC) — barra real nos Relatórios. Soft-cap: track nunca bloqueia. */
    let click_quota: {
      used: number;
      max: number | null;
      percent: number | null;
      over_limit: boolean;
      soft_cap: boolean;
    } = { used: 0, max: null, percent: null, over_limit: false, soft_cap: true };
    try {
      const [used, sub] = await Promise.all([
        countPlanClicksThisMonth(userId),
        systemPrisma.subscription.findUnique({
          where: { userId },
          include: { plan: { select: { maxClicksPerMonth: true } } },
        }),
      ]);
      const max = sub?.plan?.maxClicksPerMonth ?? null;
      const over = max != null && used >= max;
      click_quota = {
        used,
        max,
        percent:
          max == null ? null : max === 0 ? 100 : Math.min(100, Math.round((used / max) * 1000) / 10),
        over_limit: over,
        soft_cap: true,
      };
    } catch (e) {
      console.warn("[analytics.getDashboard] click_quota indisponível", e);
    }

    /** Observabilidade: conversões com envio Google/Meta/TikTok falhado ou sem click-id (7d UTC). */
    const syncHealthStart = new Date();
    syncHealthStart.setUTCDate(syncHealthStart.getUTCDate() - 7);
    syncHealthStart.setUTCHours(0, 0, 0, 0);
    const [sync_health, sync_queue] = await Promise.all([
      loadSyncHealth({
        userId,
        since: syncHealthStart,
        periodDays: 7,
      }),
      loadSyncQueueHealth({
        userId,
        since: syncHealthStart,
        periodDays: 7,
      }),
    ]);

    /** Media buyer: lucro = receita − gasto. Preferir custo Google do período; senão soma de gastos manuais. */
    let manualSpendTotal = 0;
    try {
      const spendAgg = await systemPrisma.$queryRaw<Array<{ total: unknown }>>(Prisma.sql`
        SELECT COALESCE(SUM(spend_amount), 0) AS total
        FROM affiliate_campaigns
        WHERE user_id = ${userId}
          AND spend_amount IS NOT NULL
      `);
      manualSpendTotal = Number(spendAgg[0]?.total ?? 0);
    } catch (e) {
      console.warn("[analytics.getDashboard] spend_amount indisponível (migração?)", e);
    }

    const googleSpendLive =
      google_ads_metrics != null && Number.isFinite(google_ads_metrics.cost_micros)
        ? google_ads_metrics.cost_micros / 1_000_000
        : null;

    let persisted = { total: 0, by_platform: {} as Record<string, number> };
    try {
      persisted = await sumPersistedSpend({ userId, from: rangeStart, to: rangeEnd });
    } catch (e) {
      console.warn("[analytics.getDashboard] persisted spend", e);
    }

    let spend: number | null = null;
    let spend_source: "persisted" | "google_ads" | "manual" | "none" = "none";
    let spend_currency: string | null = null;
    let spend_by_platform: Record<string, number> | null = null;
    /** Gasto manual na campanha é lifetime — não misturar com receita do período (mentiria ROAS/CPA). */
    let manual_spend_lifetime: number | null = null;
    if (persisted.total > 0) {
      const persistedGoogle = Number(persisted.by_platform.google_ads ?? 0);
      const liveG = googleSpendLive != null && googleSpendLive > 0 ? googleSpendLive : 0;
      /**
       * Sync horário só cobre ~7–14 dias. Se o GAQL live do intervalo pedido
       * trouxer mais Google do que o persistido, substitui a fatia Google
       * (evita ROAS inflacionado em ranges longos com sync parcial).
       */
      if (liveG > persistedGoogle + 0.01) {
        const other = Math.max(0, persisted.total - persistedGoogle);
        spend = Math.round((liveG + other) * 100) / 100;
        spend_by_platform = {
          ...persisted.by_platform,
          google_ads: Math.round(liveG * 100) / 100,
        };
        spend_source = other > 0.01 ? "persisted" : "google_ads";
      } else {
        spend = persisted.total;
        spend_source = "persisted";
        spend_by_platform = persisted.by_platform;
      }
      spend_currency = google_ads_metrics?.currency_code ?? "USD";
    } else if (googleSpendLive != null && googleSpendLive > 0) {
      spend = Math.round(googleSpendLive * 100) / 100;
      spend_source = "google_ads";
      spend_currency = google_ads_metrics?.currency_code ?? "USD";
      spend_by_platform = { google_ads: spend };
    } else if (manualSpendTotal > 0) {
      manual_spend_lifetime = Math.round(manualSpendTotal * 100) / 100;
      spend_source = "manual";
      spend_currency = "USD";
    }

    /** CVR/EPC do media buyer usam visitantes raiz (entry_clicks), não hops pós-rotador. */
    const mb = computePerf({
      clicks: entry_clicks,
      conversions,
      revenue,
      spend,
    });
    const mediaBuyerAlerts = buildMediaBuyerAlerts({
      clicks: entry_clicks,
      conversions,
      revenue,
      spend,
      spendSource: spend_source,
      googleError: google_ads_metrics_error,
    });
    if (spend_source === "manual" && manual_spend_lifetime != null) {
      mediaBuyerAlerts.unshift({
        code: "manual_spend_lifetime",
        severity: "warning",
        title: "Gasto manual fora do período",
        detail: `Há ${manual_spend_lifetime.toFixed(2)} ${spend_currency ?? "USD"} indicados nas campanhas (total acumulado). Lucro/ROAS/CPA do período usam custo sincronizado (Google/Meta/TikTok) ou Google Ads live do mesmo intervalo — não este total lifetime. Actualize custos em Integrações → Custos automáticos ou ligue o Google Ads.`,
      });
    }
    let account_health: Awaited<ReturnType<typeof buildAccountHealth>> | null = null;
    try {
      const [macroRow] = await systemPrisma.$queryRaw<Array<{ ct: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS ct
        FROM tracking_events
        WHERE user_id = ${userId}
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
          AND event_type::text = 'click'
          AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
              AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
          AND (
            TRIM(COALESCE(metadata->>'utm_term', '')) ~ '^\{[a-zA-Z0-9_.]+\}$'
            OR TRIM(COALESCE(metadata->>'utm_content', '')) ~ '^\{[a-zA-Z0-9_.]+\}$'
            OR TRIM(COALESCE(metadata->>'utm_term', '')) ~* '^%7B[a-zA-Z0-9_.]+%7D$'
            OR TRIM(COALESCE(metadata->>'utm_content', '')) ~* '^%7B[a-zA-Z0-9_.]+%7D$'
          )
      `);
      const macroClicks = Number(macroRow?.ct ?? 0);
      if (macroClicks > 0) {
        mediaBuyerAlerts.unshift({
          code: "unreplaced_ad_macros",
          severity: "warning",
          title: "Macros Google não substituídas",
          detail: `${macroClicks} clique(s) chegaram com {keyword}/{creative} literal. As macros só expandem quando o visitante clica no anúncio no Google Ads — testes manuais do link e URLs com %7Bkeyword%7D não contam como keyword real. Nos relatórios esses cliques passam a «(sem keyword)».`,
        });
      }

      const [softPassRow] = await systemPrisma.$queryRaw<Array<{ ct: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS ct
        FROM tracking_events
        WHERE user_id = ${userId}
          AND created_at >= ${rangeStart}
          AND created_at <= ${rangeEnd}
          AND event_type::text = 'click'
          AND COALESCE((metadata->>'guard_soft_pass') = 'true', false)
      `);
      const softPassClicks = Number(softPassRow?.ct ?? 0);
      if (softPassClicks > 0) {
        mediaBuyerAlerts.unshift({
          code: "guard_soft_pass",
          severity: "info",
          title: "Protecções em soft-pass",
          detail: `${softPassClicks} clique(s) antigos foram à oferta com soft-pass (proxy, limite ou whitelist). Os bloqueios novos não criam clique nem abrem o hoplink.`,
        });
      }

      account_health = await buildAccountHealth({
        userId,
        rangeStart,
        rangeEnd,
        pipelineUser,
        macroClicksInPeriod: macroClicks,
      });
      if (account_health.attribution.unattributed_sales > 0) {
        mediaBuyerAlerts.unshift({
          code: "unattributed_sales",
          severity: "warning",
          title: "Vendas sem campanha",
          detail: `${account_health.attribution.unattributed_sales} venda(s) aprovada(s) entram na receita, mas não em campanha nem palavra-chave. O clique saiu para a oferta sem o identificador que a rede devolve.`,
        });
      }
    } catch (e) {
      console.warn("[analytics.getDashboard] macro/health", e);
    }

    let compare:
      | {
          period: { from: string; to: string };
          clicks: number;
          conversions: number;
          revenue: number;
          delta: { clicks_pct: number | null; conversions_pct: number | null; revenue_pct: number | null };
        }
      | null = null;
    const compareFromQ = req.query.compare_from?.toString();
    const compareToQ = req.query.compare_to?.toString();
    if (compareFromQ && compareToQ) {
      try {
        const cStart = new Date(compareFromQ);
        cStart.setHours(0, 0, 0, 0);
        const cEnd = new Date(compareToQ);
        cEnd.setHours(23, 59, 59, 999);
        if (!Number.isNaN(cStart.getTime()) && !Number.isNaN(cEnd.getTime()) && cStart <= cEnd) {
          const snap = await loadPeriodSnapshot({ userId, rangeStart: cStart, rangeEnd: cEnd });
          const pct = (cur: number, prev: number) =>
            prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : cur > 0 ? 100 : null;
          compare = {
            period: { from: compareFromQ, to: compareToQ },
            ...snap,
            delta: {
              clicks_pct: pct(entry_clicks, snap.clicks),
              conversions_pct: pct(conversions, snap.conversions),
              revenue_pct: pct(revenue, snap.revenue),
            },
          };
        }
      } catch (e) {
        console.warn("[analytics.getDashboard] compare", e);
      }
    }

    const media_buyer = {
      spend,
      spend_source,
      spend_currency,
      spend_by_platform,
      manual_spend_lifetime,
      revenue: mb.revenue,
      profit: mb.profit,
      /** Lucro/ROAS só com gasto sincronizado do período — nunca gasto manual lifetime. */
      profit_uses_period_spend: spend_source === "persisted" || spend_source === "google_ads",
      roas: mb.roas,
      cpa: mb.cpa,
      epc: mb.epc,
      conversion_rate: mb.conversion_rate,
      alerts: mediaBuyerAlerts,
    };

    /** ROI por rotador/braço: fatia do custo do período ∝ cliques raiz (sem inventar). */
    const periodSpendForRotators =
      spend_source === "persisted" || spend_source === "google_ads" ? spend : null;
    rotator_performance = allocatePeriodSpendByClicks(
      rotator_performance,
      periodSpendForRotators,
      entry_clicks,
    );
    rotator_arm_performance = allocatePeriodSpendByClicks(
      rotator_arm_performance,
      periodSpendForRotators,
      entry_clicks,
    );

    /** Taxa de conversão / CTR canónicas = visitantes raiz (alinhadas a entry_clicks e media_buyer). */
    const entryConversionRate = entry_clicks > 0 ? (conversions / entry_clicks) * 100 : 0;
    const entryCtr = impressions > 0 ? (entry_clicks / impressions) * 100 : 0;

    res.json({
      total_clicks: clicks,
      /** Cliques raiz (sem parent_rotator_click_id) — evita doble-count lander após rotador. */
      entry_clicks,
      total_hops: clicks,
      total_impressions: impressions,
      /** Alias histórico: igual a vendas aprovadas (postback). */
      total_conversions: conversions,
      ctr: Math.round(entryCtr * 100) / 100,
      conversion_rate: Math.round(entryConversionRate * 100) / 100,
      revenue: Math.round(revenue * 100) / 100,
      /** Fonte canónica de receita: sempre tabela `conversions` (status approved). */
      revenue_source: "conversion" as const,
      /** Vendas aprovadas (postbacks / tabela conversions) — fonte de verdade. */
      approved_sales_count: linkedConvCount,
      /**
       * Telemetria TrackingEvent(conversion|sale) — NÃO é receita canónica.
       * Não usar para P&L, ROAS, CSV financeiro nem comissões.
       */
      tracking_conversion_events: trackingConversions,
      tracking_conversion_revenue: Math.round(revenueTracking * 100) / 100,
      tracking_conversion_is_telemetry_only: true as const,
      /** Plataformas de afiliado distintas (metadata.platform) com pelo menos uma venda no período. */
      affiliate_platforms_count: affiliatePlatformsCount,
      chart_data,
      period: {
        from: rangeStart.toISOString().split("T")[0],
        to: rangeEnd.toISOString().split("T")[0],
        timezone: "UTC",
      },
      compare,
      account_health,
      tracking_install: {
        user_id: userId,
        embed_js_url: `${trackApiBase}/track/v2/trk.min.js`,
        csv_upload_url: postbackToken
          ? `${trackApiBase}/track/conversions/csv?token=${encodeURIComponent(postbackToken)}`
          : null,
        affiliate_webhook_path: "/integrations/affiliate-webhook",
        google_ads_postback_path: "/track/postback/google-ads",
      },
      tracking_pipeline: {
        click_tracking: true,
        campaign_tracking: true,
        sale_tracking: true,
        google_ads_integration: googleAdsLive,
        google_ads_api_env_configured: Boolean(getGoogleAdsApiClientConfigFromEnv()),
        google_ads_metrics_available: pipelineUser ? isGoogleAdsMetricsReadyForUser(pipelineUser) : false,
        meta_capi_integration: metaCapiLive,
        tiktok_events_integration: tiktokEventsLive,
      },
      google_ads_metrics,
      google_ads_metrics_error,
      clicks_by_country,
      checkout_visitors,
      country_performance,
      offer_performance,
      device_performance,
      source_performance,
      rotator_arm_performance,
      rotator_performance,
      keyword_performance,
      ad_group_performance,
      click_quota,
      sync_health,
      /** Fila conversion_sync_jobs (pending/dead) — go-live observável. */
      sync_queue,
      media_buyer,
      /**
       * Confiança comercial: Σ vendas/receita por dimensão = total approved do período.
       * Não inventa funil — só prova que keyword/país/dispositivo/fonte/oferta batem com o ledger.
       */
      ledger_truth: {
        expected_sales: conversions,
        expected_revenue: Math.round(revenue * 100) / 100,
        unattributed_sales: unattributedSales,
        unattributed_revenue: Math.round(unattributedRevenue * 100) / 100,
        country: reconcileDimensionAgainstLedger(country_performance, {
          sales: conversions,
          revenue,
        }),
        keyword: reconcileDimensionAgainstLedger(keyword_performance, {
          sales: conversions,
          revenue,
        }),
        device: reconcileDimensionAgainstLedger(device_performance, {
          sales: conversions,
          revenue,
        }),
        source: reconcileDimensionAgainstLedger(source_performance, {
          sales: conversions,
          revenue,
        }),
        offer: reconcileDimensionAgainstLedger(offer_performance, {
          sales: conversions,
          revenue,
        }),
      },
    });
    } catch (e) {
      console.error("[analytics.getDashboard]", e);
      return res.status(503).json({
        error: "O painel de analytics não está disponível de momento. Tente novamente dentro de alguns instantes.",
        code: "dashboard_unavailable",
      });
    }
  },

  /**
   * Relatórios Google Ads (GAQL): palavras-chave, termos de pesquisa, demografia.
   * Mesmo intervalo `from`/`to` (YYYY-MM-DD) para os três blocos; dados em tempo real da API (sem cache).
   */
  async getGoogleAdsInsights(req: Request, res: Response) {
    const userId = billingUserId(req);
    const fromQ = req.query.from?.toString();
    const toQ = req.query.to?.toString();

    const endOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(23, 59, 59, 999);
      return x;
    };

    let rangeStart: Date;
    let rangeEnd: Date;
    if (fromQ && toQ) {
      rangeStart = new Date(fromQ);
      rangeStart.setHours(0, 0, 0, 0);
      rangeEnd = endOfDay(new Date(toQ));
      if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime()) || rangeStart > rangeEnd) {
        return res.status(400).json({
          error:
            "O intervalo de datas não é válido. Utilize «from» e «to» no formato YYYY-MM-DD, com data de início anterior ou igual à data de fim.",
          code: "google_ads_insights_invalid_range",
        });
      }
    } else {
      rangeEnd = endOfDay(new Date());
      rangeStart = new Date(rangeEnd);
      rangeStart.setDate(rangeStart.getDate() - 30);
      rangeStart.setHours(0, 0, 0, 0);
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        googleAdsCustomerId: true,
        googleAdsLoginCustomerId: true,
        googleAdsRefreshToken: true,
      },
    });
    if (!user) {
      return res.status(404).json({
        error: "Não foi possível localizar a conta de utilizador.",
        code: "user_not_found",
      });
    }

    const bundle = await fetchGoogleAdsInsightsBundle({
      user,
      from: rangeStart,
      to: rangeEnd,
    });
    if (!bundle.ok) {
      return res.status(503).json({
        error: bundle.error,
        code: bundle.code,
      });
    }
    return res.json(bundle.data);
  },

  /**
   * CSV para Google Ads → Conversões → importar conversões a partir de cliques (GCLID).
   * Cabeçalhos: Google Click ID, Conversion Name, Conversion Time, Conversion Value, Conversion Currency.
   * @see https://support.google.com/google-ads/answer/7014069
   */
  async getGoogleAdsOfflineImportCsv(req: Request, res: Response) {
    const userId = billingUserId(req);
    const fromQ = req.query.from?.toString();
    const toQ = req.query.to?.toString();
    const conversionNameRaw = req.query.conversion_name?.toString()?.trim();
    const includeAffiliate = req.query.include_affiliate !== "0" && req.query.include_affiliate !== "false";

    const uuidRe =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    const conversionIdsRaw = req.query.conversion_ids;
    let selectedConversionIds: string[] | null = null;
    if (conversionIdsRaw !== undefined && conversionIdsRaw !== null) {
      const raw = Array.isArray(conversionIdsRaw) ? conversionIdsRaw.join(",") : String(conversionIdsRaw);
      const parts = raw
        .split(/[\s,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      selectedConversionIds = [...new Set(parts.filter((id) => uuidRe.test(id)))].slice(0, 500);
      if (selectedConversionIds.length === 0) {
        return res.status(400).json({
          error:
            "Indique conversion_ids com UUIDs de conversões (máx. 500), separados por vírgula, no mesmo intervalo de datas.",
        });
      }
    }

    if (!fromQ || !toQ) {
      return res.status(400).json({ error: "Indique from e to em formato YYYY-MM-DD." });
    }
    if (!conversionNameRaw) {
      return res.status(400).json({
        error:
          "Indique conversion_name com o nome exacto da ação de conversão em Google Ads (Ferramentas → Conversões).",
      });
    }

    const rangeStart = new Date(fromQ);
    rangeStart.setHours(0, 0, 0, 0);
    const rangeEnd = new Date(toQ);
    rangeEnd.setHours(23, 59, 59, 999);
    if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime()) || rangeStart > rangeEnd) {
      return res.status(400).json({ error: "Intervalo de datas inválido." });
    }

    type Row = { gclid: string; at: Date; value: number; currency: string };
    /** Ledger único: só `Conversion` (não TrackingEvent). Query `include_affiliate` ignorada (compat). */
    void includeAffiliate;

    if (selectedConversionIds) {
      const existing = await prisma.conversion.findMany({
        where: {
          userId,
          status: "approved",
          id: { in: selectedConversionIds },
          createdAt: { gte: rangeStart, lte: rangeEnd },
        },
        select: { id: true },
      });
      if (existing.length !== selectedConversionIds.length) {
        return res.status(400).json({
          error:
            "Uma ou mais conversões não existem, não estão aprovadas ou não pertencem ao intervalo de datas indicado.",
        });
      }
    }

    const ledgerRows = await listApprovedConversionsWithGclid({
      userId,
      rangeStart,
      rangeEnd,
      conversionIds: selectedConversionIds,
    });
    if (ledgerRows.length === 0) {
      return res.status(400).json({
        error:
          "Nenhuma Conversion aprovada com GCLID no intervalo. A importação Offline usa só a tabela conversions (ledger canónico).",
      });
    }
    const out: Row[] = ledgerRows.map((r) => ({
      gclid: r.gclid,
      at: r.at,
      value: r.value,
      currency: r.currency,
    }));

    const headers = [
      "Google Click ID",
      "Conversion Name",
      "Conversion Time",
      "Conversion Value",
      "Conversion Currency",
    ];
    const rows = out.map((r) => [
      r.gclid,
      conversionNameRaw,
      formatGoogleAdsOfflineImportCellTime(r.at),
      roundGoogleAdsOfflineImportValue(r.value),
      r.currency,
    ]);

    const filename =
      selectedConversionIds != null
        ? `google-ads-offline-gclid_${fromQ}_${toQ}_selecao.csv`
        : `google-ads-offline-gclid_${fromQ}_${toQ}.csv`;
    sendCsvDownload(res, filename, headers, rows);
  },

  /** Detalhe de um evento de clique (lookup estilo ferramentas de tracking). */
  async getTrackingClick(req: Request, res: Response) {
    const userId = billingUserId(req);
    const eventId = req.params.eventId?.trim();
    if (!eventId) return res.status(400).json({ error: "ID em falta." });

    const ev = await prisma.trackingEvent.findFirst({
      where: { id: eventId, userId, eventType: "click" },
      select: {
        id: true,
        createdAt: true,
        presellPageId: true,
        source: true,
        medium: true,
        campaign: true,
        referrer: true,
        country: true,
        device: true,
        ipAddress: true,
        userAgent: true,
        metadata: true,
      },
    });
    if (!ev) return res.status(404).json({ error: "Clique não encontrado." });

    const meta = (ev.metadata || {}) as Record<string, unknown>;
    res.json({
      id: ev.id,
      created_at: ev.createdAt.toISOString(),
      presell_id: ev.presellPageId,
      source: ev.source,
      medium: ev.medium,
      campaign: ev.campaign,
      referrer: ev.referrer,
      country: ev.country,
      device: ev.device,
      ip: ev.ipAddress,
      user_agent: ev.userAgent,
      metadata: meta,
      rotator_id: typeof meta.rotator_id === "string" ? meta.rotator_id : null,
      rotator_arm_id: typeof meta.rotator_arm_id === "string" ? meta.rotator_arm_id : null,
      sub_ids:
        typeof meta.sub1 === "string" || typeof meta.sub2 === "string" || typeof meta.sub3 === "string"
          ? { sub1: meta.sub1, sub2: meta.sub2, sub3: meta.sub3 }
          : null,
      sub_path: typeof meta.sub_path === "string" ? meta.sub_path : null,
      path_segments: Array.isArray(meta.path_segments)
        ? meta.path_segments.filter((x): x is string => typeof x === "string")
        : null,
      redirect_to: typeof meta.redirect_to === "string" ? meta.redirect_to : null,
    });
  },

  /**
   * Funil + ROI do período: impressão → clique → checkout → venda aprovada.
   * Mesmos filtros KPI que getDashboard; split pago/orgânico alinhado a networkClickId.
   */
  async getFunnel(req: Request, res: Response) {
    const userId = billingUserId(req);
    const fromQ = req.query.from?.toString();
    const toQ = req.query.to?.toString();
    const keywordQ = req.query.keyword?.toString() ?? null;

    const endOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(23, 59, 59, 999);
      return x;
    };

    let rangeStart: Date;
    let rangeEnd: Date;
    if (fromQ && toQ) {
      rangeStart = new Date(fromQ);
      rangeStart.setHours(0, 0, 0, 0);
      rangeEnd = endOfDay(new Date(toQ));
      if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime()) || rangeStart > rangeEnd) {
        return res.status(400).json({
          error: "Intervalo de datas inválido (use from e to em formato YYYY-MM-DD)",
        });
      }
    } else {
      rangeEnd = endOfDay(new Date());
      rangeStart = new Date(rangeEnd);
      rangeStart.setDate(rangeStart.getDate() - 29);
      rangeStart.setHours(0, 0, 0, 0);
    }

    try {
      const funnel = await loadConversionFunnel({
        userId,
        rangeStart,
        rangeEnd,
        keyword: keywordQ,
      });
      const syncHealthStart = new Date();
      syncHealthStart.setUTCDate(syncHealthStart.getUTCDate() - 7);
      syncHealthStart.setUTCHours(0, 0, 0, 0);
      const sync_health = await loadSyncHealth({
        userId,
        since: syncHealthStart,
        periodDays: 7,
      });
      return res.json({ ...funnel, sync_health });
    } catch (e) {
      console.error("[analytics.getFunnel]", e);
      return res.status(503).json({
        error: "O funil de conversões não está disponível de momento. Tente novamente dentro de alguns instantes.",
        code: "funnel_unavailable",
      });
    }
  },

  /**
   * Visitas×cliques por IP + heurística bot/cloud/suspeito (só relatório).
   * Não bloqueia automaticamente — o afiliado decide na UI.
   */
  async getVisitorIps(req: Request, res: Response) {
    const userId = billingUserId(req);
    const fromQ = req.query.from?.toString();
    const toQ = req.query.to?.toString();
    const trafficRaw = (req.query.traffic?.toString() || "all").toLowerCase();
    const traffic: VisitorIpTrafficFilter =
      trafficRaw === "paid" || trafficRaw === "organic" ? trafficRaw : "all";
    const limit = Math.min(Math.max(Number(req.query.limit) || 150, 1), 300);

    const endOfDay = (d: Date) => {
      const x = new Date(d);
      x.setHours(23, 59, 59, 999);
      return x;
    };

    let rangeStart: Date;
    let rangeEnd: Date;
    if (fromQ && toQ) {
      rangeStart = new Date(fromQ);
      rangeStart.setHours(0, 0, 0, 0);
      rangeEnd = endOfDay(new Date(toQ));
      if (Number.isNaN(rangeStart.getTime()) || Number.isNaN(rangeEnd.getTime()) || rangeStart > rangeEnd) {
        return res.status(400).json({
          error: "Intervalo de datas inválido (use from e to em formato YYYY-MM-DD)",
        });
      }
    } else {
      rangeEnd = endOfDay(new Date());
      rangeStart = new Date(rangeEnd);
      rangeStart.setDate(rangeStart.getDate() - 29);
      rangeStart.setHours(0, 0, 0, 0);
    }

    try {
      const report = await loadVisitorIpReport({
        userId,
        rangeStart,
        rangeEnd,
        periodFrom: fromQ || undefined,
        periodTo: toQ || undefined,
        traffic,
        limit,
      });
      return res.json(report);
    } catch (e) {
      console.error("[analytics.getVisitorIps]", e);
      return res.status(503).json({
        error: "O relatório de IPs não está disponível de momento. Tente novamente dentro de alguns instantes.",
        code: "visitor_ips_unavailable",
      });
    }
  },

  /** Tentativas bloqueadas: blacklist ou regras de tracking (rate limit, whitelist, UA, bots). */
  async getBlacklistBlocks(req: Request, res: Response) {
    const userId = billingUserId(req);
    const limit = Math.min(Number(req.query.limit) || 40, 100);
    const logs = await prisma.postbackLog.findMany({
      where: { userId, platform: { in: ["blacklist_block", "tracking_guard"] } },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        createdAt: true,
        message: true,
        payload: true,
        presellPageId: true,
      },
    });
    res.json(
      logs.map((l) => {
        const p = (l.payload || {}) as Record<string, unknown>;
        return {
          id: l.id,
          created_at: l.createdAt.toISOString(),
          message: l.message,
          presell_id: l.presellPageId,
          ip: typeof p.ip === "string" ? p.ip : null,
          channel: typeof p.channel === "string" ? p.channel : null,
          user_agent: typeof p.user_agent === "string" ? p.user_agent : null,
          guard_reason: typeof p.reason === "string" ? p.reason : null,
        };
      }),
    );
  },
};
