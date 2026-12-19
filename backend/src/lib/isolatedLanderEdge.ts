/**
 * DNS / edge do hosting isolado (fora do projecto Vercel partilhado).
 *
 * Preferência:
 * 1) ISOLATED_LANDER_CNAME (excepto o hostname antigo já morto)
 * 2) Hostname público Railway do serviço API
 * 3) Hostname actual do serviço clickora
 */
import { dnsRecordNameForHostname } from "./vercelProjectDomains";

/** Hostname público actual do serviço clickora (conta Railway dclickoraoficial). */
export const ISOLATED_LANDER_RAILWAY_HOST = "clickora-production-f24a0a3c.up.railway.app";

/** Hostname antigo — Application not found após a troca de conta Railway. */
export const ISOLATED_LANDER_DEAD_RAILWAY_HOST = "clickora-production.up.railway.app";

function cleanHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "");
}

export function isolatedLanderCnameTarget(): string {
  const raw = cleanHost(process.env.ISOLATED_LANDER_CNAME || "");
  if (raw && raw !== ISOLATED_LANDER_DEAD_RAILWAY_HOST) return raw;
  const railway =
    cleanHost(process.env.RAILWAY_PUBLIC_DOMAIN || "") ||
    cleanHost(
      (process.env.RAILWAY_STATIC_URL || "")
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/\/.*$/, ""),
    );
  if (railway && railway !== ISOLATED_LANDER_DEAD_RAILWAY_HOST) return railway;
  return ISOLATED_LANDER_RAILWAY_HOST;
}

export function isolatedLanderConfigured(): boolean {
  return true;
}

export function isolatedHostingDnsHint(hostname: string): { host: string; target: string; note: string } {
  const target = isolatedLanderCnameTarget();
  const host = dnsRecordNameForHostname(hostname);
  const isRailway = target.includes("railway.app");
  if (host === "@") {
    return {
      host: "@",
      target,
      note: isRailway
        ? `Hosting isolado (Railway, fora do Vercel): no apex use CNAME flattening / ALIAS para ${target}. A Clickora regista o Custom Domain no Railway. TXT _dclickora-verify e TXT Railway obrigatórios. Não use o A da Vercel 216.198.79.1.`
        : `Hosting isolado: no apex use CNAME flattening / ALIAS para ${target} (não use o A da Vercel 216.198.79.1). TXT de posse continua obrigatório.`,
    };
  }
  return {
    host,
    target,
    note: isRailway
      ? `Hosting isolado: CNAME «${host}» → ${target}. A Clickora adiciona ${hostname} como Custom Domain no Railway. Não aponte para cname.vercel-dns.com.`
      : `Hosting isolado: CNAME «${host}» → ${target}. SSL no edge isolado. Não aponte para cname.vercel-dns.com.`,
  };
}
