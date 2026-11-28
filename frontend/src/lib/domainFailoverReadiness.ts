import { normalizeDomainStatus } from "@/lib/customDomainDnsDisplay";

/**
 * Estado de prontidão do failover automático da conta (só domínios que servem páginas):
 * - `none`: sem domínio verificado — nada a dizer;
 * - `ready`: ≥ 2 domínios verificados e pelo menos um com papel Backup;
 * - `plan_single_domain`: 1 domínio e o plano não permite adicionar mais;
 * - `needs_second_domain`: 1 domínio, o plano ainda permite adicionar outro;
 * - `needs_backup_role`: ≥ 2 domínios verificados, nenhum como Backup.
 */
export type FailoverReadiness =
  | "none"
  | "ready"
  | "plan_single_domain"
  | "needs_second_domain"
  | "needs_backup_role";

type DomainLike = {
  status?: string;
  purpose?: string | null;
  routing_role?: string | null;
  is_active?: boolean | null;
};

export function domainFailoverReadiness(
  domains: DomainLike[],
  quota: { can_add: boolean } | null | undefined,
): FailoverReadiness {
  const hosting = domains.filter(
    (d) => normalizeDomainStatus(d.status) === "verified" && d.purpose !== "tracking" && d.is_active !== false,
  );
  if (hosting.length === 0) return "none";
  if (hosting.length === 1) {
    return quota && quota.can_add === false ? "plan_single_domain" : "needs_second_domain";
  }
  return hosting.some((d) => d.routing_role === "backup") ? "ready" : "needs_backup_role";
}
