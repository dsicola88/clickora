import { apiClient } from "@/lib/apiClient";
import { getApiBaseUrl } from "@/lib/apiOrigin";
import type { DomainBindingDto, DomainRoutingEventDto, DomainRoutingRole, Presell } from "@/types/api";

export type PresellComplianceResultDto = {
  ruleId: string;
  name: string;
  description: string;
  platforms: Array<"google" | "microsoft">;
  category: string;
  severity: string;
  status: "PASS" | "FAIL" | "WARNING" | "NOT_CHECKED";
  confidence: number;
  evidence: { summary: string; details?: string[]; excerpt?: string };
  remediation: string;
  sourceIds: string[];
  sourceReviewedAt: string;
};

export type PresellComplianceAuditDto = {
  id: string;
  rules_version: string;
  gate: string;
  google_gate: string;
  microsoft_gate: string;
  content_fingerprint: string;
  results: PresellComplianceResultDto[];
  disclaimer: string;
  created_at: string;
};

export type PresellComplianceSuggestionDto = {
  ruleId: string;
  title: string;
  requiresUserInput: string[];
  suggestedContentPatches: Array<{
    path: string;
    before: string | null;
    after: string | null;
    note: string;
  }>;
  warnings: string[];
  applyAutomatically: false;
};

export type PresellComplianceStateDto = {
  disclaimer: string;
  compliance_gate: string;
  last_compliance_audit_at: string | null;
  last_compliance_audit_id: string | null;
  content_fingerprint: string | null;
  status: string;
  /** Tipo da página (`builder` = editor manual; gate Ads não impede publicação). */
  presell_type?: string | null;
  latest_audit: PresellComplianceAuditDto | null;
  suggestions?: PresellComplianceSuggestionDto[];
  ads_page_score?: number | null;
  decisions: Array<{
    id: string;
    audit_id: string;
    rule_id: string;
    decision: string;
    reason: string;
    decided_by_user_id: string;
    created_at: string;
  }>;
};

export const presellService = {
  async getPublicById(id: string) {
    return apiClient.get<Presell>(`/public/presells/id/${encodeURIComponent(id)}`);
  },

  async getPublicBySlug(slug: string) {
    const host =
      typeof window !== "undefined" && window.location?.hostname
        ? `?visitor_host=${encodeURIComponent(window.location.hostname)}`
        : "";
    return apiClient.get<Presell>(`/public/presells/slug/${encodeURIComponent(slug)}${host}`);
  },

  /** Raiz do domínio personalizado: id da presell publicada ligada a este domínio (Host). */
  async getRootPresellIdForHost() {
    const host =
      typeof window !== "undefined" && window.location?.hostname
        ? `?visitor_host=${encodeURIComponent(window.location.hostname)}`
        : "";
    return apiClient.get<{
      id: string | null;
      purpose?: string;
      code?: string;
      message?: string;
    }>(`/public/custom-domain/root-presell${host}`);
  },

  async getAll() {
    return apiClient.get<Presell[]>("/presells");
  },

  async getById(id: string) {
    return apiClient.get<Presell>(`/presells/${id}`);
  },

  async create(data: Partial<Presell>) {
    return apiClient.post<Presell>("/presells", data);
  },

  async importFromUrl(payload: {
    product_url: string;
    language?: string;
    affiliate_link?: string;
    generation_niche?: "black" | "white";
    offer_market?: "US" | "CA" | "AU" | "UK";
  }) {
    return apiClient.post<{
      product_name: string;
      title: string;
      subtitle: string;
      sales_text: string;
      cta_text: string;
      images: string[];
      source_url: string;
      affiliate_link: string;
      video_url?: string;
      official_buy_cta: string;
      import_mirror_src_doc?: string;
      discount_percent: number | null;
      discount_headline: string;
      social_proof: string;
      rating_from_source: boolean;
      rating_value: string;
      rating_stars: number;
      urgency_timer_seconds: number;
      import_notes: string[];
      import_mode: "mirror" | "template" | "incomplete";
      publishable: boolean;
      storefront_theme: "dark_commerce" | "default";
      storefront_hero_tint: boolean;
      generation_niche: "black" | "white";
      offer_market?: "US" | "CA" | "AU" | "UK";
      policy_urls: {
        privacy?: string;
        terms?: string;
        refund?: string;
        shipping?: string;
      };
      source_business_name?: string;
      source_contact_email?: string;
      source_page_title?: string;
      favicon_url?: string;
      detected_language?: string;
      detected_language_confidence?: "high" | "medium" | "low";
      detected_language_source?: "html-lang" | "og-locale" | "text-heuristic" | "fallback";
    }>("/presells/import-from-url", payload);
  },

  async update(id: string, data: Partial<Presell>) {
    return apiClient.put<Presell>(`/presells/${id}`, data);
  },

  async delete(id: string) {
    return apiClient.delete(`/presells/${id}`);
  },

  async duplicate(id: string) {
    return apiClient.post<Presell>(`/presells/${id}/duplicate`);
  },

  async toggleStatus(id: string, status: Presell["status"]) {
    return apiClient.patch<Presell>(`/presells/${id}/status`, { status });
  },

  async getCompliance(id: string) {
    return apiClient.get<PresellComplianceStateDto>(`/presells/${id}/compliance`);
  },

  async runComplianceAudit(id: string, opts?: { skip_probe?: boolean }) {
    return apiClient.post<{
      disclaimer: string;
      audit_id: string;
      evaluation: {
        rules_version: string;
        evaluated_at: string;
        gate: string;
        google: unknown;
        microsoft: unknown;
        results: PresellComplianceResultDto[];
        content_fingerprint: string;
        disclaimer: string;
      };
      suggestions: unknown[];
    }>(`/presells/${id}/compliance/audit`, { skip_probe: opts?.skip_probe === true });
  },

  async submitComplianceDecision(
    id: string,
    body: {
      audit_id: string;
      rule_id: string;
      decision: "override_pass" | "acknowledge" | "dispute";
      reason: string;
    },
  ) {
    return apiClient.post<{
      decision: { id: string; rule_id: string; decision: string; created_at: string };
      latest_audit: PresellComplianceAuditDto | null;
      disclaimer: string;
    }>(`/presells/${id}/compliance/decisions`, body);
  },

  async getAiQuota() {
    return apiClient.get<{
      plan_type: string | null;
      limit: number | null;
      used: number;
      remaining: number | null;
      privileged: boolean;
      month: string;
      openai_configured: boolean;
    }>("/presells/ai/quota");
  },

  async generateReviewCopy(
    id: string,
    body?: {
      force?: boolean;
      preview?: boolean;
      deterministic_only?: boolean;
      angle?: "landing" | "review" | "advertorial";
    },
  ) {
    return apiClient.post<{
      preview: boolean;
      applied: boolean;
      page_id?: string;
      copy: {
        title: string;
        subtitle: string;
        sales_text: string;
        source: "llm" | "deterministic";
        model: string | null;
      };
      quota: {
        plan_type: string | null;
        limit: number | null;
        used: number;
        remaining: number | null;
        month: string;
      };
      llm_error: string | null;
      note?: string;
      error?: string;
      code?: string;
    }>(`/presells/${id}/generate-review-copy`, body ?? {});
  },

  async analyzeDisapproval(id: string, text: string) {
    return apiClient.post<{
      page_id: string;
      hints: Array<{ code: string; title: string; steps: string[] }>;
      disclaimer: string;
    }>(`/presells/${id}/analyze-disapproval`, { text });
  },

  async spawnVariantPack(id: string, body?: { create_rotator?: boolean; deterministic_only?: boolean }) {
    return apiClient.post<{
      source: "llm" | "deterministic";
      model: string | null;
      llm_error: string | null;
      pages: {
        landing: { id: string; type: string; slug: string; status: string };
        review: { id: string; type: string; slug: string; status: string };
        advertorial: { id: string; type: string; slug: string; status: string };
      };
      quota: {
        plan_type: string | null;
        limit: number | null;
        used: number;
        remaining: number | null;
        month: string;
      };
      note?: string;
    }>(`/presells/${id}/spawn-variant-pack`, body ?? { create_rotator: true });
  },

  async getCount() {
    return apiClient.get<{ count: number }>("/presells/count");
  },

  async getDomains(id: string) {
    return apiClient.get<{
      presell_id: string;
      custom_domain_id: string | null;
      bindings: DomainBindingDto[];
      available_domains: Array<{
        id: string;
        hostname: string;
        status: string;
        purpose: string;
        is_default: boolean;
        is_active: boolean;
        health_status: string;
        routing_role: DomainRoutingRole;
        routing_priority: number;
        https_reachable_cached: boolean | null;
      }>;
      routing_events: DomainRoutingEventDto[];
    }>(`/presells/${encodeURIComponent(id)}/domains`);
  },

  async setDomains(
    id: string,
    bindings: Array<{
      custom_domain_id: string;
      role: DomainRoutingRole;
      priority?: number;
      is_active?: boolean;
    }>,
  ) {
    return apiClient.put<{
      presell_id: string;
      primary_domain_id: string | null;
      bindings: DomainBindingDto[];
    }>(`/presells/${encodeURIComponent(id)}/domains`, { bindings });
  },

  async swapPrimaryDomain(id: string, payload: { target_domain_id: string; reason?: string }) {
    return apiClient.post<{
      ok: boolean;
      presell_id: string;
      previous_domain_id: string | null;
      target_domain_id: string;
    }>(`/presells/${encodeURIComponent(id)}/domains/swap-primary`, payload);
  },

  async rollbackPrimaryDomain(id: string, reason?: string) {
    return apiClient.post<{
      ok: boolean;
      presell_id: string;
      previous_domain_id: string | null;
      target_domain_id: string;
    }>(`/presells/${encodeURIComponent(id)}/domains/rollback`, reason ? { reason } : {});
  },

  /** Upload de imagem para o editor manual (galeria, imagem, depoimentos, etc.). */
  async uploadBuilderMedia(file: File) {
    const form = new FormData();
    form.append("image", file);
    const token = localStorage.getItem("clickora_token");
    const base = getApiBaseUrl().replace(/\/$/, "");
    try {
      const res = await fetch(`${base}/presells/builder-media`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        url?: string;
        storage?: "r2" | "local";
      };
      if (!res.ok) {
        return { data: null as { url: string; storage?: "r2" | "local" } | null, error: body.error || `Erro ${res.status}` };
      }
      if (!body.url) {
        return { data: null, error: "Resposta inválida do servidor." };
      }
      return { data: { url: body.url, storage: body.storage }, error: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro de rede";
      return { data: null, error: msg };
    }
  },
};
