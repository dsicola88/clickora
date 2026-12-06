export type ProbedAdsKind = "manager" | "direct" | "needs_manager" | "unknown";

export type VisibleGoogleAdsAccount = {
  id: string;
  name: string;
  role: "manager" | "client";
  manager_id: string | null;
};

/** Uma linha de `customer_client`. Ignora a própria MCC (nível 0 / manager). */
export function clientAccountFromCustomerClientRow(
  row: unknown,
  managerId: string,
): { id: string; name: string; managerId: string } | null {
  if (!row || typeof row !== "object") return null;
  const record = row as Record<string, unknown>;
  const nested = record.customer_client ?? record.customerClient ?? record;
  if (!nested || typeof nested !== "object") return null;
  const cc = nested as Record<string, unknown>;
  const manager = cc.manager === true || cc.manager === "true";
  const level = Number(cc.level);
  if (manager || level === 0) return null;
  const status = String(cc.status ?? "").toUpperCase();
  if (status === "CANCELED" || status === "CANCELLED" || status === "REMOVED" || status === "SUSPENDED") {
    return null;
  }
  const resource = String(cc.client_customer ?? cc.clientCustomer ?? "");
  const fromResource = /customers\/(\d+)/.exec(resource)?.[1] ?? "";
  const fromId = String(cc.id ?? "").replace(/\D/g, "");
  const id = fromResource || (fromId.length >= 6 ? fromId : "");
  if (!id || id === managerId) return null;
  const name = String(cc.descriptive_name ?? cc.descriptiveName ?? "").trim() || id;
  return { id, name, managerId };
}

/** Junta o que o login vê: a MCC e as contas de anúncios vinculadas por baixo dela. */
export function assembleVisibleGoogleAdsAccounts(input: {
  probed: { id: string; name: string; kind: ProbedAdsKind }[];
  children: { id: string; name: string; managerId: string }[];
}): VisibleGoogleAdsAccount[] {
  const managers = input.probed.filter((account) => account.kind === "manager");
  const managerIds = new Set(managers.map((account) => account.id));
  const accounts: VisibleGoogleAdsAccount[] = managers.map((account) => ({
    id: account.id,
    name: account.name || account.id,
    role: "manager",
    manager_id: null,
  }));
  const seenClients = new Set<string>();
  for (const child of input.children) {
    if (!child.id || child.id === child.managerId || managerIds.has(child.id) || seenClients.has(child.id)) continue;
    seenClients.add(child.id);
    accounts.push({
      id: child.id,
      name: child.name || child.id,
      role: "client",
      manager_id: child.managerId,
    });
  }
  for (const account of input.probed) {
    if (account.kind !== "direct" && account.kind !== "needs_manager") continue;
    if (seenClients.has(account.id) || managerIds.has(account.id)) continue;
    seenClients.add(account.id);
    accounts.push({
      id: account.id,
      name: account.name || account.id,
      role: "client",
      manager_id: null,
    });
  }
  return accounts;
}

/**
 * Com uma conta de anúncios, a ligação pode seguir. Com várias, o afiliado escolhe
 * na lista — a app não integra a primeira.
 */
export function chooseAdsAccount(input: {
  savedCustomerId: string | null;
  clientIds: string[];
  managerId: string | null;
}):
  | { action: "use"; customerId: string; loginCustomerId: string | null }
  | { action: "ask"; customerIds: string[]; loginCustomerId: string | null }
  | { action: "none"; loginCustomerId: string | null } {
  const ids = [...new Set(input.clientIds.filter(Boolean))];
  if (input.savedCustomerId && ids.includes(input.savedCustomerId)) {
    return { action: "use", customerId: input.savedCustomerId, loginCustomerId: input.managerId };
  }
  if (ids.length === 1) {
    return { action: "use", customerId: ids[0]!, loginCustomerId: input.managerId };
  }
  if (ids.length > 1) {
    return { action: "ask", customerIds: ids, loginCustomerId: input.managerId };
  }
  return { action: "none", loginCustomerId: input.managerId };
}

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
      detail: `A conta ${input.selectedId} é uma MCC com várias contas (${input.childIds.join(", ")}). Escolha qual integrar na lista. A app não escolhe a primeira.`,
    };
  }
  return {
    ok: true,
    customerId: input.childIds[0]!,
    loginCustomerId: input.selectedId,
  };
}
