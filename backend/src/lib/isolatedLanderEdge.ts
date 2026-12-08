/**
 * DNS / edge do hosting isolado (fora do projecto Vercel partilhado).
 *
 * Preferência:
 * 1) ISOLATED_LANDER_CNAME (ex. landers.dclickora.com ou clickora-production.up.railway.app)
 * 2) Hostname público Railway do serviço API (mesmo IP/ASN ≠ Vercel)
 * 3) workers.dev do lander-worker (só útil com custom domain CF por hostname)
 */
import { dnsRecordNameForHostname } from "./vercelProjectDomains";

export function isolatedLanderCnameTarget(): string {
  const raw = (process.env.ISOLATED_LANDER_CNAME || "").trim().toLowerCase().replace(/\.$/, "");
  if (raw) return raw;
  const railway =
    (process.env.RAILWAY_PUBLIC_DOMAIN || "").trim().toLowerCase().replace(/\.$/, "") ||
    (process.env.RAILWAY_STATIC_URL || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
  if (railway) return railway;
  return "clickora-production.up.railway.app";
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
        ? `Hosting isolado (Railway, fora do Vercel): no apex use CNAME flattening / ALIAS para ${target}. Depois adicione o mesmo hostname como Custom Domain no serviço clickora (Railway). TXT de posse obrigatório. Não use o A da Vercel 216.198.79.1.`
        : `Hosting isolado: no apex use CNAME flattening / ALIAS para ${target} (não use o A da Vercel 216.198.79.1). TXT de posse continua obrigatório.`,
    };
  }
  return {
    host,
    target,
    note: isRailway
      ? `Hosting isolado: CNAME «${host}» → ${target}. No Railway → clickora → Settings → Networking → Custom Domain, adicione ${hostname}. Não aponte para cname.vercel-dns.com.`
      : `Hosting isolado: CNAME «${host}» → ${target}. SSL no edge isolado. Não aponte para cname.vercel-dns.com.`,
  };
}
