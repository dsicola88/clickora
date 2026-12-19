import {
  isVercelConfigured,
  probeHostnameHttps,
  vercelGetProjectDomain,
  vercelVerifyProjectDomain,
} from "./vercelProjectDomains";
import type { CustomDomainSslLive } from "./customDomainSslState";
import { checkIsolatedDnsPointer, probeIsolatedHostnameHttps } from "./isolatedDomainDnsCheck";
import {
  isRailwayDomainApiConfigured,
  railwayFindCustomDomain,
  railwayRoutingCnameTargets,
} from "./railwayCustomDomains";

/** CNAME únicos do Custom Domain Railway — o probe HTTPS tem de os aceitar, não só o host partilhado do serviço. */
export async function isolatedRailwayExtraTargets(hostname: string): Promise<string[]> {
  if (!isRailwayDomainApiConfigured()) return [];
  const railway = await railwayFindCustomDomain(hostname).catch(() => null);
  return railway ? railwayRoutingCnameTargets(railway) : [];
}

export type CustomDomainLiveSslInput = {
  status: string;
  hostname: string;
  vercelDomainRegistered: boolean;
  hostingMode?: string | null;
};

/**
 * Probe go-live: HTTPS no edge + estado Vercel.
 * O HTTPS é sempre testado (mesmo sem VERCEL_TOKEN) para não ficar eternamente
 * em «A activar segurança» quando o domínio já aponta para o A da Vercel.
 */
export async function probeCustomDomainLiveSsl(
  row: CustomDomainLiveSslInput,
): Promise<CustomDomainSslLive | null> {
  if (row.status !== "verified") return null;

  const isolated = row.hostingMode === "isolated_cf" || !row.vercelDomainRegistered;
  let httpsReachable = isolated
    ? await probeIsolatedHostnameHttps(row.hostname)
    : await probeHostnameHttps(row.hostname);

  if (isolated) {
    const extraTargets = await isolatedRailwayExtraTargets(row.hostname);
    const pointer = await checkIsolatedDnsPointer(row.hostname, undefined, undefined, extraTargets);
    if (!pointer.ok) httpsReachable = false;
    return { httpsReachable, vercelVerified: null, vercelMisconfigured: pointer.ok ? null : true };
  }

  if (!row.vercelDomainRegistered || !isVercelConfigured()) {
    return { httpsReachable, vercelVerified: null, vercelMisconfigured: null };
  }

  let v = await vercelGetProjectDomain(row.hostname);

  if (!httpsReachable) {
    await vercelVerifyProjectDomain(row.hostname);
    v = await vercelGetProjectDomain(row.hostname);
    httpsReachable = await probeHostnameHttps(row.hostname);
  }

  if (!v.ok) {
    return { httpsReachable, vercelVerified: null, vercelMisconfigured: null };
  }

  return {
    vercelVerified: v.verified,
    vercelMisconfigured: v.misconfigured,
    httpsReachable,
  };
}