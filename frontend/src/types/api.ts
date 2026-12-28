// ============================
// Data models expected from API
// ============================

/** Instruções DNS enquanto o domínio está pendente (GET lista + POST create). */
export type CustomDomainPendingDns =
  | {
      mode: "vercel";
      cname: { host: string; target: string; note: string };
      vercel_txt: { type: string; name: string; value: string; reason: string }[];
      /** Prova de posse da plataforma: obrigatória também no modo Vercel. */
      txt_name: string;
      txt_value: string;
      vercel_verified_immediately: boolean;
      note: string;
    }
  | {
      mode: "dclickora";
      txt_name: string;
      txt_value: string;
      note: string;
    }
  | {
      mode: "isolated_cf";
      cname: { host: string; target: string; note: string };
      txt_name: string;
      txt_value: string;
      /** TXT do alojamento (`_cf-custom-hostname` ou `_railway-verify`) — obrigatório para o SSL. */
      edge_txt_name?: string;
      edge_txt_value?: string;
      /** @deprecated igual a `edge_txt_*` (API antiga). */
      railway_txt_name?: string;
      railway_txt_value?: string;
      edge_target: string;
      note: string;
    };

export type DomainHostingMode = "shared_edge" | "isolated_cf";

export type DomainRoutingRole = "primary" | "backup" | "standby";
export type DomainHealthStatus = "healthy" | "degraded" | "down" | "unknown";
export type OfferValidationStatus = "valid" | "warning" | "blocked" | "unknown";

export interface OfferSummaryDto {
  id: string;
  name?: string | null;
  network?: string | null;
  hoplink_url: string;
  backup_hoplink_url?: string | null;
  validation_status: OfferValidationStatus | string;
  is_active: boolean;
}

export interface OfferDto {
  id: string;
  name: string;
  network: string | null;
  hoplink_url: string;
  backup_hoplink_url: string | null;
  validation_status: OfferValidationStatus | string;
  compliance_passed?: boolean;
  last_validated_at: string | null;
  last_validation_error?: string | null;
  resolved_final_host?: string | null;
  is_active: boolean;
  metadata?: Record<string, unknown> | null;
  presells_count?: number;
  campaigns_count?: number;
  domain_bindings?: DomainBindingDto[];
  propagated_presell_ids?: string[];
  created_at: string;
  updated_at: string;
}

export interface OfferDetailDto extends OfferDto {
  presells?: Array<{
    id: string;
    title: string;
    slug: string;
    status: string;
    custom_domain_id: string | null;
  }>;
  campaigns?: Array<{
    id: string;
    name: string;
    status: string;
    traffic_source: string;
  }>;
}

export interface DomainBindingDto {
  id: string;
  custom_domain_id: string;
  hostname?: string | null;
  role: DomainRoutingRole;
  priority: number;
  is_active: boolean;
  domain_active?: boolean;
  health_status?: DomainHealthStatus | string;
  status?: string;
  purpose?: string;
  is_default?: boolean;
}

export interface DomainRoutingEventDto {
  id: string;
  event_type: string;
  scope: string;
  custom_domain_id?: string | null;
  previous_domain_id?: string | null;
  target_domain_id?: string | null;
  presell_id?: string | null;
  offer_id?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
  actor_user_id?: string | null;
  created_at: string;
}

export type ContinuityPresellRisk = "ok" | "no_domain" | "primary_down" | "primary_paused" | "on_backup";
export type ContinuityFinalUrlIssue =
  | "domain_down"
  | "domain_paused"
  | "domain_unverified"
  | "unknown_host"
  | "presell_unpublished"
  | "not_canonical";

/** GET /continuity/overview — painel de continuidade (só leitura, sem mutações em anúncios). */
export interface ContinuityOverviewDto {
  generated_at: string;
  monitor: {
    enabled: boolean;
    check_interval_min: number;
    recheck_interval_min: number;
    fail_threshold: number;
    auto_failover_enabled: boolean;
    auto_recovery_hold_min: number;
    alerts_enabled: boolean;
  };
  account_canonical_domain_id: string | null;
  domains: Array<{
    id: string;
    hostname: string;
    status: string;
    purpose: string;
    is_default: boolean;
    is_default_tracking: boolean;
    is_active: boolean;
    routing_role: DomainRoutingRole;
    routing_priority: number;
    health_status: DomainHealthStatus;
    consecutive_failures: number;
    auto_recover: boolean;
    last_health_check_at: string | null;
    last_health_error: string | null;
    last_http_status: number | null;
    disabled_reason: string | null;
    uptime_24h: number | null;
    uptime_7d: number | null;
    presell_count: number;
  }>;
  presells: Array<{
    id: string;
    title: string;
    slug: string | null;
    status: string;
    canonical_domain_id: string | null;
    canonical_hostname: string | null;
    primary_domain_id: string | null;
    primary_hostname: string | null;
    backup_count: number;
    selection_reason: string;
    risk: ContinuityPresellRisk;
  }>;
  ads: {
    available: boolean;
    /** DTO de Final URL em camelCase (único bloco camelCase do overview; o resto segue snake_case). */
    suggestions: Array<{
      rsaId: string;
      externalAdId: string | null;
      campaignName: string;
      adGroupName: string;
      currentUrl: string;
      currentHost: string;
      issue: ContinuityFinalUrlIssue;
      severity: "critical" | "warning" | "info";
      presellId: string | null;
      presellTitle: string | null;
      suggestedUrl: string | null;
      suggestedHost: string | null;
    }>;
  };
  recent_events: Array<{
    id: string;
    event_type: string;
    scope: string;
    presell_id: string | null;
    custom_domain_id: string | null;
    previous_domain_id: string | null;
    target_domain_id: string | null;
    previous_hostname: string | null;
    target_hostname: string | null;
    domain_hostname: string | null;
    reason: string | null;
    automatic: boolean;
    created_at: string;
  }>;
  metrics: {
    checks_total: number;
    checks_failed: number;
    failovers: number;
    recoveries: number;
    failover_latency: { samples: number; p50_ms: number | null; p95_ms: number | null; max_ms: number | null };
    last_tick: { age_s: number; duration_ms: number; checked: number } | null;
  };
}

/** Domínio personalizado (Tracking → Configurações). GET /custom-domain devolve lista. */
export interface CustomDomainDto {
  id: string;
  hostname: string;
  /** Hostname com certificado para links públicos (`www.` no apex do hosting isolado). */
  public_hostname?: string | null;
  verification_token: string;
  status: "pending" | "verified";
  verified_at: string | null;
  is_default: boolean;
  /** hosting = lander; tracking = /api/track; both = os dois. */
  purpose?: "hosting" | "tracking" | "both";
  /** Só isolated_cf para landers novas; shared_edge = legado Vercel a migrar. */
  hosting_mode?: DomainHostingMode;
  /** Domínio ainda no Vercel partilhado — migrar para isolado. */
  hosting_legacy_vercel?: boolean;
  /** Preferido para pixel/redirect quando há vários tracking/both. */
  is_default_tracking?: boolean;
  /** Presell que abre em `https://hostname/`; null/omitido = automático (mais recentemente atualizada publicada). */
  root_presell_id?: string | null;
  /** Roteamento inteligente (Etapa 1): papel, saúde e ativação não destrutiva. */
  routing_role?: DomainRoutingRole;
  health_status?: DomainHealthStatus;
  last_health_check_at?: string | null;
  last_health_error?: string | null;
  last_http_status?: number | null;
  consecutive_failures?: number;
  auto_recover?: boolean;
  is_active?: boolean;
  disabled_reason?: string | null;
  routing_priority?: number;
  created_at: string;
  updated_at: string;
  /** Presente quando o servidor regista o hostname no projeto Vercel (CNAME + TXT da Vercel). */
  vercel_domain_registered?: boolean;
  vercel_verification?: { type: string; domain: string; value: string; reason: string }[] | null;
  /** Enquanto `status === "pending"`, o servidor devolve os registos a configurar. */
  pending_dns?: CustomDomainPendingDns;
  /** Com `status === "verified"` e domínio registado na Vercel: CNAME/A de referência para o site (o tráfego já deve estar apontado). */
  hosting_dns_hint?: { host: string; target: string; note: string };
  /**
   * Go-live / SSL (separado de `status`).
   * Lista pode devolver estado sintético; `GET …/go-live` faz probe live.
   */
  ssl_state?:
    | "pending_dns"
    | "dns_verified"
    | "ssl_provisioning"
    | "https_ready"
    | "misconfigured"
    | "unknown";
  https_ready?: boolean;
  ssl_label?: string;
  /** Primeira vez que DNS + SSL + HTTP passaram; null = ainda a ativar. */
  live_at?: string | null;
  /** Verificado mas ainda nunca online: falhas de sondagem são ativação, não queda. */
  activating?: boolean;
  /** Próximo passo em linguagem simples enquanto o HTTPS não está pronto (estado real do alojamento). */
  ssl_detail?: string;
  /** Estado do alojamento isolado: cada registo DNS e o certificado. */
  edge_go_live?: CustomDomainEdgeGoLive;
  /** @deprecated igual a `edge_go_live` (API antiga). */
  railway_go_live?: CustomDomainEdgeGoLive;
}

export interface CustomDomainEdgeGoLive {
  dns_ok: boolean;
  certificate: "valid" | "issuing" | "failed" | "pending";
  certificate_retryable: boolean;
  records: Array<{ type: "CNAME" | "TXT" | "A"; host: string; required: string; current: string; ok: boolean }>;
  message: string | null;
}

/** GET /custom-domain/quota */
export interface CustomDomainQuotaDto {
  max_custom_domains: number | null;
  used: number;
  can_add: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  plan: UserPlan | null;
  workspace_id: string;
  /** Nome do workspace activo (sessão). */
  workspace_name?: string | null;
  /** Conta cujos dados (presells, tracking) estão activos — igual a `id` excepto em equipas. */
  tenant_user_id?: string;
  /** Papel no workspace actual (owner | admin | member | viewer). */
  workspace_role?: "owner" | "admin" | "member" | "viewer";
  /** Permissões extra do membro (ex.: rotators:write, presells:write). */
  workspace_permissions?: string[];
  role: "super_admin" | "admin" | "moderator" | "user";
  avatar_url?: string;
  created_at: string;
  /** Confirmação do e-mail (link do registo). `false` = pendente. */
  email_verified?: boolean;
  /** E-mail para alertas de venda (postback de afiliados). Vazio = usa `email`. */
  sale_notify_email?: string;
  /** Som de venda com a app aberta: kaching | chaching | registradora | moedas | chuva | sino. */
  sale_chime?: string;
  /** MFA TOTP activo na conta (vindo de `/auth/me`). */
  mfa_enabled?: boolean;
  /** Estado da linha de subscription da conta de faturação. */
  subscription_status?: string | null;
  /** Espelho do middleware `requireActiveSubscription` (admins = true). */
  subscription_allowed?: boolean;
  /** Código `subscription_*` quando `subscription_allowed` é false. */
  subscription_block_code?: string | null;
}

export interface UserPlan {
  plan_name: string;
  plan_type: "free_trial" | "monthly" | "quarterly" | "annual";
  max_pages: number | null;
  max_clicks: number | null;
  /** Limite de domínios personalizados do plano (0 = só HTML/dclickora). */
  max_custom_domains?: number;
  /** Membros do workspace (inclui owner); null = sem máximo. */
  max_workspace_members?: number | null;
  /** Rotadores de tráfego; null = sem máximo. */
  max_traffic_rotators?: number | null;
  has_branding: boolean;
  /** Postback HTTP em Plataformas; controlado por plano (admin). */
  affiliate_webhook_enabled?: boolean;
  /** Anúncios (Google / Meta / TikTok); por defeito no Premium (`dpilot_ads` = nome histórico do campo). */
  dpilot_ads_enabled?: boolean;
}

export interface Plan {
  id: string;
  name: string;
  type: "free_trial" | "monthly" | "quarterly" | "annual";
  price_cents: number;
  max_presell_pages: number | null;
  max_clicks_per_month: number | null;
  max_custom_domains: number;
  max_workspace_members?: number | null;
  max_traffic_rotators?: number | null;
  has_branding: boolean;
  /** Webhook de afiliados incluído neste plano (admin). */
  affiliate_webhook_enabled?: boolean;
  /** Anúncios pagos; upgrade típico: Premium. */
  dpilot_ads_enabled?: boolean;
  features: string[];
  /** Se definido, texto do botão do cartão (sobreposta aos textos globais). */
  cta_label?: string | null;
  /** Hotmart / checkout público; presente quando o servidor configurou URLs por plano. */
  checkout_url?: string | null;
}

export interface Presell {
  id: string;
  title: string;
  content: Record<string, unknown>;
  slug: string;
  type: string;
  category: string;
  language: string;
  status: "draft" | "published" | "paused" | "archived";
  /**
   * Resposta de publish (PUT/PATCH): conteúdo guardado mas gate de conformidade impediu `published`.
   * Ausente nas listagens e GETs normais.
   */
  compliance_blocked?: boolean;
  /**
   * Texto de modelo ainda presente no editor («Edit this…», testemunhos de exemplo). Vem do servidor
   * (derivado do conteúdo guardado); vazio/ausente = nada por editar. Aviso não bloqueante.
   */
  placeholder_warnings?: string[];
  clicks: number;
  impressions: number;
  conversions: number;
  video_url?: string;
  /** Domínio público para links; omitido ou null = usar o domínio padrão da conta. */
  custom_domain_id?: string | null;
  /** Oferta associada (entidade independente Offer). */
  offer_id?: string | null;
  offer?: OfferSummaryDto | null;
  /** Domínios autorizados (primary + backup + standby) desta presell. */
  domain_bindings?: DomainBindingDto[];
  settings: Record<string, unknown>;
  tracking: Record<string, unknown>;
  /** Gate de conformidade publicitária (verificações internas). */
  compliance_gate?:
    | "unchecked"
    | "checking"
    | "needs_review"
    | "blocked"
    | "ready_for_review";
  last_compliance_audit_at?: string | null;
  created_at: string;
  updated_at: string;
  /** Só API pública: `true` = mostrar crédito dclickora no rodapé (plano com branding). */
  footer_branding?: boolean;
  /**
   * Só API pública: marca white-label da conta (Pro). Cores/logo/favicon na lander.
   * `null`/ausente = sem personalização.
   */
  tenant_branding?: {
    brand_name?: string | null;
    logo_url?: string | null;
    favicon_url?: string | null;
    primary_color?: string | null;
    accent_color?: string | null;
  } | null;
  /**
   * Só API pública: base `/api` no domínio de tracking da conta (ex. https://go.marca.com/api).
   * Quando presente, pixel/CTAs preferem este host em vez do same-origin da lander.
   */
  track_api_base?: string | null;
};

export interface AnalyticsSummary {
  presell_id: string;
  clicks: number;
  impressions: number;
  ctr: number;
  conversions: number;
  revenue: number;
  /** Conversões / cliques (0–100), quando a API o devolve. */
  conversion_rate?: number;
}

export interface TrackingEvent {
  id: string;
  presell_id: string;
  event_type: "click" | "impression" | "conversion" | "lead" | "sale" | "pageview";
  source?: string;
  medium?: string;
  campaign?: string;
  referrer?: string;
  country?: string;
  /** Região GeoIP (quando o IP resolve). */
  region?: string | null;
  city?: string | null;
  /** IP do cliente no evento (painel autenticado). */
  ip_address?: string | null;
  device?: string;
  /** Ex.: Mac OS X · Firefox (como BuyGoods). */
  device_label?: string | null;
  browser?: string | null;
  os?: string | null;
  /** URL da oferta / checkout (hoplink) para onde o visitante foi enviado. */
  checkout_page?: string | null;
  checkout_host?: string | null;
  created_at: string;
  metadata?: Record<string, unknown>;
  utm_source?: string | null;
  /** Palavra-chave (UTM term) — valor bruto, pode ser macro literal. */
  utm_term?: string | null;
  utm_term_macro?: boolean;
  /** Criativo / anúncio (utm_content) — valor bruto. */
  utm_content?: string | null;
  utm_content_macro?: boolean;
  /** Nome da campanha UTM (coluna campaign ou metadata). */
  utm_campaign?: string | null;
  gclid?: string | null;
  msclkid?: string | null;
  /**
   * paid = ID de rede real; paid_untracked = Ads/UTM sem ID real (teste/macros);
   * organic = sem sinais de ads.
   */
  traffic_type?: "paid" | "paid_untracked" | "organic";
  is_bot?: boolean;
  bot_label?: string | null;
  /** Clique de rede de datacenter. Não é um visitante qualificado e não traz país confirmado. */
  unqualified?: boolean;
  unqualified_reason?: string | null;
  ip_network?: string | null;
}


export interface AdminUser {
  user_id: string;
  email: string;
  full_name: string | null;
  role: string;
  plan_name: string | null;
  plan_type: string | null;
  plan_id: string | null;
  sub_status: string | null;
  sub_starts_at: string | null;
  sub_ends_at: string | null;
  /** Data de fim já ultrapassada (servidor). */
  ends_at_passed?: boolean;
  pages_count: number;
  events_count: number;
  conversions_count: number;
  created_at: string;
}

export interface AdminPlanRow {
  id: string;
  name: string;
  type: string;
  price_cents: number;
  max_presell_pages: number | null;
  max_clicks_per_month: number | null;
  max_custom_domains: number;
  /** Gerações LLM de review/presell por mês (efectivo após fallback por tipo). */
  max_presell_ai_generations?: number;
  /** Membros workspace (efectivo); null = ilimitado. */
  max_workspace_members?: number | null;
  /** Rotadores (efectivo); null = ilimitado. */
  max_traffic_rotators?: number | null;
  has_branding: boolean;
  affiliate_webhook_enabled?: boolean;
  /** Anúncios pagos (campo API: nome histórico `dpilot_*`). */
  dpilot_ads_enabled?: boolean;
  features?: string[];
  cta_label?: string | null;
}

export interface AdminOverview {
  total_users: number;
  active_users: number;
  total_presells: number;
  total_events: number;
  total_conversions: number;
  subscriptions_expiring_14d: number;
  /** Subscrições ativas com plano de teste grátis (API recente). */
  active_trials?: number;
  /** Trials ativos com fim nos próximos 7 dias (API recente). */
  trials_expiring_7d?: number;
  signups_by_day: { date: string; count: number }[];
  conversions_by_day: { date: string; count: number }[];
  /** Estado do HOTMART_PLAN_MAP (sem secrets) — risco anual→mensal se vazio. */
  hotmart_plan_map?: {
    map_configured: boolean;
    map_entry_count: number;
    map_keys: string[];
    default_plan_type: string;
    default_from_env: boolean;
    parse_error: string | null;
    hint: string;
  };
}

/** Configuração da landing pública na raiz / (hero, textos, imagem, tipografia dos planos). */
export interface PlansLandingPublic {
  badge_text: string | null;
  hero_title: string;
  hero_subtitle: string | null;
  has_hero_image: boolean;
  intro_text: string | null;
  footer_text: string | null;
  hero_font: string;
  hero_text_align: string;
  hero_title_size: string;
  hero_title_weight: string;
  hero_subtitle_size: string;
  intro_font: string;
  intro_text_align: string;
  intro_text_size: string;
  footer_font: string;
  footer_text_align: string;
  footer_text_size: string;
  updated_at: string;
  /** Etiquetas da grelha de planos (fundidas com defaults no servidor). */
  plan_display_labels: Record<string, string>;
  /** Efeitos do hero: overlay, zoom, parallax, CTA, animação — fundidos com defaults no servidor. */
  hero_visual: Record<string, unknown>;
  /** Tema escuro (estilo vendas), FAQ, números, destaques — fundido com defaults no servidor. */
  landing_extras: Record<string, unknown>;
}

export interface AuthResponse {
  token: string;
  user: User;
}

/** Login com MFA activo — ainda sem sessão JWT. */
export interface AuthMfaChallenge {
  mfa_required: true;
  mfa_token: string;
  email: string;
}

export type LoginResult = AuthResponse | AuthMfaChallenge;

export interface LoginPayload {
  email: string;
  password: string;
}

export interface RegisterPayload {
  email: string;
  password: string;
  full_name: string;
  /** Obrigatório: confirmação explícita no registo (API valida `true`). */
  accept_policies: boolean;
}
