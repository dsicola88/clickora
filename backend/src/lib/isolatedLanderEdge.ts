/**
 * DNS / edge do hosting isolado (fora do projecto Vercel partilhado).
 * Defeito: landers.dclickora.com — sobrescrever com ISOLATED_LANDER_CNAME.
 */
import { dnsRecordNameForHostname } from "./vercelProjectDomains";

export function isolatedLanderCnameTarget(): string {
  const raw = (process.env.ISOLATED_LANDER_CNAME || "").trim().toLowerCase().replace(/\.$/, "");
  return raw || "landers.dclickora.com";
}

export function isolatedLanderConfigured(): boolean {
  return Boolean((process.env.ISOLATED_LANDER_CNAME || "").trim()) || process.env.NODE_ENV !== "production";
}

export function isolatedHostingDnsHint(hostname: string): { host: string; target: string; note: string } {
  const target = isolatedLanderCnameTarget();
  const host = dnsRecordNameForHostname(hostname);
  if (host === "@") {
    return {
      host: "@",
      target,
      note: `Hosting isolado (Cloudflare): no apex use CNAME flattening / ALIAS para ${target} (não use o A da Vercel 216.198.79.1). TXT de posse continua obrigatório.`,
    };
  }
  return {
    host,
    target,
    note: `Hosting isolado: CNAME «${host}» → ${target}. SSL via Cloudflare no lander-worker. Não aponte para cname.vercel-dns.com.`,
  };
}
