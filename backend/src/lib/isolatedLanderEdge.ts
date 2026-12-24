/**
 * DNS / edge do hosting isolado (fora do projecto Vercel partilhado).
 *
 * Preferência:
 * 1) Cloudflare for SaaS (CLOUDFLARE_SAAS_CNAME_TARGET) quando configurado
 * 2) ISOLATED_LANDER_CNAME (excepto o hostname antigo já morto)
 * 3) Hostname público Railway do serviço API
 * 4) Hostname actual do serviço clickora
 */
import { cloudflareSaasCnameTarget, isCloudflareSaasConfigured } from "./cloudflareCustomHostnames";
import { dnsRecordNameForHostname } from "./vercelProjectDomains";

/** Hostname público actual do serviço clickora (conta Railway dclickoraoficial). */
export const ISOLATED_LANDER_RAILWAY_HOST = "clickora-production-f24a0a3c.up.railway.app";

/** Hostname antigo — Application not found após a troca de conta Railway. */
export const ISOLATED_LANDER_DEAD_RAILWAY_HOST = "clickora-production.up.railway.app";

function cleanHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.$/, "");
}

export function isolatedLanderCnameTarget(): string {
  if (isCloudflareSaasConfigured()) return cloudflareSaasCnameTarget();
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
  if (host === "@" && isCloudflareSaasConfigured()) {
    return {
      host: "www",
      target,
      note:
        `O SSL emite em www: CNAME «www» → ${target}. A URL do anúncio é https://www.${hostname}. ` +
        `Redireccione o domínio raiz para esse endereço. Não use ALIAS no @ — a Cloudflare não emite certificado no domínio raiz.`,
    };
  }
  if (host === "@") {
    return {
      host: "@",
      target,
      note: `Hosting isolado: no domínio raiz use ALIAS / CNAME flattening para ${target} (não use o A da Vercel 216.198.79.1). Os TXT de posse e de SSL indicados abaixo são obrigatórios.`,
    };
  }
  return {
    host,
    target,
    note: `Hosting isolado: CNAME «${host}» → ${target}. O certificado SSL é emitido automaticamente depois do DNS. Não aponte para cname.vercel-dns.com.`,
  };
}
