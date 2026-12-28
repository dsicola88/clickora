import type { CustomDomainDto, CustomDomainPendingDns } from "@/types/api";

/**
 * Sufixos públicos de dois níveis mais usados por afiliados (subconjunto da Public Suffix List).
 * Manter igual a `MULTI_LABEL_PUBLIC_SUFFIXES` em `backend/src/lib/vercelProjectDomains.ts`.
 */
export const MULTI_LABEL_PUBLIC_SUFFIXES: ReadonlySet<string> = new Set([
  // Brasil
  "com.br", "net.br", "org.br", "app.br", "art.br", "blog.br", "dev.br", "eco.br", "emp.br", "eng.br",
  "ind.br", "inf.br", "log.br", "med.br", "nom.br", "ong.br", "pro.br", "rec.br", "srv.br", "tec.br",
  "tur.br", "tv.br", "vlog.br", "wiki.br", "adv.br", "arq.br", "psi.br", "seg.br", "edu.br", "gov.br",
  // Reino Unido
  "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "net.uk", "ac.uk", "gov.uk",
  // Austrália / Nova Zelândia
  "com.au", "net.au", "org.au", "id.au", "asn.au", "edu.au", "gov.au",
  "co.nz", "net.nz", "org.nz", "ac.nz", "gen.nz", "school.nz", "govt.nz",
  // América Latina
  "com.mx", "net.mx", "org.mx", "edu.mx", "gob.mx",
  "com.ar", "net.ar", "org.ar", "edu.ar", "gob.ar",
  "com.co", "net.co", "org.co", "edu.co", "gov.co",
  "com.pe", "net.pe", "org.pe", "com.cl", "com.uy", "com.py", "com.bo", "com.ec", "com.ve",
  "com.gt", "com.do", "com.sv", "com.pa", "co.cr",
  // África do Sul / Japão / Índia
  "co.za", "net.za", "org.za", "web.za", "ac.za", "gov.za",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "go.jp", "gr.jp",
  "co.in", "net.in", "org.in", "firm.in", "gen.in", "ind.in", "ac.in", "edu.in", "gov.in",
  // Europa
  "com.pt", "org.pt", "edu.pt", "gov.pt",
  "com.es", "nom.es", "org.es", "edu.es", "gob.es",
  "com.tr", "net.tr", "org.tr", "biz.tr", "info.tr", "gen.tr", "web.tr", "edu.tr", "gov.tr",
  "com.pl", "net.pl", "org.pl", "com.ua", "co.il", "org.il",
  // Ásia / outros
  "com.cn", "net.cn", "org.cn", "com.hk", "com.tw", "com.sg", "com.my", "co.id", "co.th", "com.ph",
  "co.kr", "com.vn", "com.pk", "com.sa", "com.eg", "com.ng", "co.ke",
]);

/** Nome relativo do registo DNS na zona do domínio registável (`@` no apex, `promo.lp` em `promo.lp.example.com`). */
export function dnsRecordNameForHostname(hostname: string): string {
  const parts = hostname.trim().toLowerCase().replace(/\.+$/, "").split(".").filter(Boolean);
  const suffixLabels = parts.length >= 3 && MULTI_LABEL_PUBLIC_SUFFIXES.has(parts.slice(-2).join(".")) ? 2 : 1;
  const registrableLabels = suffixLabels + 1;
  if (parts.length <= registrableLabels) return "@";
  return parts.slice(0, parts.length - registrableLabels).join(".");
}

/** O mesmo IP que `VERCEL_APEX_A_RECORD` no backend e o que a Vercel mostra em Domains. */
export const VERCEL_APEX_A_RECORD = "216.198.79.1";

/** Alinhado com `vercelCnameHint` no backend — garante CNAME/A na UI mesmo se `pending_dns` não vier na API. */
export function buildVercelCnameHint(hostname: string): { host: string; target: string; note: string } {
  const sub = dnsRecordNameForHostname(hostname);
  if (sub !== "@") {
    if (sub === "www") {
      return {
        host: "www",
        target: "cname.vercel-dns.com",
        note:
          "No painel DNS, crie um CNAME de «www» (ou o nome completo indicado pelo registrador) para cname.vercel-dns.com.",
      };
    }
    return {
      host: sub,
      target: "cname.vercel-dns.com",
      note: `Crie um CNAME do nome «${sub}» para cname.vercel-dns.com (ajuste ao formato do seu DNS).`,
    };
  }
  return {
    host: "@",
    target: VERCEL_APEX_A_RECORD,
    note: `No domínio raiz, crie um registro A de @ para ${VERCEL_APEX_A_RECORD}.`,
  };
}

/** Tipo de registo DNS para exibição (apex → A 216.198.79.1, subdomínio → CNAME). */
export function inferDnsRecordKind(target: string): "A" | "CNAME" {
  const t = target.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(t)) return "A";
  return "CNAME";
}

export function normalizeDomainStatus(raw: string | undefined): "pending" | "verified" {
  const s = String(raw ?? "").toLowerCase();
  if (s === "verified") return "verified";
  return "pending";
}

/** TXT de posse `_dclickora-verify`: exigido em qualquer modo antes de o domínio ficar verificado. */
function ownershipTxt(hostname: string, verificationToken: string): { txt_name: string; txt_value: string } {
  return {
    txt_name: `_dclickora-verify.${hostname}`,
    txt_value: verificationToken ? `dclickora-verification=${verificationToken}` : "",
  };
}

function buildLegacyDclickoraDns(hostname: string, verificationToken: string): Extract<CustomDomainPendingDns, { mode: "dclickora" }> {
  return {
    mode: "dclickora",
    txt_name: `_dclickora-verify.${hostname}`,
    txt_value: `dclickora-verification=${verificationToken}`,
    note:
      "Crie um único registo TXT: use a primeira linha como Nome/Host e a segunda como Valor. Depois clique em «Verificar agora».",
  };
}

function isCompletePendingDns(p: CustomDomainPendingDns): boolean {
  if (p.mode === "vercel") {
    return Boolean(p.cname?.host && p.cname?.target && Array.isArray(p.vercel_txt));
  }
  if (p.mode === "isolated_cf") {
    return Boolean(p.cname?.host && p.cname?.target && p.txt_name && p.txt_value);
  }
  return Boolean(p.txt_name && p.txt_value);
}

/**
 * Garante sempre um `pending_dns` utilizável no cartão «Pendente», mesmo se a API omitir campos
 * (proxy antigo, cache, ou resposta parcial).
 */
export function resolvePendingDnsForDisplay(d: CustomDomainDto): CustomDomainPendingDns | null {
  const status = normalizeDomainStatus(d.status);
  const isolatedSetup =
    status === "verified" &&
    d.hosting_mode === "isolated_cf" &&
    !d.hosting_legacy_vercel &&
    d.https_ready !== true;
  if (status !== "pending" && !isolatedSetup) return null;

  /** Legado Vercel: sem DNS Vercel na UI — migrar para isolado primeiro. */
  if (d.hosting_legacy_vercel) {
    return null;
  }

  const token = d.verification_token?.trim() ?? "";
  const api = d.pending_dns;

  if (api && isCompletePendingDns(api)) {
    if (api.mode === "isolated_cf") return api;
    if (api.mode === "dclickora") return api;
    // mode vercel em respostas antigas: ignorar e cair no fallback isolado/TXT
  }

  if ((d.hosting_mode === "isolated_cf" || api?.mode === "isolated_cf") && token) {
    const edge =
      (api && api.mode === "isolated_cf" && api.cname?.target) ||
      d.hosting_dns_hint?.target ||
      "clickora-production-f24a0a3c.up.railway.app";
    const own = ownershipTxt(d.hostname, token);
    const cname =
      (api && api.mode === "isolated_cf" && api.cname?.host && api.cname?.target
        ? api.cname
        : null) ??
      d.hosting_dns_hint ?? {
        host: dnsRecordNameForHostname(d.hostname),
        target: edge,
        note: `Hosting isolado: CNAME → ${edge}`,
      };
    return {
      mode: "isolated_cf",
      cname,
      ...own,
      edge_target: edge,
      note:
        (api && api.mode === "isolated_cf" && api.note) ||
        `Hosting isolado: aponte o DNS para ${edge} e o TXT de posse.`,
    };
  }

  if (api?.mode === "dclickora" && (!api.txt_name || !api.txt_value) && token) {
    return buildLegacyDclickoraDns(d.hostname, token);
  }

  if (!token) {
    return {
      mode: "dclickora",
      txt_name: `_dclickora-verify.${d.hostname}`,
      txt_value: "",
      note: "Atualize a página (F5). Se o token continuar em falta, remova o domínio e adicione de novo.",
    };
  }

  return buildLegacyDclickoraDns(d.hostname, token);
}

/**
 * Hostname com certificado. No Cloudflare gratuito o apex não recebe SSL: o CNAME real é `www`.
 */
export function adsHostname(
  d: Pick<CustomDomainDto, "hostname" | "public_hostname" | "hosting_dns_hint" | "pending_dns">,
): string {
  const fromApi = d.public_hostname?.trim();
  if (fromApi) return fromApi;
  const pendingHost =
    d.pending_dns && "cname" in d.pending_dns ? d.pending_dns.cname?.host : undefined;
  const label = pendingHost || d.hosting_dns_hint?.host;
  const host = d.hostname.trim().toLowerCase();
  if (label === "www" && host && !host.startsWith("www.")) return `www.${host}`;
  return d.hostname;
}

/** Referência CNAME/A para domínio verificado isolado. Legado Vercel → null (migrar). */
export function resolveHostingDnsHint(d: CustomDomainDto): { host: string; target: string; note: string } | null {
  if (normalizeDomainStatus(d.status) !== "verified") return null;
  if (d.hosting_legacy_vercel) return null;
  if (d.hosting_mode === "isolated_cf") {
    return (
      d.hosting_dns_hint ?? {
        host: dnsRecordNameForHostname(d.hostname),
        target: "clickora-production-f24a0a3c.up.railway.app",
        note: "Hosting isolado: CNAME/ALIAS para clickora-production-f24a0a3c.up.railway.app.",
      }
    );
  }
  return null;
}

/** Junta o payload de go-live sem apagar o CNAME único / TXT que a lista já mostrou. */
export function mergeCustomDomainDto(prev: CustomDomainDto, next: CustomDomainDto): CustomDomainDto {
  return {
    ...prev,
    ...next,
    public_hostname: next.public_hostname ?? prev.public_hostname,
    hosting_dns_hint: next.hosting_dns_hint ?? prev.hosting_dns_hint,
    pending_dns: next.pending_dns ?? prev.pending_dns,
  };
}
