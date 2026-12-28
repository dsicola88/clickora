/**
 * Hosting isolado: um só ponto de entrada para o alojamento do domínio do afiliado.
 * Domínios novos vão para o Cloudflare for SaaS quando está configurado; os que já existem no
 * Railway continuam lá até serem migrados. A UI recebe sempre o mesmo resumo (registos + certificado).
 */
import dns from "node:dns/promises";
import {
  cloudflareEnsureCustomHostname,
  cloudflareFindCustomHostname,
  cloudflareOwnershipTxtName,
  cloudflareRemoveCustomHostname,
  cloudflareRetryCustomHostnameSsl,
  cloudflareSaasCnameTarget,
  isCloudflareSaasConfigured,
  type CloudflareCustomHostname,
} from "./cloudflareCustomHostnames";
import { checkIsolatedDnsPointer } from "./isolatedDomainDnsCheck";
import {
  isRailwayDomainApiConfigured,
  railwayEnsureCustomDomain,
  railwayFindCustomDomain,
  railwayIssueCertificate,
  railwayRemoveCustomDomain,
  railwayRoutingCnameTarget,
  railwayRoutingCnameTargets,
  railwayVerificationTxt,
  summarizeRailwayGoLive,
  type RailwayCustomDomainStatus,
  type RailwayGoLiveSummary,
} from "./railwayCustomDomains";
import { dnsRecordNameForHostname } from "./vercelProjectDomains";

export type EdgeProvider = "cloudflare" | "railway";

export type EdgeGoLiveSummary = RailwayGoLiveSummary;

export type EdgeDomain =
  | { provider: "cloudflare"; id: string; hostname: string; verified: boolean; cloudflare: CloudflareCustomHostname }
  | { provider: "railway"; id: string; hostname: string; verified: boolean; railway: RailwayCustomDomainStatus };

function fromCloudflare(d: CloudflareCustomHostname): EdgeDomain {
  return { provider: "cloudflare", id: d.id, hostname: d.hostname, verified: d.status === "active", cloudflare: d };
}

function fromRailway(d: RailwayCustomDomainStatus): EdgeDomain {
  return { provider: "railway", id: d.id, hostname: d.domain, verified: d.verified, railway: d };
}

/**
 * Hostname onde o Cloudflare for SaaS emite o certificado.
 * No domínio raiz o ALIAS achata para endereços A da Cloudflare e a zona gratuita não tem
 * «apex proxying»: a validação fica presa para sempre («does not CNAME»). O certificado sai
 * num CNAME real em `www`. Subdomínios (`go.marca.com`) já são CNAME e ficam como estão.
 */
export function cloudflareCertificateHostname(hostname: string): string {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host || host.startsWith("www.")) return host;
  if (dnsRecordNameForHostname(host) !== "@") return host;
  return `www.${host}`;
}

/** Hostname que o probe HTTPS/DNS deve usar. Sem Cloudflare, é o hostname guardado na conta. */
export function isolatedServiceHostname(hostname: string): string {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!isCloudflareSaasConfigured()) return host;
  return cloudflareCertificateHostname(host);
}

export type PublicHostnameDomain = {
  hostname: string;
  hostingMode?: string | null;
  vercelDomainRegistered?: boolean | null;
};

/**
 * Hostname a usar em links públicos (presell, tracking, rotadores): o que tem certificado.
 * Só domínios no hosting isolado mudam; os restantes mantêm o hostname guardado.
 */
export function publicDomainHostname(domain: PublicHostnameDomain): string {
  if (domain.hostingMode !== "isolated_cf" || domain.vercelDomainRegistered) return domain.hostname;
  return isolatedServiceHostname(domain.hostname) || domain.hostname;
}

/** Move um URL gravado no hostname guardado para o hostname público do mesmo domínio. */
export function rehomeDomainUrl(url: string, domain: PublicHostnameDomain): string {
  const stored = domain.hostname.trim().toLowerCase().replace(/\.$/, "");
  const target = publicDomainHostname(domain).trim().toLowerCase();
  if (!stored || !target || stored === target) return url;
  try {
    const u = new URL(url.trim());
    if (u.hostname.toLowerCase().replace(/\.$/, "") !== stored) return url;
    u.hostname = target;
    return u.toString();
  } catch {
    return url;
  }
}

export function isEdgeDomainApiConfigured(): boolean {
  return isCloudflareSaasConfigured() || isRailwayDomainApiConfigured();
}

export function edgeProviderForNewDomains(): EdgeProvider | null {
  if (isCloudflareSaasConfigured()) return "cloudflare";
  if (isRailwayDomainApiConfigured()) return "railway";
  return null;
}

/** Cloudflare primeiro: um hostname já criado lá (domínio novo ou em migração) manda sobre o Railway. */
export async function edgeFindDomain(hostname: string): Promise<EdgeDomain | null> {
  if (isCloudflareSaasConfigured()) {
    const certHost = cloudflareCertificateHostname(hostname);
    const cf = await cloudflareFindCustomHostname(certHost).catch(() => null);
    if (cf) return fromCloudflare(cf);
    // Apex antigo, criado antes do certificado passar para www: só conta se o SSL já estiver activo.
    if (certHost !== hostname.trim().toLowerCase().replace(/\.$/, "")) {
      const apex = await cloudflareFindCustomHostname(hostname).catch(() => null);
      if (apex && apex.status === "active" && apex.sslStatus === "active") return fromCloudflare(apex);
    }
  }
  if (isRailwayDomainApiConfigured()) {
    const rw = await railwayFindCustomDomain(hostname).catch(() => null);
    if (rw) return fromRailway(rw);
  }
  return null;
}

export async function edgeEnsureDomain(
  hostname: string,
): Promise<
  | { ok: true; domain: EdgeDomain; created: boolean }
  | { ok: false; error: string; limitReached: boolean }
> {
  const existing = await edgeFindDomain(hostname);
  if (existing) return { ok: true, domain: existing, created: false };
  const provider = edgeProviderForNewDomains();
  if (provider === "cloudflare") {
    const certHost = cloudflareCertificateHostname(hostname);
    const stored = hostname.trim().toLowerCase().replace(/\.$/, "");
    if (certHost !== stored) {
      // O hostname do apex nunca activa nesta conta: tirá-lo evita a validação presa.
      await cloudflareRemoveCustomHostname(stored).catch(() => undefined);
    }
    const out = await cloudflareEnsureCustomHostname(certHost);
    return out.ok ? { ok: true, domain: fromCloudflare(out.domain), created: out.created } : out;
  }
  if (provider === "railway") {
    const out = await railwayEnsureCustomDomain(hostname);
    return out.ok ? { ok: true, domain: fromRailway(out.domain), created: out.created } : out;
  }
  return {
    ok: false,
    limitReached: false,
    error: "O alojamento isolado não está configurado no servidor (Cloudflare for SaaS ou Railway).",
  };
}

/** Remove de todos os alojamentos (um domínio em migração pode existir nos dois). */
export async function edgeRemoveDomain(hostname: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const certHost = cloudflareCertificateHostname(hostname);
  const results = await Promise.all([
    cloudflareRemoveCustomHostname(hostname),
    ...(certHost === hostname.trim().toLowerCase().replace(/\.$/, "")
      ? []
      : [cloudflareRemoveCustomHostname(certHost)]),
    railwayRemoveCustomDomain(hostname),
  ]);
  const failed = results.find((r): r is { ok: false; error: string } => !r.ok);
  return failed ?? { ok: true };
}

/** TXT do alojamento (além do `_dclickora-verify`), nome completo. */
export function edgeVerificationTxt(domain: EdgeDomain): { name: string; value: string } | null {
  if (domain.provider === "railway") return railwayVerificationTxt(domain.railway);
  const txt = domain.cloudflare.ownershipTxt;
  if (!txt) return null;
  return { name: txt.name || cloudflareOwnershipTxtName(domain.hostname), value: txt.value };
}

export function edgeRoutingCnameTarget(domain: EdgeDomain): string | null {
  if (domain.provider === "railway") return railwayRoutingCnameTarget(domain.railway);
  return cloudflareSaasCnameTarget() || null;
}

export function edgeRoutingCnameTargets(domain: EdgeDomain): string[] {
  if (domain.provider === "railway") return railwayRoutingCnameTargets(domain.railway);
  const t = cloudflareSaasCnameTarget();
  return t ? [t] : [];
}

/**
 * Todos os alvos válidos para este hostname. Durante a migração o DNS ainda pode apontar para o
 * Railway enquanto o Cloudflare já tem o hostname: os dois contam, para não gerar falsas quedas.
 */
export async function edgeAllRoutingTargets(hostname: string): Promise<string[]> {
  const out = new Set<string>();
  const cfTarget = isCloudflareSaasConfigured() ? cloudflareSaasCnameTarget() : "";
  if (cfTarget) out.add(cfTarget);
  if (isRailwayDomainApiConfigured()) {
    const rw = await railwayFindCustomDomain(hostname).catch(() => null);
    if (rw) for (const t of railwayRoutingCnameTargets(rw)) out.add(t);
  }
  return [...out];
}

export async function edgeRetryCertificate(domain: EdgeDomain): Promise<{ ok: true } | { ok: false; error: string }> {
  if (domain.provider === "railway") return railwayIssueCertificate(domain.id);
  return cloudflareRetryCustomHostnameSsl(domain.id);
}

export type CloudflareDnsObservation = {
  pointerOk: boolean;
  /** O que o DNS público mostra hoje para o hostname (CNAME ou IPs); vazio = nada. */
  pointerSeen: string;
  txtOk: boolean;
  txtSeen: string;
};

function cloudflareCertificateState(sslStatus: string): EdgeGoLiveSummary["certificate"] {
  const s = sslStatus.toLowerCase();
  if (s === "active") return "valid";
  if (/timed_out|expired|deleted|inactive|deactivating/.test(s)) return "failed";
  if (/pending_issuance|pending_deployment|staging|holding_deployment|backup_issued/.test(s)) return "issuing";
  return "pending";
}

/** Estado Cloudflare (posse + certificado) e o DNS observado, na mesma forma que o resumo Railway. */
export function summarizeCloudflareGoLive(
  domain: CloudflareCustomHostname,
  target: string,
  obs: CloudflareDnsObservation,
): EdgeGoLiveSummary {
  const hostnameActive = domain.status === "active";
  let certificate = cloudflareCertificateState(domain.sslStatus);
  const label = dnsRecordNameForHostname(domain.hostname);
  const records: EdgeGoLiveSummary["records"] = [
    {
      type: "CNAME",
      host: label,
      required: target,
      current: obs.pointerSeen,
      ok: obs.pointerOk || (hostnameActive && certificate === "valid"),
    },
  ];
  if (domain.ownershipTxt) {
    records.push({
      type: "TXT",
      host: label === "@" ? "_cf-custom-hostname" : `_cf-custom-hostname.${label}`,
      required: domain.ownershipTxt.value,
      current: obs.txtSeen,
      ok: hostnameActive || obs.txtOk,
    });
  }
  const dnsOk = records.every((r) => r.ok);
  if (certificate === "pending" && dnsOk && hostnameActive) certificate = "issuing";
  const pending = records.filter((r) => !r.ok);

  let message: string | null = null;
  if (domain.status === "blocked" || domain.status === "pending_blocked") {
    message = "O Cloudflare bloqueou este hostname. Contacte o suporte da dclickora.";
  } else if (pending.length > 0) {
    const parts = pending.map((r) => {
      const seen = r.current ? ` (hoje o DNS mostra «${r.current.slice(0, 80)}»)` : " (o DNS ainda não mostra nenhum valor)";
      return `${r.type} «${r.host}» → ${r.required}${seen}`;
    });
    message =
      `Falta confirmar no DNS: ${parts.join("; ")}. ` +
      (label === "@"
        ? "No domínio raiz use ALIAS/CNAME flattening. "
        : label === "www"
          ? `O CNAME tem de ser real em www (não ALIAS no @). A URL do anúncio é https://${domain.hostname}. `
          : "") +
      "Depois da mudança a confirmação pode levar de alguns minutos até 1 hora.";
  } else if (!hostnameActive) {
    const why = (domain.verificationErrors[0] || "").trim();
    message =
      label === "@"
        ? `O Cloudflare não emite SSL no domínio raiz: o ALIAS não é um CNAME para ${target}. ` +
          `Crie o CNAME «www» → ${target} e use https://www.${domain.hostname} nos anúncios.`
        : `O CNAME ainda não foi aceite pela Cloudflare${why ? ` (${why.slice(0, 160)})` : ""}. ` +
          `Confirme «${label}» → ${target} e o TXT de posse.`;
  } else if (certificate === "failed") {
    const why = (domain.sslValidationErrors[0] || domain.verificationErrors[0] || "").trim();
    message = `A emissão do certificado SSL falhou${why ? ` (${why.slice(0, 160)})` : ""}. O sistema volta a pedir automaticamente.`;
  } else if (certificate !== "valid") {
    message = "DNS confirmado. O certificado SSL está a ser emitido (normalmente poucos minutos).";
  }

  return {
    dns_ok: dnsOk,
    certificate,
    certificate_retryable: certificate === "failed" && dnsOk,
    records,
    message,
  };
}

const DNS_LOOKUP_MS = 4_000;

function withTimeout<T>(p: Promise<T>, fallback: T): Promise<T> {
  return Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), DNS_LOOKUP_MS))]);
}

export async function observeCloudflareDns(
  hostname: string,
  target: string,
  ownershipTxt: { name: string; value: string } | null,
): Promise<CloudflareDnsObservation> {
  const [pointer, cnames, ips, txts] = await Promise.all([
    checkIsolatedDnsPointer(hostname, undefined, target),
    withTimeout(dns.resolveCname(hostname), [] as string[]),
    withTimeout(dns.resolve4(hostname), [] as string[]),
    ownershipTxt ? withTimeout(dns.resolveTxt(ownershipTxt.name), [] as string[][]) : Promise.resolve([] as string[][]),
  ]);
  const txtValues = txts.map((chunks) => chunks.join("").trim()).filter(Boolean);
  const pointerSeen = cnames.length
    ? cnames[0]!.toLowerCase().replace(/\.$/, "")
    : ips.slice(0, 3).join(", ");
  return {
    pointerOk: pointer.ok,
    pointerSeen,
    txtOk: Boolean(ownershipTxt && txtValues.includes(ownershipTxt.value)),
    txtSeen: txtValues[0] ?? "",
  };
}

export async function edgeGoLive(domain: EdgeDomain): Promise<EdgeGoLiveSummary> {
  if (domain.provider === "railway") return summarizeRailwayGoLive(domain.railway);
  const target = cloudflareSaasCnameTarget();
  const cf = domain.cloudflare;
  const obs =
    cf.status === "active" && cf.sslStatus === "active"
      ? { pointerOk: true, pointerSeen: target, txtOk: true, txtSeen: cf.ownershipTxt?.value ?? "" }
      : await observeCloudflareDns(domain.hostname, target, edgeVerificationTxt(domain));
  return summarizeCloudflareGoLive(domain.cloudflare, target, obs);
}
