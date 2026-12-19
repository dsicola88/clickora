/**
 * Custom domains no serviço Railway da API — cada lander isolada, sem projecto Vercel partilhado.
 */
const RAILWAY_GQL = "https://backboard.railway.com/graphql/v2";
const TIMEOUT_MS = 12_000;

export type RailwayCustomDomainStatus = {
  id: string;
  domain: string;
  verified: boolean;
  verificationDnsHost: string | null;
  verificationToken: string | null;
  certificateStatus: string | null;
  dnsRecords: Array<{ hostlabel: string; requiredValue: string; status: string }>;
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
    dnsRecords { hostlabel requiredValue status recordType }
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
    dnsRecords?: Array<{
      hostlabel?: string;
      requiredValue?: string;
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
    dnsRecords: (raw.status?.dnsRecords ?? []).map((r) => ({
      hostlabel: String(r.hostlabel ?? ""),
      requiredValue: String(r.requiredValue ?? ""),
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

export async function railwayEnsureCustomDomain(
  hostname: string,
): Promise<{ ok: true; domain: RailwayCustomDomainStatus } | { ok: false; error: string }> {
  if (!isRailwayDomainApiConfigured()) {
    return {
      ok: false,
      error:
        "A API Railway para Custom Domains não está configurada (RAILWAY_TOKEN + IDs do serviço). Sem isto o domínio isolado não recebe SSL.",
    };
  }
  const host = hostname.trim().toLowerCase();
  try {
    const existing = await railwayFindCustomDomain(host);
    if (existing) return { ok: true, domain: existing };

    const avail = await railwayGraphql<{
      customDomainAvailable: { available: boolean; message?: string | null };
    }>(`query ($domain: String!) { customDomainAvailable(domain: $domain) { available message } }`, {
      domain: host,
    });
    if (!avail.customDomainAvailable?.available) {
      const again = await railwayFindCustomDomain(host);
      if (again) return { ok: true, domain: again };
      return {
        ok: false,
        error: avail.customDomainAvailable?.message || `O hostname ${host} não pode ser adicionado no Railway.`,
      };
    }

    const ids = railwayIds();
    const created = await railwayGraphql<{ customDomainCreate: Parameters<typeof mapDomain>[0] }>(
      `mutation ($input: CustomDomainCreateInput!) {
        customDomainCreate(input: $input) { ${DOMAIN_FIELDS} }
      }`,
      { input: { ...ids, domain: host } },
    );
    return { ok: true, domain: mapDomain(created.customDomainCreate) };
  } catch (e) {
    const again = await railwayFindCustomDomain(host).catch(() => null);
    if (again) return { ok: true, domain: again };
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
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
