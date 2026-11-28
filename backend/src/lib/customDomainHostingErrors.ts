/**
 * Mensagens ao subscritor para falhas do serviço de alojamento (Vercel) ao adicionar, verificar ou remover domínios.
 * Nunca expõe nomes de variáveis de ambiente, códigos HTTP nem texto cru da API — o detalhe técnico vai para o log.
 */

export type HostingAction = "add" | "verify" | "remove";

const GENERIC: Record<HostingAction, string> = {
  add: "Não foi possível preparar o domínio neste momento. Tente novamente dentro de alguns minutos; se o problema persistir, contacte o suporte.",
  verify:
    "Ainda não foi possível confirmar o domínio. Confirme os registos DNS, aguarde a propagação (pode demorar alguns minutos) e clique em Verificar de novo.",
  remove: "Não foi possível remover o domínio neste momento. Tente novamente ou contacte o suporte.",
};

const TIMEOUT_RE = /timeout|timed out|expirou|abort/i;
const TAKEN_RE =
  /already (in use|assigned|exists|added)|another (project|account|team)|in use by|domain_already|belongs to|conflict/i;
const INVALID_RE = /invalid[^.]*(domain|hostname)|not a valid|is not valid|domain_invalid|invalid_domain/i;

export function friendlyHostingError(raw: string | null | undefined, action: HostingAction): string {
  const text = String(raw ?? "");
  if (TIMEOUT_RE.test(text)) {
    return "O serviço de alojamento demorou a responder. Tente novamente dentro de instantes.";
  }
  if (action !== "remove" && TAKEN_RE.test(text)) {
    return "Este domínio já está associado a outro projeto de alojamento. Remova-o de lá primeiro ou contacte o suporte.";
  }
  if (action === "add" && INVALID_RE.test(text)) {
    return "O endereço do domínio não foi aceite. Confirme que está escrito corretamente (sem https:// nem barras).";
  }
  return GENERIC[action];
}

/** Registo técnico (servidor) — sem segredos: só ação, hostname e a mensagem devolvida pelo alojamento. */
export function logHostingFailure(action: HostingAction, hostname: string, raw: string | null | undefined): void {
  console.warn(`[customDomain] falha no alojamento (${action}) ${hostname}: ${String(raw ?? "sem detalhe").slice(0, 300)}`);
}
