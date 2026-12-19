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
    /** Hosting isolado Railway — não usa A/CNAME da Vercel. */
    isolated?: boolean;
    railwayTxt?: { name: string; value: string } | null;
    /** CNAME único devolvido pelo Railway para ESTE hostname. */
    railwayCnameTarget?: string | null;
  },
) {
  if (opts.isolated) {
    const fallback = isolatedHostingDnsHint(hostname);
    const unique = (opts.railwayCnameTarget || "").trim().toLowerCase().replace(/\.$/, "");
    const edge = unique || isolatedLanderCnameTarget();
    const cname = unique
      ? {
          host: fallback.host,
          target: unique,
          note:
            fallback.host === "@"
              ? `Hosting isolado: no apex use CNAME flattening / ALIAS para ${unique} (CNAME único deste domínio no Railway). TXT _dclickora-verify e TXT Railway obrigatórios. Não use o A da Vercel 216.198.79.1.`
              : `Hosting isolado: CNAME «${fallback.host}» → ${unique} (alvo único deste domínio no Railway). Não aponte para cname.vercel-dns.com nem para o A da Vercel.`,
        }
      : fallback;
    const railwayTxt = opts.railwayTxt?.name && opts.railwayTxt?.value ? opts.railwayTxt : null;
    return {
      mode: "isolated_cf" as const,
      cname,
      txt_name: verificationTxtRecordName(hostname),
      txt_value: verificationTxtValue(token),
      edge_target: edge,
      ...(railwayTxt
        ? { railway_txt_name: railwayTxt.name, railway_txt_value: railwayTxt.value }
        : {}),
      note: railwayTxt
        ? `Hosting isolado (Railway): CNAME/ALIAS para ${edge}, TXT _dclickora-verify e TXT Railway (${railwayTxt.name}). Não use o A da Vercel.`
        : `Hosting isolado (Railway): aponte o DNS para ${edge} e o TXT de posse. A Clickora regista o Custom Domain no Railway — sem Vercel partilhado.`,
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
