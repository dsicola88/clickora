import { apiClient } from "@/lib/apiClient";
import type { AnalyticsSummary, TrackingEvent } from "@/types/api";

/** Resposta 503 de insights com `code` (plataforma vs. passos do utilizador). */
export class GoogleAdsInsightsRequestError extends Error {
  readonly errorCode: string | null;
  constructor(message: string, errorCode: string | null = null) {
    super(message);
    this.name = "GoogleAdsInsightsRequestError";
    this.errorCode = errorCode;
  }
}

export type GoogleAdsInsightsKeywordRow = {
  campaign: string;
  ad_group: string;
  keyword: string;
  impressions: number;
  clicks: number;
  cost_micros: number;
  conversions: number;
};

export type GoogleAdsInsightsSearchTermRow = {
  campaign: string;
  ad_group: string;
  search_term: string;
  impressions: number;
  clicks: number;
  cost_micros: number;
  conversions: number;
};

export type GoogleAdsInsightsDemoRow = {
  campaign: string;
  ad_group: string;
  segment_label: string;
  impressions: number;
  clicks: number;
  conversions: number;
};

export type GoogleAdsInsightsBundle = {
  period: { from: string; to: string };
  synced_at: string;
  keywords: { ok: true; rows: GoogleAdsInsightsKeywordRow[] } | { ok: false; error: string };
  search_terms: { ok: true; rows: GoogleAdsInsightsSearchTermRow[] } | { ok: false; error: string };
  demographics:
    | { ok: true; gender: GoogleAdsInsightsDemoRow[]; age: GoogleAdsInsightsDemoRow[] }
    | { ok: false; error: string };
};

const CSV_MAX_PAGES = 500;

function stripUtf8Bom(text: string): string {
  if (text.charCodeAt(0) === 0xfeff) return text.slice(1);
  return text;
}

/** Junta vários CSV com o mesmo cabeçalho; a partir do 2.º ficheiro remove BOM e linha de cabeçalho. */
async function mergeCsvBlobs(chunks: Blob[]): Promise<Blob> {
  if (chunks.length === 0) return new Blob([], { type: "text/csv;charset=utf-8" });
  if (chunks.length === 1) return chunks[0]!;

  const parts: string[] = [];
  for (let i = 0; i < chunks.length; i++) {
    let text = stripUtf8Bom(await chunks[i]!.text());
    if (i > 0) {
      const lineEnd = text.search(/\r?\n/);
      if (lineEnd === -1) continue;
      text = text.slice(lineEnd + 1);
      if (text.startsWith("\r")) text = text.slice(1);
    }
    parts.push(text);
  }
  return new Blob(parts, { type: "text/csv;charset=utf-8" });
}

export const analyticsService = {
  async getSummary(params?: { from?: string; to?: string; presell_id?: string; detail?: boolean }) {
    const query = new URLSearchParams();
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    if (params?.presell_id) query.set("presell_id", params.presell_id);
    if (params?.detail) query.set("detail", "1");
    const qs = query.toString();
    return apiClient.get<AnalyticsSummary[] | { by_presell: AnalyticsSummary[]; by_campaign: Array<{ campaign: string; conversions: number; revenue: number }> }>(
      `/analytics${qs ? `?${qs}` : ""}`,
    );
  },

  async getTrackingClick(eventId: string) {
    return apiClient.get<{
      id: string;
      created_at: string;
      presell_id: string | null;
      source: string | null;
      medium: string | null;
      campaign: string | null;
      referrer: string | null;
      country: string | null;
      device: string | null;
      ip: string | null;
      user_agent: string | null;
      metadata: Record<string, unknown>;
      rotator_id: string | null;
      rotator_arm_id: string | null;
      sub_ids: { sub1?: unknown; sub2?: unknown; sub3?: unknown } | null;
      sub_path: string | null;
      path_segments: string[] | null;
      redirect_to: string | null;
    }>(`/analytics/tracking-click/${encodeURIComponent(eventId.trim())}`);
  },

  async getBlacklistBlocks(params?: { limit?: number }) {
    const query = new URLSearchParams();
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return apiClient.get<
      Array<{
        id: string;
        created_at: string;
        message: string | null;
        presell_id: string | null;
        ip: string | null;
        channel: string | null;
        user_agent: string | null;
      }>
    >(`/analytics/blacklist-blocks${qs ? `?${qs}` : ""}`);
  },

  async getEvents(params?: {
    event_type?: string;
    presell_id?: string;
    source?: string;
    campaign?: string;
    from?: string;
    to?: string;
    limit?: number;
    /** Relatórios Situação: incluir bots + cloud (exclude_from_kpi). KPIs continuam a excluir. */
    include_bots?: boolean;
  }) {
    const query = new URLSearchParams();
    if (params?.event_type) query.set("event_type", params.event_type);
    if (params?.presell_id) query.set("presell_id", params.presell_id);
    if (params?.source) query.set("source", params.source);
    if (params?.campaign) query.set("campaign", params.campaign);
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    if (params?.limit) query.set("limit", String(params.limit));
    if (params?.include_bots) query.set("include_bots", "1");
    const qs = query.toString();
    return apiClient.get<TrackingEvent[]>(`/analytics/events${qs ? `?${qs}` : ""}`);
  },

  /**
   * GET /api/analytics/events?format=csv — segue X-Next-Cursor até ao fim (um único ficheiro).
   * Para uma única página (API manual), use mergeAllPages: false.
   */
  async downloadEventsCsv(params?: {
    event_type?: string;
    presell_id?: string;
    from?: string;
    to?: string;
    limit?: number;
    mergeAllPages?: boolean;
    /** Relatórios: incluir bots + cloud no CSV (coluna situacao). */
    include_bots?: boolean;
  }): Promise<{
    data: Blob | null;
    filename: string | null;
    error: string | null;
  }> {
    const mergeAll = params?.mergeAllPages !== false;
    const pageLimit = Math.min(params?.limit ?? 10000, 10000);

    if (!mergeAll) {
      const query = new URLSearchParams();
      query.set("format", "csv");
      if (params?.event_type) query.set("event_type", params.event_type);
      if (params?.presell_id) query.set("presell_id", params.presell_id);
      if (params?.from) query.set("from", params.from);
      if (params?.to) query.set("to", params.to);
      if (params?.include_bots) query.set("include_bots", "1");
      query.set("limit", String(pageLimit));
      const qs = query.toString();
      const r = await apiClient.getBlob(`/analytics/events?${qs}`);
      return { data: r.data, filename: r.filename, error: r.error };
    }

    const chunks: Blob[] = [];
    let cursor: string | undefined;
    let filename: string | null = null;

    for (let page = 0; ; page++) {
      const query = new URLSearchParams();
      query.set("format", "csv");
      if (params?.event_type) query.set("event_type", params.event_type);
      if (params?.presell_id) query.set("presell_id", params.presell_id);
      if (params?.from) query.set("from", params.from);
      if (params?.to) query.set("to", params.to);
      if (params?.include_bots) query.set("include_bots", "1");
      query.set("limit", String(pageLimit));
      if (cursor) query.set("cursor", cursor);

      const { data, filename: fn, nextCursor, error } = await apiClient.getBlob(`/analytics/events?${query}`);
      if (error || !data) {
        return { data: null, filename: null, error: error ?? "Erro ao exportar." };
      }
      if (page === 0 && fn) filename = fn;
      chunks.push(data);
      if (!nextCursor) break;
      if (page + 1 >= CSV_MAX_PAGES) {
        return {
          data: null,
          filename: null,
          error:
            "Exportação excede o limite de paginação. Reduza o intervalo de datas ou utilize a API com o parâmetro cursor.",
        };
      }
      cursor = nextCursor;
    }

    const merged = chunks.length === 1 ? chunks[0]! : await mergeCsvBlobs(chunks);
    return { data: merged, filename, error: null };
  },

  /**
   * GET /api/analytics/conversions?format=csv — segue X-Next-Cursor até ao fim.
   */
  async downloadConversionsCsv(params?: {
    from?: string;
    to?: string;
    missing_gclid?: boolean;
    limit?: number;
    mergeAllPages?: boolean;
  }): Promise<{
    data: Blob | null;
    filename: string | null;
    error: string | null;
  }> {
    const mergeAll = params?.mergeAllPages !== false;
    const pageLimit = Math.min(params?.limit ?? 10000, 10000);

    if (!mergeAll) {
      const query = new URLSearchParams();
      query.set("format", "csv");
      if (params?.from) query.set("from", params.from);
      if (params?.to) query.set("to", params.to);
      if (params?.missing_gclid) query.set("missing_gclid", "1");
      query.set("limit", String(pageLimit));
      const qs = query.toString();
      const r = await apiClient.getBlob(`/analytics/conversions?${qs}`);
      return { data: r.data, filename: r.filename, error: r.error };
    }

    const chunks: Blob[] = [];
    let cursor: string | undefined;
    let filename: string | null = null;

    for (let page = 0; ; page++) {
      const query = new URLSearchParams();
      query.set("format", "csv");
      if (params?.from) query.set("from", params.from);
      if (params?.to) query.set("to", params.to);
      if (params?.missing_gclid) query.set("missing_gclid", "1");
      query.set("limit", String(pageLimit));
      if (cursor) query.set("cursor", cursor);

      const { data, filename: fn, nextCursor, error } = await apiClient.getBlob(`/analytics/conversions?${query}`);
      if (error || !data) {
        return { data: null, filename: null, error: error ?? "Erro ao exportar." };
      }
      if (page === 0 && fn) filename = fn;
      chunks.push(data);
      if (!nextCursor) break;
      if (page + 1 >= CSV_MAX_PAGES) {
        return {
          data: null,
          filename: null,
          error:
            "Exportação excede o limite de paginação. Reduza o intervalo de datas ou utilize a API com o parâmetro cursor.",
        };
      }
      cursor = nextCursor;
    }

    const merged = chunks.length === 1 ? chunks[0]! : await mergeCsvBlobs(chunks);
    return { data: merged, filename, error: null };
  },

  async getConversions(params?: {
    from?: string;
    to?: string;
    missing_gclid?: boolean;
    /** Só vendas de teste (`clickora-test-…`) — nunca entram nos totais. */
    test_sales?: boolean;
    limit?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    if (params?.missing_gclid) query.set("missing_gclid", "1");
    if (params?.test_sales) query.set("test_sales", "1");
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    return apiClient.get<
      Array<{
        id: string;
        created_at: string;
        click_id: string;
        presell_id: string;
        keyword: string;
        utm_source: string | null;
        utm_medium: string | null;
        utm_campaign: string | null;
        utm_term: string | null;
        utm_content: string | null;
        postback_campaign: string | null;
        origin: string;
        checkout_page?: string | null;
        checkout_host?: string | null;
        commission: number | null;
        currency: string;
        platform: string;
        google_ads_sync: string | null;
        meta_capi_sync: string | null;
        tiktok_events_sync: string | null;
        microsoft_ads_sync?: string | null;
        google_ads_sync_error?: string | null;
        meta_capi_sync_error?: string | null;
        tiktok_events_sync_error?: string | null;
        microsoft_ads_sync_error?: string | null;
        has_gclid: boolean;
        gclid: string | null;
        msclkid?: string | null;
        attribution?: "attributed" | "unattributed" | string | null;
        external_order_id?: string | null;
        is_test_sale?: boolean;
        /** UUID da campanha Paid quando o clique carrega metadata / campaign UUID. */
        paid_ads_campaign_id?: string | null;
      }>
    >(`/analytics/conversions${qs ? `?${qs}` : ""}`);
  },

  async getVisitorIps(params?: {
    from?: string;
    to?: string;
    traffic?: "all" | "paid" | "organic";
    limit?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    if (params?.traffic && params.traffic !== "all") query.set("traffic", params.traffic);
    if (params?.limit) query.set("limit", String(params.limit));
    const qs = query.toString();
    type VisitorIpRow = {
      ip: string;
      last_seen: string;
      visits: number;
      clicks: number;
      country: string | null;
      traffic_type: "paid" | "paid_untracked" | "organic";
      is_bot: boolean;
      bot_label: string | null;
      is_cloud: boolean;
      cloud_label: string | null;
      is_suspect: boolean;
      suspect_reasons: string[];
      has_sale: boolean;
      blacklisted: boolean;
      fuga_pct: number | null;
    };
    type VisitorIpReport = {
      period: { from: string; to: string };
      traffic_filter: "all" | "paid" | "organic";
      summary: {
        visits: number;
        clicks: number;
        fuga_pct: number | null;
        bots: number;
        suspects: number;
        cloud: number;
        with_sale: number;
      };
      rows: VisitorIpRow[];
    };
    const res = await apiClient.get<VisitorIpReport & {
      summary?: VisitorIpReport["summary"] & { ratos?: number };
      rows?: Array<VisitorIpRow & { is_rato?: boolean }>;
    }>(`/analytics/visitor-ips${qs ? `?${qs}` : ""}`);
    // Compat durante rollout FE/BE: payloads antigos usavam is_rato / ratos.
    if (res.data) {
      const summary = res.data.summary;
      if (summary && summary.suspects == null && typeof summary.ratos === "number") {
        summary.suspects = summary.ratos;
      }
      for (const row of res.data.rows ?? []) {
        if (row.is_suspect == null && typeof row.is_rato === "boolean") {
          row.is_suspect = row.is_rato;
        }
        if (!Array.isArray(row.suspect_reasons)) {
          row.suspect_reasons = [];
        }
      }
    }
    return res as { data: VisitorIpReport | null; error: string | null };
  },

  async getFunnel(params?: { from?: string; to?: string; keyword?: string }) {
    const query = new URLSearchParams();
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    if (params?.keyword && params.keyword !== "all") query.set("keyword", params.keyword);
    const qs = query.toString();
    return apiClient.get<{
      period: { from: string; to: string; timezone: string };
      filter: { keyword: string | null };
      stages: Array<{
        id: "impressions" | "clicks" | "checkouts" | "sales";
        label: string;
        count: number;
        rate_from_previous: number | null;
        rate_from_top: number | null;
      }>;
      series: Array<{
        date: string;
        impressions: number;
        clicks: number;
        checkouts: number;
        sales: number;
        paid_sales: number;
        paid_untracked_sales: number;
        organic_sales: number;
      }>;
      traffic: {
        paid_sales: number;
        paid_untracked_sales: number;
        organic_sales: number;
        paid_revenue: number;
        paid_untracked_revenue: number;
        organic_revenue: number;
        paid_pct: number | null;
        paid_untracked_pct: number | null;
        organic_pct: number | null;
      };
      roi: {
        spend: number | null;
        spend_source: "persisted" | "keyword" | "none";
        spend_currency: string | null;
        revenue: number;
        profit: number | null;
        roi_pct: number | null;
        roas: number | null;
        cpa: number | null;
        epc: number | null;
        conversion_rate: number;
      };
      alerts?: Array<{
        code: string;
        severity: "critical" | "warning" | "info";
        title: string;
        detail: string;
      }>;
      keywords: Array<{
        keyword: string;
        clicks: number;
        checkouts: number;
        sales: number;
        revenue: number;
        cost: number | null;
        profit: number | null;
        roas: number | null;
        roi_pct: number | null;
        epc: number | null;
        cvr: number | null;
      }>;
      definitions: {
        impressions: string;
        clicks: string;
        checkouts: string;
        sales: string;
        paid: string;
        paid_untracked: string;
        organic: string;
        kpi_noise: string;
      };
      /** Mesmo contrato que getDashboard — falhas / skips de upload Ads (7d). */
      sync_health?: {
        period_days: number;
        google_ads_failed: number;
        google_ads_skipped_no_gclid?: number;
        meta_capi_failed: number;
        meta_capi_skipped_no_fbclid?: number;
        tiktok_events_failed: number;
        tiktok_events_skipped_no_ttclid?: number;
        microsoft_ads_failed?: number;
        microsoft_ads_skipped_no_msclkid?: number;
      };
    }>(`/analytics/funnel${qs ? `?${qs}` : ""}`);
  },

  async getDashboard(params?: {
    from?: string;
    to?: string;
    compare_from?: string;
    compare_to?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    if (params?.compare_from) query.set("compare_from", params.compare_from);
    if (params?.compare_to) query.set("compare_to", params.compare_to);
    const qs = query.toString();
    return apiClient.get<{
      total_clicks: number;
      /** Cliques raiz (sem hop lander após rotador). */
      entry_clicks?: number;
      total_hops?: number;
      total_impressions: number;
      total_conversions: number;
      ctr: number;
      conversion_rate?: number;
      revenue: number;
      /** Sempre `conversion` — receita canónica da tabela conversions. */
      revenue_source?: "conversion";
      /** Vendas aprovadas (postbacks / tabela conversions). */
      approved_sales_count?: number;
      /** Eventos conversion/sale no pixel/script (não somados às vendas). */
      tracking_conversion_events?: number;
      /** Telemetria TE — NÃO usar para P&L / ROAS / CSV financeiro. */
      tracking_conversion_revenue?: number;
      tracking_conversion_is_telemetry_only?: true;
      /** Plataformas distintas em metadata com pelo menos uma venda. */
      affiliate_platforms_count?: number;
      chart_data: Array<{
        date: string;
        clicks: number;
        impressions: number;
        checkouts?: number;
        conversions?: number;
        /** Comissão das vendas aprovadas nesse dia. Escala própria no gráfico. */
        sale_revenue?: number;
      }>;
      period?: { from: string; to: string; timezone?: string };
      compare?: {
        period: { from: string; to: string };
        clicks: number;
        conversions: number;
        revenue: number;
        delta: {
          clicks_pct: number | null;
          conversions_pct: number | null;
          revenue_pct: number | null;
        };
      } | null;
      account_health?: {
        score: number;
        checks: Array<{
          id: string;
          ok: boolean;
          title: string;
          detail: string;
          href?: string;
        }>;
        attribution: {
          approved_sales: number;
          attributed_sales: number;
          unattributed_sales: number;
          attribution_rate: number | null;
        };
        last_cost_sync_at: string | null;
        timezone: string;
      } | null;
      tracking_install?: {
        user_id: string;
        embed_js_url: string;
        csv_upload_url: string;
        affiliate_webhook_path?: string;
        google_ads_postback_path?: string;
      };
      tracking_pipeline?: {
        click_tracking: boolean;
        campaign_tracking: boolean;
        sale_tracking: boolean;
        google_ads_integration: boolean;
        google_ads_api_env_configured: boolean;
        google_ads_metrics_available?: boolean;
        meta_capi_integration?: boolean;
        tiktok_events_integration?: boolean;
      };
      /** Falhas de envio (Google/Meta/TikTok/Microsoft) em conversões aprovadas no período indicado. */
      sync_health?: {
        period_days: number;
        google_ads_failed: number;
        /** Vendas aprovadas sem gclid — não sobem ao Google Ads offline. */
        google_ads_skipped_no_gclid?: number;
        meta_capi_failed: number;
        /** Vendas aprovadas sem fbclid — não sobem à Meta CAPI. */
        meta_capi_skipped_no_fbclid?: number;
        tiktok_events_failed: number;
        /** Vendas aprovadas sem ttclid — não sobem ao TikTok Events. */
        tiktok_events_skipped_no_ttclid?: number;
        microsoft_ads_failed?: number;
        microsoft_ads_skipped_no_msclkid?: number;
      };
      /** Fila conversion_sync_jobs (pending/dead) — go-live observável. */
      sync_queue?: {
        period_days: number;
        pending: number;
        processing: number;
        dead: number;
        sent: number;
        by_channel: {
          google_ads: { pending: number; dead: number };
          meta_capi: { pending: number; dead: number };
          tiktok_events: { pending: number; dead: number };
          microsoft_ads?: { pending: number; dead: number };
        };
      };
      google_ads_metrics?: {
        impressions: number;
        clicks: number;
        conversions: number;
        cost_micros: number;
        /** Moeda ISO da conta Google Ads — custos reportados sempre nesta divisa */
        currency_code: string | null;
      } | null;
      google_ads_metrics_error?: string | null;
      clicks_by_country?: Array<{ country_code: string | null; clicks: number }>;
      /** Leads com funnel_step=checkout. Não inclui o hoplink do clique. */
      checkout_visitors?: number;
      country_performance?: Array<{
        country: string;
        clicks: number;
        checkouts?: number;
        sales: number;
        revenue: number;
        epc: number | null;
        cvr: number | null;
      }>;
      offer_performance?: Array<{
        presell_id: string | null;
        offer: string;
        clicks: number;
        checkouts: number;
        sales: number;
        revenue: number;
        epc: number | null;
        cvr: number | null;
      }>;
      device_performance?: Array<{
        device: string;
        clicks: number;
        sales: number;
        revenue: number;
        epc: number | null;
        cvr: number | null;
      }>;
      source_performance?: Array<{
        source: string;
        clicks: number;
        sales: number;
        revenue: number;
        epc: number | null;
        cvr: number | null;
      }>;
      /** Braços do rotador + caps (Fase 2 Voluum-class). */
      rotator_arm_performance?: Array<{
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
        cost?: number | null;
        profit?: number | null;
        roas?: number | null;
        epc: number | null;
        cvr: number | null;
      }>;
      /** Rollup por rotador (hops raiz). */
      rotator_performance?: Array<{
        rotator_id: string;
        rotator_name: string;
        clicks: number;
        sales: number;
        revenue: number;
        cost?: number | null;
        profit?: number | null;
        roas?: number | null;
        epc: number | null;
        cvr: number | null;
      }>;
      keyword_performance?: Array<{
        keyword: string;
        clicks: number;
        sales: number;
        revenue: number;
        cost?: number | null;
        profit?: number | null;
        roas?: number | null;
        epc: number | null;
        cvr: number | null;
      }>;
      ad_group_performance?: Array<{
        ad_group: string;
        clicks: number;
        sales: number;
        revenue: number;
        cost: number | null;
        profit: number | null;
        roas: number | null;
      }>;
      /** Quota de cliques do plano no mês civil (soft-cap: track nunca bloqueia). */
      click_quota?: {
        used: number;
        max: number | null;
        percent: number | null;
        over_limit?: boolean;
        soft_cap?: boolean;
      };
      /** KPIs de media buyer: lucro = receita − gasto. */
      media_buyer?: {
        spend: number | null;
        spend_source: "persisted" | "google_ads" | "manual" | "none";
        spend_currency: string | null;
        spend_by_platform?: Record<string, number> | null;
        /** Soma lifetime nas campanhas quando não há gasto Google do período. */
        manual_spend_lifetime?: number | null;
        revenue: number;
        profit: number | null;
        profit_uses_period_spend?: boolean;
        roas: number | null;
        cpa: number | null;
        epc: number | null;
        conversion_rate: number;
        alerts: Array<{
          code: string;
          severity: "critical" | "warning" | "info";
          title: string;
          detail: string;
        }>;
      };
      /** Σ vendas por dimensão = total approved (confiança comercial). */
      ledger_truth?: {
        expected_sales: number;
        expected_revenue: number;
        unattributed_sales: number;
        unattributed_revenue: number;
        country: {
          ok: boolean;
          sales_sum: number;
          revenue_sum: number;
          expected_sales: number;
          expected_revenue: number;
          sales_delta: number;
          revenue_delta: number;
        };
        keyword: {
          ok: boolean;
          sales_sum: number;
          revenue_sum: number;
          expected_sales: number;
          expected_revenue: number;
          sales_delta: number;
          revenue_delta: number;
        };
        device: {
          ok: boolean;
          sales_sum: number;
          revenue_sum: number;
          expected_sales: number;
          expected_revenue: number;
          sales_delta: number;
          revenue_delta: number;
        };
        source: {
          ok: boolean;
          sales_sum: number;
          revenue_sum: number;
          expected_sales: number;
          expected_revenue: number;
          sales_delta: number;
          revenue_delta: number;
        };
        offer: {
          ok: boolean;
          sales_sum: number;
          revenue_sum: number;
          expected_sales: number;
          expected_revenue: number;
          sales_delta: number;
          revenue_delta: number;
        };
      };
    }>(`/analytics/dashboard${qs ? `?${qs}` : ""}`);
  },

  async getGoogleAdsInsights(params?: { from?: string; to?: string }) {
    const query = new URLSearchParams();
    if (params?.from) query.set("from", params.from);
    if (params?.to) query.set("to", params.to);
    const qs = query.toString();
    const { data, error, errorCode } = await apiClient.get<GoogleAdsInsightsBundle>(
      `/analytics/google-ads-insights${qs ? `?${qs}` : ""}`,
    );
    if (error) {
      return { data: null, error, errorCode: errorCode ?? null };
    }
    if (!data) {
      return { data: null, error: "Resposta vazia", errorCode: null };
    }
    return { data, error: null, errorCode: null };
  },

  /**
   * CSV (GCLID) para o assistente de importação manual em Google Ads → Conversões.
   */
  downloadGoogleAdsOfflineImportCsv(params: {
    from: string;
    to: string;
    conversion_name: string;
    include_affiliate?: boolean;
    /** UUIDs de conversões aprovadas (postback); exporta só estas linhas no formato GCLID. */
    conversion_ids?: string[];
  }) {
    const q = new URLSearchParams();
    q.set("from", params.from);
    q.set("to", params.to);
    q.set("conversion_name", params.conversion_name);
    if (params.include_affiliate === false) q.set("include_affiliate", "0");
    if (params.conversion_ids?.length) q.set("conversion_ids", params.conversion_ids.join(","));
    return apiClient.getBlob(`/analytics/google-ads-offline-import.csv?${q.toString()}`);
  },
};
