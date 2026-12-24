import {
  isVercelConfigured,
  probeHostnameHttps,
  vercelGetProjectDomain,
  vercelVerifyProjectDomain,
} from "./vercelProjectDomains";
import type { CustomDomainSslLive } from "./customDomainSslState";
import { checkIsolatedDnsPointer, probeIsolatedHostnameHttps } from "./isolatedDomainDnsCheck";
import { edgeAllRoutingTargets, isolatedServiceHostname } from "./isolatedEdgeDomains";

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
  const serviceHost = isolated ? isolatedServiceHostname(row.hostname) : row.hostname;
  let httpsReachable = isolated
    ? await probeIsolatedHostnameHttps(serviceHost)
    : await probeHostnameHttps(row.hostname);

  if (isolated) {
    const extraTargets = await edgeAllRoutingTargets(row.hostname).catch(() => [] as string[]);
    const pointer = await checkIsolatedDnsPointer(serviceHost, undefined, undefined, extraTargets);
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