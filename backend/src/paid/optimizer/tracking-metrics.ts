/**
 * Métricas agregadas a partir do tracking (tracking_events + conversions).
 * Ligação à campanha Paid: UUID interno (metadata ou coluna campaign) ou, no Google Ads,
 * `metadata.gad_campaignid` = ID externo da campanha (a marcação automática já o envia).
 */
import { Prisma } from "@prisma/client";

import { prisma } from "../paidPrisma";

export type TrackingCampaignMetrics = {
  clicks: number;
  impressions: number;
  conversionEvents: number;
  approvedConversions: number;
  revenueUsd: number;
};

/** Só dígitos: o ID vem da API Google e entra na query como texto. */
export function googleCampaignIdDigits(raw: string | null | undefined): string | null {
  const id = (raw ?? "").trim();
  return /^\d{1,20}$/.test(id) ? id : null;
}

function campaignLinkSql(alias: string, campaignId: string, googleCampaignId: string | null): Prisma.Sql {
  const col = Prisma.raw(alias);
  const uuidMatch = Prisma.sql`(${col}.metadata->>'paid_ads_campaign_id') = ${campaignId} OR ${col}.campaign = ${campaignId}`;
  if (!googleCampaignId) return Prisma.sql`(${uuidMatch})`;
  return Prisma.sql`(${uuidMatch} OR (${col}.metadata->>'gad_campaignid') = ${googleCampaignId})`;
}

export async function aggregateTrackingMetricsForCampaign(args: {
  userId: string;
  campaignId: string;
  since: Date;
  /** Fim exclusivo do período. */
  until?: Date | null;
  /** ID da campanha no Google Ads (`gad_campaignid`). */
  googleCampaignId?: string | null;
}): Promise<TrackingCampaignMetrics> {
  const { userId, campaignId, since } = args;
  const googleCampaignId = googleCampaignIdDigits(args.googleCampaignId);
  const until = args.until && Number.isFinite(args.until.getTime()) ? args.until : null;
  const eventUntil = until ? Prisma.sql`AND te.created_at < ${until}` : Prisma.empty;
  const conversionUntil = until ? Prisma.sql`AND c.created_at < ${until}` : Prisma.empty;
  const clickLink = campaignLinkSql("te2", campaignId, googleCampaignId);
  const eventLink = campaignLinkSql("te", campaignId, googleCampaignId);

  const raw = await prisma.$queryRaw<
    {
      clicks: bigint;
      impressions: bigint;
      conversion_events: bigint;
      approved_conversions: bigint;
      revenue_usd: unknown;
    }[]
  >(Prisma.sql`
    SELECT
      COUNT(*) FILTER (WHERE te.event_type::text = 'click')::bigint AS clicks,
      COUNT(*) FILTER (WHERE te.event_type::text = 'impression')::bigint AS impressions,
      COUNT(*) FILTER (WHERE te.event_type::text IN ('conversion', 'sale'))::bigint AS conversion_events,
      COALESCE((
        SELECT COUNT(*)::bigint
        FROM conversions c
        INNER JOIN tracking_events te2 ON te2.id = c.click_id
        WHERE c.user_id = ${userId}
          AND c.created_at >= ${since}
          ${conversionUntil}
          AND c.status = 'approved'
          AND ${clickLink}
      ), 0::bigint) AS approved_conversions,
      COALESCE((
        SELECT SUM(COALESCE(c.amount, 0))::decimal
        FROM conversions c
        INNER JOIN tracking_events te2 ON te2.id = c.click_id
        WHERE c.user_id = ${userId}
          AND c.created_at >= ${since}
          ${conversionUntil}
          AND c.status = 'approved'
          AND ${clickLink}
      ), 0::decimal) AS revenue_usd
    FROM tracking_events te
    WHERE te.user_id = ${userId}
      AND te.created_at >= ${since}
      ${eventUntil}
      AND ${eventLink}
  `);

  const row = raw[0];
  if (!row) {
    return {
      clicks: 0,
      impressions: 0,
      conversionEvents: 0,
      approvedConversions: 0,
      revenueUsd: 0,
    };
  }

  const revenueUsd = Number(row.revenue_usd ?? 0);

  return {
    clicks: Number(row.clicks),
    impressions: Number(row.impressions),
    conversionEvents: Number(row.conversion_events),
    approvedConversions: Number(row.approved_conversions),
    revenueUsd: Number.isFinite(revenueUsd) ? revenueUsd : 0,
  };
}

/** CTR derivado do tracking (cliques / impressões). */
export function ctrFromTracking(m: TrackingCampaignMetrics): number | null {
  if (m.impressions <= 0) return null;
  return m.clicks / m.impressions;
}
