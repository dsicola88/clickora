export type ProbedAdsKind = "manager" | "direct" | "needs_manager" | "unknown";

/**
 * A conta gravada veio de um login anterior. Só se mantém se esta autorização
 * a consegue descrever, ou se o Google a devolveu em listAccessibleCustomers.
 * Um id antigo que o probe nem consegue ler (típico ao trocar para uma MCC)
 * não pode ficar escolhido.
 */
export function savedCustomerBelongsToAuthorization(input: {
  savedCustomerId: string | null;
  accessibleIds: string[];
  probedKind: ProbedAdsKind | undefined;
}): boolean {
  if (!input.savedCustomerId) return false;
  if (
    input.probedKind === "direct" ||
    input.probedKind === "manager" ||
    input.probedKind === "needs_manager"
  ) {
    return true;
  }
  return input.accessibleIds.includes(input.savedCustomerId);
}

/**
 * Quando o número guardado é a própria MCC, a leitura de conversões tem de ir
 * à conta de anúncios vinculada — a MCC não tem campanhas.
 */
export function resolveMccCustomerSelection(input: {
  selectedId: string;
  selectedKind: "manager" | "direct" | "needs_manager" | "unknown" | undefined;
  childIds: string[];
}):
  | { ok: true; customerId: string; loginCustomerId: string | null }
  | { ok: false; detail: string; loginCustomerId: string | null } {
  if (input.selectedKind !== "manager") {
    return { ok: true, customerId: input.selectedId, loginCustomerId: null };
  }
  if (input.childIds.length === 0) {
    return {
      ok: false,
      loginCustomerId: input.selectedId,
      detail: `A conta ${input.selectedId} é uma MCC e não tem nenhuma conta de anúncios vinculada. No Google Ads, ligue a conta onde estão os anúncios a esta MCC. Depois indique esse número em «Número da conta» e o da MCC em «Conta de gestor».`,
    };
  }
  if (input.childIds.length > 1) {
    return {
      ok: false,
      loginCustomerId: input.selectedId,
      detail: `A conta ${input.selectedId} é uma MCC com várias contas (${input.childIds.join(", ")}). Indique o número da conta dos anúncios (não o da MCC) e use «Actualizar ligação».`,
    };
  }
  return {
    ok: true,
    customerId: input.childIds[0]!,
    loginCustomerId: input.selectedId,
  };
}
