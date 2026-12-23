/**
 * Cloudflare for SaaS (Custom Hostnames) — domínio do afiliado servido pelo edge Cloudflare da dclickora.
 * O afiliado aponta CNAME/ALIAS para `CLOUDFLARE_SAAS_CNAME_TARGET`; o Cloudflare emite o SSL e o
 * Worker da zona encaminha para a API (mesmo HTML para todos os visitantes — sem cloaking).
 */
const CF_API = "https://api.cloudflare.com/client/v4";
const TIMEOUT_MS = 12_000;

export type CloudflareCustomHostname = {
  id: string;
  hostname: string;
  /** Estado do hostname (posse): active | pending | moved | blocked | … */
  status: string;
  /** Estado do certificado: initializing | pending_validation | pending_issuance | pending_deployment | active | …_timed_out */
  sslStatus: string;
  ownershipTxt: { name: string; value: string } | null;
  verificationErrors: string[];
  sslValidationErrors: string[];
};

type CfEnvelope<T> = {
  success?: boolean;
  result?: T;
  errors?: Array<{ code?: number; message?: string }>;
};

type RawCustomHostname = {
  id?: string;
  hostname?: string;
  status?: string;
  ssl?: {
    status?: string;
    validation_errors?: Array<{ message?: string }>;
  } | null;
  ownership_verification?: { type?: string; name?: string; value?: string } | null;
  verification_errors?: string[] | null;
};

function cleanHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

function cfToken(): string {
  return (process.env.CLOUDFLARE_API_TOKEN || "").trim();
}

function cfZoneId(): string {
  return (process.env.CLOUDFLARE_ZONE_ID || "").trim();
}

/** Hostname proxied da zona dclickora para onde o afiliado aponta o CNAME/ALIAS (fallback origin). */
export function cloudflareSaasCnameTarget(): string {
  return cleanHost(process.env.CLOUDFLARE_SAAS_CNAME_TARGET || "");
}

export function isCloudflareSaasConfigured(): boolean {
  return Boolean(cfToken() && cfZoneId() && cloudflareSaasCnameTarget());
}

/** Nome completo do TXT de posse que o Cloudflare pede para pré-validar o hostname. */
export function cloudflareOwnershipTxtName(hostname: string): string {
  return `_cf-custom-hostname.${cleanHost(hostname)}`;
}

async function cfRequest<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = cfToken();
  if (!token) throw new Error("CLOUDFLARE_API_TOKEN em falta");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${CF_API}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as CfEnvelope<T>;
    if (!res.ok || json.success === false) {
      const detail = (json.errors ?? [])
        .map((e) => `${e.code ?? ""}${e.code != null ? ": " : ""}${e.message ?? "erro"}`)
        .join("; ");
      throw new Error(detail || `Cloudflare HTTP ${res.status}`);
    }
    return json.result as T;
  } finally {
    clearTimeout(timer);
  }
}

export function mapCloudflareCustomHostname(raw: RawCustomHostname): CloudflareCustomHostname {
  const hostname = cleanHost(String(raw.hostname ?? ""));
  const ov = raw.ownership_verification;
  const ownershipTxt =
    ov && String(ov.type ?? "txt").toLowerCase() === "txt" && ov.name && ov.value
      ? { name: cleanHost(ov.name), value: String(ov.value).trim() }
      : null;
  return {
    id: String(raw.id ?? ""),
    hostname,
    status: String(raw.status ?? "").toLowerCase(),
    sslStatus: String(raw.ssl?.status ?? "").toLowerCase(),
    ownershipTxt,
    verificationErrors: (raw.verification_errors ?? []).map((e) => String(e)).filter(Boolean),
    sslValidationErrors: (raw.ssl?.validation_errors ?? [])
      .map((e) => String(e?.message ?? ""))
      .filter(Boolean),
  };
}

export async function cloudflareFindCustomHostname(hostname: string): Promise<CloudflareCustomHostname | null> {
  if (!isCloudflareSaasConfigured()) return null;
  const host = cleanHost(hostname);
  const rows = await cfRequest<RawCustomHostname[]>(
    "GET",
    `/zones/${encodeURIComponent(cfZoneId())}/custom_hostnames?hostname=${encodeURIComponent(host)}`,
  );
  const found = (rows ?? []).find((r) => cleanHost(String(r.hostname ?? "")) === host);
  return found ? mapCloudflareCustomHostname(found) : null;
}

/** Quota de Custom Hostnames da conta (limite da plataforma, não do subscritor). */
export function isCloudflareHostnameLimitError(message: string | null | undefined): boolean {
  return /quota|exceeded the maximum|limit (of|for) custom hostnames|too many custom hostnames/i.test(
    String(message ?? ""),
  );
}

const SSL_SETTINGS = {
  method: "http",
  type: "dv",
  settings: { min_tls_version: "1.2" },
} as const;

export async function cloudflareEnsureCustomHostname(
  hostname: string,
): Promise<
  | { ok: true; domain: CloudflareCustomHostname; created: boolean }
  | { ok: false; error: string; limitReached: boolean }
> {
  if (!isCloudflareSaasConfigured()) {
    return {
      ok: false,
      limitReached: false,
      error:
        "O Cloudflare for SaaS não está configurado (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ZONE_ID, CLOUDFLARE_SAAS_CNAME_TARGET).",
    };
  }
  const host = cleanHost(hostname);
  try {
    const existing = await cloudflareFindCustomHostname(host);
    if (existing) return { ok: true, domain: existing, created: false };
    const created = await cfRequest<RawCustomHostname>(
      "POST",
      `/zones/${encodeURIComponent(cfZoneId())}/custom_hostnames`,
      { hostname: host, ssl: SSL_SETTINGS },
    );
    return { ok: true, domain: mapCloudflareCustomHostname(created), created: true };
  } catch (e) {
    const again = await cloudflareFindCustomHostname(host).catch(() => null);
    if (again) return { ok: true, domain: again, created: false };
    const error = e instanceof Error ? e.message : String(e);
    return { ok: false, error, limitReached: isCloudflareHostnameLimitError(error) };
  }
}

/** Reinicia a validação/emissão do certificado (mesmo DNS do afiliado). */
export async function cloudflareRetryCustomHostnameSsl(
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isCloudflareSaasConfigured()) return { ok: false, error: "Cloudflare não configurado" };
  try {
    await cfRequest<RawCustomHostname>(
      "PATCH",
      `/zones/${encodeURIComponent(cfZoneId())}/custom_hostnames/${encodeURIComponent(id)}`,
      { ssl: SSL_SETTINGS },
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function cloudflareRemoveCustomHostname(
  hostname: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isCloudflareSaasConfigured()) return { ok: true };
  try {
    const existing = await cloudflareFindCustomHostname(hostname);
    if (!existing) return { ok: true };
    await cfRequest<{ id?: string }>(
      "DELETE",
      `/zones/${encodeURIComponent(cfZoneId())}/custom_hostnames/${encodeURIComponent(existing.id)}`,
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
