/**
 * Quando a `rulesPolicy` guardada deixa de validar, o hop ignora as regras e segue para os braços
 * (comportamento fail-open mantido de propósito: nunca deixar o visitante sem destino).
 * Para o operador não ficar às cegas, registamos um aviso — uma vez por rotador por processo,
 * para não inundar o log a cada clique.
 */

type WarnFn = (message: string, meta: Record<string, unknown>) => void;

const MAX_TRACKED = 500;

export function createInvalidPolicyWarner(log: WarnFn = (m, meta) => console.warn(m, meta)) {
  const seen = new Set<string>();
  return function warnInvalidRulesPolicy(rotatorId: string, firstIssue: string): boolean {
    if (seen.has(rotatorId)) return false;
    if (seen.size >= MAX_TRACKED) seen.clear();
    seen.add(rotatorId);
    log("[rotator] rulesPolicy inválida ignorada; o tráfego segue para os braços", {
      rotatorId,
      issue: firstIssue.slice(0, 200),
    });
    return true;
  };
}

export const warnInvalidRulesPolicy = createInvalidPolicyWarner();
