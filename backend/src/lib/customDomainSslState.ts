/**
 * Estado go-live / SSL do domínio personalizado (separado de DNS «verified»).
 *
 * - pending_dns: ainda a validar propriedade
 * - dns_verified: TXT/legado verificado, sem Vercel (sem SSL gerido)
 * - ssl_provisioning: DNS Vercel OK / a emitir certificado
 * - https_ready: HTTPS responde no hostname
 * - misconfigured: Vercel reporta DNS mal apontado
 * - unknown: sem dados suficientes
 */
export type CustomDomainSslState =
  | "pending_dns"
  | "dns_verified"
  | "ssl_provisioning"
  | "https_ready"
  | "misconfigured"
  | "unknown";

export type CustomDomainSslLive = {
  /** Vercel project domain.verified */
  vercelVerified?: boolean | null;
  /** Vercel project domain.misconfigured */
  vercelMisconfigured?: boolean | null;
  /** HEAD/GET https://hostname/ devolveu 2xx–499 (edge alcançável). */
  httpsReachable?: boolean | null;
};

export function resolveCustomDomainSslState(args: {
  status: string;
  vercelDomainRegistered: boolean;
  live?: CustomDomainSslLive | null;
  /** Cache persistido do último probe (lista rápida / health sem wait). */
  cachedHttpsReachable?: boolean | null;
  /** Hosting isolado (Cloudflare): HTTPS decide readiness sem Vercel. */
  isolatedHosting?: boolean;
}): { ssl_state: CustomDomainSslState; https_ready: boolean } {
  const status = String(args.status || "").toLowerCase();
  if (status === "pending") {
    return { ssl_state: "pending_dns", https_ready: false };
  }
  if (status !== "verified") {
    return { ssl_state: "unknown", https_ready: false };
  }

  const live =
    args.live ??
    (args.cachedHttpsReachable === true
      ? ({ httpsReachable: true } satisfies CustomDomainSslLive)
      : args.cachedHttpsReachable === false
        ? ({ httpsReachable: false } satisfies CustomDomainSslLive)
        : null);

  if (args.isolatedHosting || !args.vercelDomainRegistered) {
    if (args.isolatedHosting) {
      if (live?.httpsReachable === true) {
        return { ssl_state: "https_ready", https_ready: true };
      }
      if (live?.httpsReachable === false) {
        return { ssl_state: "ssl_provisioning", https_ready: false };
      }
      return { ssl_state: "dns_verified", https_ready: false };
    }
    // Legado TXT-only (sem Vercel): não marca https_ready sem evidência.
    return { ssl_state: "dns_verified", https_ready: false };
  }

  if (live?.vercelMisconfigured === true) {
    return { ssl_state: "misconfigured", https_ready: false };
  }
  if (live?.httpsReachable === true) {
    return { ssl_state: "https_ready", https_ready: true };
  }
  if (live?.vercelVerified === false) {
    return { ssl_state: "ssl_provisioning", https_ready: false };
  }
  // Verificado na app + Vercel registado; sem probe ainda → a provisionar SSL/edge
  return { ssl_state: "ssl_provisioning", https_ready: false };
}

export function sslStateLabelPt(state: CustomDomainSslState): string {
  switch (state) {
    case "pending_dns":
      return "À confirmar";
    case "dns_verified":
      return "Domínio confirmado";
    case "ssl_provisioning":
      return "A activar segurança";
    case "https_ready":
      return "Pronto para anúncios";
    case "misconfigured":
      return "Domínio mal apontado";
    default:
      return "Estado desconhecido";
  }
}
