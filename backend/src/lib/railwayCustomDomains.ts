/**
 * Custom domains no serviço Railway da API — cada lander isolada, sem projecto Vercel partilhado.
 */
const RAILWAY_GQL = "https://backboard.railway.com/graphql/v2";
const TIMEOUT_MS = 12_000;

export type RailwayDnsRecord = {
  hostlabel: string;
  requiredValue: string;
  /** O que o Railway vê hoje no DNS público (vazio = ainda nada). */
  currentValue: string;
  recordType: string;
  status: string;
};

export type RailwayCustomDomainStatus = {
  id: string;
  domain: string;
  verified: boolean;
  verificationDnsHost: string | null;
  verificationToken: string | null;
  certificateStatus: string | null;
  certificateErrorMessage: string | null;
  certificateErrorType: string | null;
  certificateRetryable: boolean | null;
  dnsRecords: RailwayDnsRecord[];
};

type GqlResult<T> = { data?: T; errors?: Array<{ message?: string }> };

export function isRailwayDomainApiConfigured(): boolean {
  return Boolean(
    (process.env.RAILWAY_TOKEN || process.env.RAILWAY_API_TOKEN || "").trim() &&
      (process.env.RAILWAY_PROJECT_ID || "").trim() &&
      (process.env.RAILWAY_ENVIRONMENT_ID || "").trim() &&
      (process.env.RAILWAY_SERVICE_ID || "").trim(),
  );
}

function railwayToken(): string {
  return (process.env.RAILWAY_TOKEN || process.env.RAILWAY_API_TOKEN || "").trim();
}

function railwayIds(): { projectId: string; environmentId: string; serviceId: string } {
  return {
    projectId: (process.env.RAILWAY_PROJECT_ID || "").trim(),
    environmentId: (process.env.RAILWAY_ENVIRONMENT_ID || "").trim(),
    serviceId: (process.env.RAILWAY_SERVICE_ID || "").trim(),
  };
}

async function railwayGraphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const token = railwayToken();
  if (!token) throw new Error("RAILWAY_TOKEN em falta");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    };
    if ((process.env.RAILWAY_PROJECT_TOKEN || "").trim() === "1") {
      headers["project-access-token"] = token;
    }
    const res = await fetch(RAILWAY_GQL, {
      method: "POST",
      headers,
      body: JSON.stringify({ query, variables }),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => ({}))) as GqlResult<T>;
    if (!res.ok) {
      throw new Error(`Railway HTTP ${res.status}`);
    }
    if (json.errors?.length) {
      throw new Error(json.errors.map((e) => e.message || "erro GraphQL").join("; "));
    }
    if (!json.data) throw new Error("Railway: resposta vazia");
    return json.data;
  } finally {
    clearTimeout(timer);
  }
}

const DOMAIN_FIELDS = `
  id
  domain
  status {
    verified
    verificationDnsHost
    verificationToken
    certificateStatus
    certificateErrorMessage
    certificateErrorType
    certificateRetryable
    dnsRecords { hostlabel requiredValue currentValue status recordType }
  }
`;

function mapDomain(raw: {
  id: string;
  domain: string;
  status?: {
    verified?: boolean;
    verificationDnsHost?: string | null;
    verificationToken?: string | null;
    certificateStatus?: string | null;
    certificateErrorMessage?: string | null;
    certificateErrorType?: string | null;
    certificateRetryable?: boolean | null;
    dnsRecords?: Array<{
      hostlabel?: string;
      requiredValue?: string;
      currentValue?: string | null;
      status?: string;
      recordType?: string;
    }>;
  } | null;
}): RailwayCustomDomainStatus {
  return {
    id: raw.id,
    domain: raw.domain,
    verified: Boolean(raw.status?.verified),
    verificationDnsHost: raw.status?.verificationDnsHost ?? null,
    verificationToken: raw.status?.verificationToken ?? null,
    certificateStatus: raw.status?.certificateStatus ?? null,
    certificateErrorMessage: raw.status?.certificateErrorMessage ?? null,
    certificateErrorType: raw.status?.certificateErrorType ?? null,
    certificateRetryable: raw.status?.certificateRetryable ?? null,
    dnsRecords: (raw.status?.dnsRecords ?? []).map((r) => ({
      hostlabel: String(r.hostlabel ?? ""),
      requiredValue: String(r.requiredValue ?? ""),
      currentValue: String(r.currentValue ?? ""),
      recordType: String(r.recordType ?? ""),
      status: String(r.status ?? ""),
    })),
  };
}

function cleanDnsHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "");
}

export async function railwayFindCustomDomain(
  hostname: string,
): Promise<RailwayCustomDomainStatus | null> {
  if (!isRailwayDomainApiConfigured()) return null;
  const ids = railwayIds();
  const data = await railwayGraphql<{
    domains: {
      customDomains: Array<Parameters<typeof mapDomain>[0]>;
    };
  }>(
    `query ($projectId: String!, $environmentId: String!, $serviceId: String!) {
      domains(projectId: $projectId, environmentId: $environmentId, serviceId: $serviceId) {
        customDomains { ${DOMAIN_FIELDS} }
      }
    }`,
    ids,
  );
  const host = hostname.trim().toLowerCase();
  const found = (data.domains?.customDomains ?? []).find((d) => d.domain.toLowerCase() === host);
  return found ? mapDomain(found) : null;
}

/** Limite de Custom Domains do plano Railway: problema de capacidade da plataforma, não do subscritor. */
export function isRailwayDomainLimitError(message: string | null | undefined): boolean {
  return /domain limit|limit for your plan|upgrade to add more|maximum number of (custom )?domains/i.test(
    String(message ?? ""),
  );
}

export async function railwayEnsureCustomDomain(
  hostname: string,
): Promise<
  | { ok: true; domain: RailwayCustomDomainStatus; created: boolean }
  | { ok: false; error: string; limitReached: boolean }
> {
  if (!isRailwayDomainApiConfigured()) {
    return {
      ok: false,
      limitReached: false,
      error:
        "A API Railway para Custom Domains não está configurada (RAILWAY_TOKEN + IDs do serviço). Sem isto o domínio isolado não recebe SSL.",
    };
  }
  const host = hostname.trim().toLowerCase();
  try {
    const existing = await railwayFindCustomDomain(host);
    if (existing) return { ok: true, domain: existing, created: false };

    const avail = await railwayGraphql<{
      customDomainAvailable: { available: boolean; message?: string | null };
    }>(`query ($domain: String!) { customDomainAvailable(domain: $domain) { available message } }`, {
      domain: host,
    });
    if (!avail.customDomainAvailable?.available) {
      const again = await railwayFindCustomDomain(host);
      if (again) return { ok: true, domain: again, created: false };
      const error = avail.customDomainAvailable?.message || `O hostname ${host} não pode ser adicionado no Railway.`;
      return { ok: false, error, limitReached: isRailwayDomainLimitError(error) };
    }

    const ids = railwayIds();
    const created = await railwayGraphql<{ customDomainCreate: Parameters<typeof mapDomain>[0] }>(
      `mutation ($input: CustomDomainCreateInput!) {
        customDomainCreate(input: $input) { ${DOMAIN_FIELDS} }
      }`,
      { input: { ...ids, domain: host } },
    );
    return { ok: true, domain: mapDomain(created.customDomainCreate), created: true };
  } catch (e) {
    const again = await railwayFindCustomDomain(host).catch(() => null);
    if (again) return { ok: true, domain: again, created: false };
    const error = e instanceof Error ? e.message : String(e);
    return { ok: false, error, limitReached: isRailwayDomainLimitError(error) };
  }
}

/** Pede ao Railway nova emissão do certificado (mesmo CNAME/TXT; não muda o DNS do cliente). */
export async function railwayIssueCertificate(
  domainId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isRailwayDomainApiConfigured()) return { ok: false, error: "Railway não configurado" };
  try {
    await railwayGraphql<{ customDomainIssueCertificate: boolean }>(
      `mutation ($id: String!) { customDomainIssueCertificate(id: $id) }`,
      { id: domainId },
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type RailwayGoLiveCertificate = "valid" | "issuing" | "failed" | "pending";

export type RailwayGoLiveSummary = {
  dns_ok: boolean;
  certificate: RailwayGoLiveCertificate;
  /** Falha de certificado que o Railway diz poder repetir (com DNS já confirmado). */
  certificate_retryable: boolean;
  records: Array<{
    type: "CNAME" | "TXT" | "A";
    host: string;
    required: string;
    current: string;
    ok: boolean;
  }>;
  /** Próximo passo em linguagem simples (nulo quando já está tudo pronto). */
  message: string | null;
};

function recordKind(recordType: string, requiredValue: string): "CNAME" | "TXT" | "A" {
  const t = recordType.toUpperCase();
  if (t.includes("TXT") || /^railway-verify=/i.test(requiredValue)) return "TXT";
  if (/(^|_)A$/.test(t)) return "A";
  return "CNAME";
}

function certificateState(raw: string | null): RailwayGoLiveCertificate {
  const s = String(raw ?? "").toUpperCase();
  if (s.includes("VALID") && !s.includes("VALIDATING")) return "valid";
  if (s.includes("FAILED")) return "failed";
  if (s.includes("ISSUING") || s.includes("VALIDATING")) return "issuing";
  return "pending";
}

/** Estado DNS + certificado do Railway traduzido para o subscritor. */
export function summarizeRailwayGoLive(domain: RailwayCustomDomainStatus): RailwayGoLiveSummary {
  const records = domain.dnsRecords.map((r) => {
    const type = recordKind(r.recordType, r.requiredValue);
    const host = r.hostlabel.trim() || "@";
    return {
      type,
      host,
      required: type === "TXT" ? r.requiredValue.trim() : cleanDnsHost(r.requiredValue),
      current: r.currentValue.trim(),
      ok: /PROPAGATED/i.test(r.status),
    };
  });
  const dnsOk = records.length > 0 && records.every((r) => r.ok);
  const certificate = certificateState(domain.certificateStatus);
  const pending = records.filter((r) => !r.ok);

  let message: string | null = null;
  if (pending.length > 0) {
    const parts = pending.map((r) => {
      const seen = r.current ? ` (o Railway vê hoje «${r.current.slice(0, 80)}»)` : " (o Railway ainda não vê nenhum valor)";
      return `${r.type} «${r.host}» → ${r.required}${seen}`;
    });
    message =
      `O alojamento ainda não confirmou: ${parts.join("; ")}. ` +
      "Confirme o registo no painel DNS; depois da mudança a confirmação pode levar de alguns minutos até 1 hora.";
  } else if (certificate === "failed") {
    const why = (domain.certificateErrorMessage || "").trim();
    message = `A emissão do certificado SSL falhou${why ? ` (${why.slice(0, 160)})` : ""}. O sistema volta a pedir automaticamente.`;
  } else if (certificate !== "valid") {
    message = "DNS confirmado. O certificado SSL está a ser emitido (normalmente poucos minutos).";
  }

  return {
    dns_ok: dnsOk,
    certificate,
    certificate_retryable: certificate === "failed" && dnsOk && domain.certificateRetryable !== false,
    records,
    message,
  };
}

export async function railwayRemoveCustomDomain(
  hostname: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isRailwayDomainApiConfigured()) return { ok: true };
  try {
    const existing = await railwayFindCustomDomain(hostname);
    if (!existing) return { ok: true };
    await railwayGraphql<{ customDomainDelete: boolean }>(
      `mutation ($id: String!) { customDomainDelete(id: $id) }`,
      { id: existing.id },
    );
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export function railwayVerificationTxt(domain: RailwayCustomDomainStatus): {
  name: string;
  value: string;
} | null {
  const value = (domain.verificationToken || "").trim();
  if (!value) return null;
  const host = (domain.verificationDnsHost || `_railway-verify.${domain.domain}`).trim();
  return { name: host, value };
}

/** CNAME único que o Railway exige para este hostname (não o domínio partilhado do serviço). */
export function railwayRoutingCnameTarget(domain: RailwayCustomDomainStatus): string | null {
  for (const rec of domain.dnsRecords) {
    const value = cleanDnsHost(rec.requiredValue);
    if (!value) continue;
    if (value.includes(" ") || value.startsWith("railway-verify=")) continue;
    if (value.includes(".")) return value;
  }
  return null;
}

export function railwayRoutingCnameTargets(domain: RailwayCustomDomainStatus): string[] {
  const out = new Set<string>();
  const primary = railwayRoutingCnameTarget(domain);
  if (primary) out.add(primary);
  for (const rec of domain.dnsRecords) {
    const value = cleanDnsHost(rec.requiredValue);
    if (value.includes(".")) out.add(value);
  }
  return [...out];
}
