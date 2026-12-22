import { apiClient } from "@/lib/apiClient";

/** Timeout longo: envio SMTP no servidor pode demorar; evita spinner infinito no browser. */
function signalWithTimeout(ms: number): AbortSignal {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    return AbortSignal.timeout(ms);
  }
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

export const integrationsService = {
  async getAffiliateWebhookInfo() {
    /** Para membros o servidor devolve `hook_url`, `funnel` e `buygoods_funnel_pixels` a null (tokens só para dono/admin). */
    return apiClient.get<{
      hook_url: string | null;
      hook_configured?: boolean;
      sale_notify_email: string;
      sale_chime?: string;
      fallback_account_email: string;
      smtp_configured: boolean;
      secrets_visible?: boolean;
      funnel?: {
        checkout_html: string;
        lander_html: string;
        checkout_pixel_url: string;
        lander_pixel_url: string;
        checkout_event_postback_url: string;
        lander_event_postback_url: string;
      } | null;
      /** Alias legado */
      buygoods_funnel_pixels?: {
        checkout_html: string;
        lander_html: string;
        checkout_pixel_url: string;
        lander_pixel_url: string;
      } | null;
    }>("/integrations/affiliate-webhook-info");
  },

  async patchNotificationEmail(sale_notify_email: string, sale_chime?: string) {
    return apiClient.patch<{ ok: boolean; sale_notify_email: string; sale_chime?: string }>(
      "/integrations/notification-email",
      { sale_notify_email, ...(sale_chime ? { sale_chime } : {}) },
    );
  },

  async testSaleEmail() {
    return apiClient.post<{ ok: boolean; sent_to: string }>(
      "/integrations/test-sale-email",
      undefined,
      undefined,
      signalWithTimeout(55_000),
    );
  },

  /** Simula postback da rede com o último clique (confirma webhook + atribuição). */
  async testAffiliatePostback(platform: string) {
    return apiClient.post<{
      ok: boolean;
      code?: string;
      error?: string;
      next_step?: string;
      platform?: string;
      conversion?: string | null;
      attribution?: string | null;
      message?: string;
      click_id?: string;
      conversion_id?: string | null;
      order_id?: string;
    }>(
      "/integrations/test-affiliate-postback",
      { platform },
      undefined,
      signalWithTimeout(55_000),
    );
  },

  /** Cliques OK mas vendas não no relatório — bloqueios + últimos postbacks. */
  async diagnoseSales() {
    return apiClient.get<{
      ok: boolean;
      verdict: "ok" | "blocked" | "needs_attention";
      counts: {
        clicks: number;
        conversions_approved: number;
        conversions_test_attributed?: number;
        conversions_unattributed: number;
        conversions_pending: number;
        network_postbacks: number;
        postbacks_ignored_or_rejected: number;
      };
      blockers: Array<{ code: string; severity: "critical" | "warn" | "info"; detail: string }>;
      next_steps: string[];
      recent_conversions?: Array<{
        id: string;
        attribution: string | null;
        google_ads_sync: string | null;
        unattributed_reason: string | null;
        created_at: string;
      }>;
      recent_postbacks?: Array<{
        platform: string;
        status: string;
        message: string | null;
        created_at: string;
      }>;
    }>("/integrations/diagnose-sales");
  },

  async getGoogleAdsSettings() {
    return apiClient.get<{
      google_ads_enabled: boolean;
      google_ads_customer_id: string;
      google_ads_conversion_action_id: string;
      google_ads_login_customer_id: string;
      has_refresh_token: boolean;
      api_env_configured: boolean;
      can_upload: boolean;
    }>("/integrations/google-ads");
  },

  async listGoogleAdsAccounts() {
    return apiClient.get<{
      ok: boolean;
      detail: string;
      accounts: Array<{
        id: string;
        name: string;
        role: "manager" | "client";
        manager_id: string | null;
      }>;
    }>("/integrations/google-ads/accounts");
  },

  async beginGoogleAdsOAuth() {
    return apiClient.post<{ authorize_url: string }>("/integrations/google-ads/oauth/begin");
  },

  async bootstrapGoogleAds() {
    return apiClient.post<{
      ok: boolean;
      customer_id: string | null;
      login_customer_id: string | null;
      conversion_action_id: string | null;
      conversion_action_created: boolean;
      enabled: boolean;
      can_upload: boolean;
      accounts_found: number;
      detail: string;
      error?: string;
    }>("/integrations/google-ads/bootstrap");
  },

  async patchGoogleAdsSettings(body: {
    google_ads_enabled?: boolean;
    google_ads_customer_id?: string;
    google_ads_conversion_action_id?: string;
    google_ads_login_customer_id?: string;
    google_ads_refresh_token?: string;
    clear_google_ads_refresh_token?: boolean;
  }) {
    return apiClient.patch<{
      ok: boolean;
      google_ads_enabled: boolean;
      google_ads_customer_id: string;
      google_ads_conversion_action_id: string;
      google_ads_login_customer_id: string;
      has_refresh_token: boolean;
      api_env_configured: boolean;
      can_upload: boolean;
    }>("/integrations/google-ads", body);
  },

  async getMicrosoftAdsSettings() {
    return apiClient.get<{
      microsoft_ads_enabled: boolean;
      microsoft_ads_account_id: string;
      microsoft_ads_customer_id: string;
      microsoft_ads_conversion_name: string;
      has_refresh_token: boolean;
      api_env_configured: boolean;
      can_upload: boolean;
    }>("/integrations/microsoft-ads");
  },

  async beginMicrosoftAdsOAuth() {
    return apiClient.post<{ authorize_url: string }>("/integrations/microsoft-ads/oauth/begin");
  },

  async patchMicrosoftAdsSettings(body: {
    microsoft_ads_enabled?: boolean;
    microsoft_ads_account_id?: string;
    microsoft_ads_customer_id?: string;
    microsoft_ads_conversion_name?: string;
    clear_microsoft_ads_refresh_token?: boolean;
  }) {
    return apiClient.patch<{
      ok: boolean;
      microsoft_ads_enabled: boolean;
      microsoft_ads_account_id: string;
      microsoft_ads_customer_id: string;
      microsoft_ads_conversion_name: string;
      has_refresh_token: boolean;
      api_env_configured: boolean;
      can_upload: boolean;
    }>("/integrations/microsoft-ads", body);
  },

  async getMetaCapiSettings() {
    return apiClient.get<{
      meta_capi_enabled: boolean;
      meta_pixel_id: string;
      has_access_token: boolean;
      meta_capi_test_event_code: string;
      can_send: boolean;
    }>("/integrations/meta-capi");
  },

  async patchMetaCapiSettings(body: {
    meta_capi_enabled?: boolean;
    meta_pixel_id?: string;
    meta_access_token?: string;
    meta_capi_test_event_code?: string;
    clear_meta_access_token?: boolean;
  }) {
    return apiClient.patch<{
      ok: boolean;
      meta_capi_enabled: boolean;
      meta_pixel_id: string;
      has_access_token: boolean;
      meta_capi_test_event_code: string;
      can_send: boolean;
    }>("/integrations/meta-capi", body);
  },

  async getTiktokEventsSettings() {
    return apiClient.get<{
      tiktok_events_enabled: boolean;
      tiktok_pixel_id: string;
      has_access_token: boolean;
      tiktok_events_test_event_code: string;
      can_send: boolean;
    }>("/integrations/tiktok-events");
  },

  async patchTiktokEventsSettings(body: {
    tiktok_events_enabled?: boolean;
    tiktok_pixel_id?: string;
    tiktok_events_access_token?: string;
    tiktok_events_test_event_code?: string;
    clear_tiktok_events_access_token?: boolean;
  }) {
    return apiClient.patch<{
      ok: boolean;
      tiktok_events_enabled: boolean;
      tiktok_pixel_id: string;
      has_access_token: boolean;
      tiktok_events_test_event_code: string;
      can_send: boolean;
    }>("/integrations/tiktok-events", body);
  },

  async getAffiliateSecrets() {
    return apiClient.get<{
      has_jvzoo_ipn_secret: boolean;
      has_clickbank_ins_secret: boolean;
    }>("/integrations/affiliate-secrets");
  },

  async patchAffiliateSecrets(body: {
    jvzoo_ipn_secret?: string;
    clickbank_ins_secret?: string;
    clear_jvzoo_ipn_secret?: boolean;
    clear_clickbank_ins_secret?: boolean;
  }) {
    return apiClient.patch<{
      ok: boolean;
      has_jvzoo_ipn_secret: boolean;
      has_clickbank_ins_secret: boolean;
    }>("/integrations/affiliate-secrets", body);
  },

  async getTelegramSettings() {
    return apiClient.get<{
      telegram_chat_id: string;
      telegram_configured: boolean;
      has_bot_token: boolean;
      telegram_notify_sale: boolean;
      telegram_notify_postback_error: boolean;
      telegram_notify_click: boolean;
    }>("/integrations/telegram");
  },

  async listBlacklist() {
    return apiClient.get<Array<{ id: string; ip: string; reason: string | null; added_at: string }>>(
      "/integrations/blacklist",
    );
  },

  async addBlacklist(body: { ip: string; reason?: string }) {
    return apiClient.post<{ ok: boolean; ip: string }>("/integrations/blacklist", body);
  },

  async removeBlacklist(id: string) {
    return apiClient.delete<{ ok: boolean }>(`/integrations/blacklist/${encodeURIComponent(id)}`);
  },

  async getTrackingGuards() {
    return apiClient.get<{
      block_empty_user_agent: boolean;
      block_bot_clicks: boolean;
      block_proxy_clicks: boolean;
      auto_blacklist_click_threshold: number;
      auto_blacklist_click_window_hours: number;
    }>("/integrations/tracking-guards");
  },

  async patchTrackingGuards(body: {
    block_empty_user_agent?: boolean;
    block_bot_clicks?: boolean;
    block_proxy_clicks?: boolean;
    auto_blacklist_click_threshold?: number;
    auto_blacklist_click_window_hours?: number;
  }) {
    return apiClient.patch<{
      block_empty_user_agent: boolean;
      block_bot_clicks: boolean;
      block_proxy_clicks: boolean;
      auto_blacklist_click_threshold: number;
      auto_blacklist_click_window_hours: number;
    }>("/integrations/tracking-guards", body);
  },

  async getAffiliateAutomizer() {
    return apiClient.get<{
      enabled: boolean;
      dry_run: boolean;
      min_spend_usd: number;
      min_clicks: number;
      lookback_days: number;
      meta_ads_account_id: string | null;
      tiktok_advertiser_id: string | null;
      /** ISO — última sync de custos (ad_platform_cost_daily). */
      last_cost_sync_at?: string | null;
      cost_sync_ok?: boolean;
      cost_sync_stale?: boolean;
      google_ads_ready?: boolean;
      recent_logs: Array<{
        id: string;
        action: string;
        keyword: string;
        reason: string | null;
        dry_run: boolean;
        ok: boolean;
        created_at: string;
      }>;
      cost_sync?: {
        google: { ok: boolean; rows?: number; error?: string };
        meta: { ok: boolean; rows?: number; error?: string };
        tiktok: { ok: boolean; rows?: number; error?: string };
      };
      automizer_run?: {
        evaluated: number;
        paused: number;
        dry_run: number;
        skipped: number;
      };
    }>("/integrations/affiliate-automizer");
  },

  async patchAffiliateAutomizer(body: {
    enabled?: boolean;
    dry_run?: boolean;
    min_spend_usd?: number;
    min_clicks?: number;
    lookback_days?: number;
    meta_ads_account_id?: string | null;
    tiktok_advertiser_id?: string | null;
    sync_costs_now?: boolean;
    run_automizer_now?: boolean;
  }) {
    return apiClient.patch<Awaited<ReturnType<typeof integrationsService.getAffiliateAutomizer>>["data"]>(
      "/integrations/affiliate-automizer",
      body,
    );
  },

  async listWhitelist() {
    return apiClient.get<Array<{ id: string; ip: string; note: string | null; added_at: string }>>(
      "/integrations/whitelist",
    );
  },

  async addWhitelist(body: { ip: string; note?: string }) {
    return apiClient.post<{ ok: boolean; ip: string }>("/integrations/whitelist", body);
  },

  async removeWhitelist(id: string) {
    return apiClient.delete<{ ok: boolean }>(`/integrations/whitelist/${encodeURIComponent(id)}`);
  },

  async patchTelegramSettings(body: {
    telegram_bot_token?: string;
    clear_telegram_bot_token?: boolean;
    telegram_chat_id?: string;
    telegram_notify_sale?: boolean;
    telegram_notify_postback_error?: boolean;
    telegram_notify_click?: boolean;
  }) {
    return apiClient.patch<{
      telegram_chat_id: string;
      telegram_configured: boolean;
      has_bot_token: boolean;
      telegram_notify_sale: boolean;
      telegram_notify_postback_error: boolean;
      telegram_notify_click: boolean;
    }>("/integrations/telegram", body);
  },

  async testTelegramIntegration() {
    return apiClient.post<{ ok: boolean }>("/integrations/telegram/test");
  },

  async getWebPushConfig() {
    return apiClient.get<{
      configured: boolean;
      vapid_public_key: string | null;
      subscription_count: number;
    }>("/integrations/push");
  },

  async subscribeWebPush(body: {
    subscription: { endpoint: string; keys: { p256dh: string; auth: string } };
    user_agent?: string;
  }) {
    return apiClient.post<{ ok: boolean }>("/integrations/push/subscribe", body);
  },

  async unsubscribeWebPush(endpoint: string) {
    return apiClient.post<{ ok: boolean; removed: number }>("/integrations/push/unsubscribe", { endpoint });
  },

  async testWebPush() {
    return apiClient.post<{ ok: boolean }>("/integrations/push/test");
  },

  async retryConversionSync(body?: { limit?: number; channel?: string }) {
    return apiClient.post<{ ok: boolean; reset: number }>(
      "/integrations/conversion-sync/retry",
      body ?? { limit: 50 },
    );
  },
};
