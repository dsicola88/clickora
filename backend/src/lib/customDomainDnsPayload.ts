/**
 * Payload `pending_dns` devolvido ao afiliado (lista/criar domínio + erros de «Verificar»).
 * Fonte única para API e testes.
 */
import { verificationTxtRecordName, verificationTxtValue } from "./customDomainDns";

import {
  vercelCnameHint,
  type VercelVerificationChallenge,
} from "./vercelProjectDomains";
import { isolatedHostingDnsHint, isolatedLanderCnameTarget } from "./isolatedLanderEdge";

export function buildPendingDnsPayload(
  hostname: string,
  token: string,
  opts: {
    vercel: boolean;
    vercelVerification: VercelVerificationChallenge[];
    vercelVerifiedImmediately: boolean;
    /** Hosting isolado (Cloudflare for SaaS ou Railway) — não usa A/CNAME da Vercel. */
    isolated?: boolean;
    /** TXT exigido pelo alojamento (Cloudflare `_cf-custom-hostname` ou Railway `_railway-verify`). */
    edgeTxt?: { name: string; value: string } | null;
    /** Alvo CNAME/ALIAS deste hostname no alojamento. */
    edgeCnameTarget?: string | null;
  },
) {
  if (opts.isolated) {
    const fallback = isolatedHostingDnsHint(hostname);
    const unique = (opts.edgeCnameTarget || "").trim().toLowerCase().replace(/\.$/, "");
    const edge = unique || isolatedLanderCnameTarget();
    const cname = unique
      ? {
          host: fallback.host,
          target: unique,
          note:
            fallback.host === "@"
              ? `Hosting isolado: no domínio raiz use ALIAS / CNAME flattening para ${unique}. Os TXT indicados são obrigatórios. Não use o A da Vercel 216.198.79.1.`
              : `Hosting isolado: CNAME «${fallback.host}» → ${unique}. Não aponte para cname.vercel-dns.com nem para o A da Vercel.`,
        }
      : fallback;
    const edgeTxt = opts.edgeTxt?.name && opts.edgeTxt?.value ? opts.edgeTxt : null;
    const stored = hostname.trim().toLowerCase();
    const adsHost = cname.host === "www" && !stored.startsWith("www.") ? `www.${stored}` : stored;
    return {
      mode: "isolated_cf" as const,
      cname,
      txt_name: verificationTxtRecordName(hostname),
      txt_value: verificationTxtValue(token),
      edge_target: edge,
      ...(edgeTxt
        ? {
            edge_txt_name: edgeTxt.name,
            edge_txt_value: edgeTxt.value,
            railway_txt_name: edgeTxt.name,
            railway_txt_value: edgeTxt.value,
          }
        : {}),
      note: edgeTxt
        ? adsHost.startsWith("www.") && cname.host === "www" && !stored.startsWith("www.")
          ? `URL com SSL: https://${adsHost}. CNAME www → ${edge}. TXT _dclickora-verify e TXT ${edgeTxt.name}. Redireccione o domínio raiz para https://${adsHost}.`
          : `Hosting isolado: ${cname.host === "@" ? "ALIAS" : "CNAME"} para ${edge}, TXT _dclickora-verify e TXT ${edgeTxt.name}. Não use o A da Vercel.`
        : `Hosting isolado: aponte o DNS para ${edge} e o TXT de posse. O certificado SSL é emitido automaticamente — sem Vercel partilhado.`,
    };
  }

  const cname = vercelCnameHint(hostname);

  if (opts.vercel) {
    // Duas provas são obrigatórias: a da Vercel (roteamento/SSL) e a nossa (`_dclickora-verify`),
    // que prova que quem gere o DNS é quem criou o domínio na conta. Sem a nossa, um CNAME
    // já apontado para a Vercel de outra conta (takeover) ficaria verificado sem prova de posse.
    return {
      mode: "vercel" as const,
      cname,
      vercel_txt: opts.vercelVerification.map((v) => ({
        type: v.type,
        name: v.domain,
        value: v.value,
        reason: v.reason,
      })),
      txt_name: verificationTxtRecordName(hostname),
      txt_value: verificationTxtValue(token),
      vercel_verified_immediately: opts.vercelVerifiedImmediately,
      note: "Cole o CNAME/A e o TXT de posse abaixo no painel do domínio e clique em Verificar.",
    };
  }

  return {
    mode: "dclickora" as const,
    txt_name: verificationTxtRecordName(hostname),
    txt_value: verificationTxtValue(token),
    note: "Cole Nome e Valor abaixo no painel do domínio. Depois clique em Verificar.",
  };
}
