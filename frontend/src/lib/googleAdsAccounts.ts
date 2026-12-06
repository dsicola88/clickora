/** Contas Google Ads expostas por Integrações (MCC + clientes). */

export type GoogleAdsAccountRow = {
  id: string;
  name: string;
  role: "manager" | "client";
  manager_id: string | null;
};

export type GoogleAdsAccountGroup = {
  manager: GoogleAdsAccountRow | null;
  clients: GoogleAdsAccountRow[];
};

export function onlyGoogleAdsDigits(raw: string | null | undefined): string {
  return String(raw ?? "").replace(/\D/g, "");
}

/** Formata 10 dígitos como XXX-XXX-XXXX (UI Google Ads). */
export function formatGoogleAdsCustomerId(raw: string | null | undefined): string {
  const digits = onlyGoogleAdsDigits(raw);
  if (digits.length !== 10) return String(raw ?? "").trim() || "—";
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

export function googleAdsAccountLabel(account: Pick<GoogleAdsAccountRow, "id" | "name">): string {
  const name = account.name?.trim();
  if (name && name !== account.id && onlyGoogleAdsDigits(name) !== onlyGoogleAdsDigits(account.id)) {
    return name;
  }
  return formatGoogleAdsCustomerId(account.id);
}

export function sameGoogleAdsCustomerId(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = onlyGoogleAdsDigits(a);
  const right = onlyGoogleAdsDigits(b);
  return Boolean(left) && left === right;
}

/**
 * Agrupa clientes sob a MCC respectiva.
 * Sem «Todas as contas»: só gestores + contas de anúncios seleccionáveis.
 * Clientes com manager_id órfão (MCC não listada) ficam num grupo sintético.
 */
export function groupGoogleAdsAccounts(accounts: GoogleAdsAccountRow[]): {
  groups: GoogleAdsAccountGroup[];
  directClients: GoogleAdsAccountRow[];
  managers: GoogleAdsAccountRow[];
  clients: GoogleAdsAccountRow[];
} {
  const managers = accounts.filter((account) => account.role === "manager");
  const clients = accounts.filter((account) => account.role === "client");
  const linkedClients = clients.filter((account) => onlyGoogleAdsDigits(account.manager_id));
  const directClients = clients.filter((account) => !onlyGoogleAdsDigits(account.manager_id));
  const managerDigits = new Set(managers.map((manager) => onlyGoogleAdsDigits(manager.id)));

  const groups: GoogleAdsAccountGroup[] = managers.map((manager) => {
    const mid = onlyGoogleAdsDigits(manager.id);
    return {
      manager,
      clients: linkedClients.filter((account) => onlyGoogleAdsDigits(account.manager_id) === mid),
    };
  });

  const orphaned = linkedClients.filter(
    (account) => !managerDigits.has(onlyGoogleAdsDigits(account.manager_id)),
  );
  if (orphaned.length > 0) {
    const byManager = new Map<string, GoogleAdsAccountRow[]>();
    for (const account of orphaned) {
      const mid = onlyGoogleAdsDigits(account.manager_id);
      const bucket = byManager.get(mid) ?? [];
      bucket.push(account);
      byManager.set(mid, bucket);
    }
    for (const [mid, orphanClients] of byManager) {
      groups.push({
        manager: {
          id: mid,
          name: mid,
          role: "manager",
          manager_id: null,
        },
        clients: orphanClients,
      });
    }
  }

  return { groups, directClients, managers, clients };
}

export function findGoogleAdsAccount(
  accounts: GoogleAdsAccountRow[],
  customerId: string | null | undefined,
): GoogleAdsAccountRow | null {
  const digits = onlyGoogleAdsDigits(customerId);
  if (!digits) return null;
  return accounts.find((account) => onlyGoogleAdsDigits(account.id) === digits) ?? null;
}

/** MCC do cliente actual (se existir na lista). */
export function findManagerForClient(
  accounts: GoogleAdsAccountRow[],
  customerId: string | null | undefined,
): GoogleAdsAccountRow | null {
  const client = findGoogleAdsAccount(accounts, customerId);
  if (!client?.manager_id) return null;
  return (
    findGoogleAdsAccount(accounts, client.manager_id) ?? {
      id: onlyGoogleAdsDigits(client.manager_id),
      name: onlyGoogleAdsDigits(client.manager_id),
      role: "manager",
      manager_id: null,
    }
  );
}

/** Vale a pena mostrar o switcher (há MCC ou >1 conta seleccionável). */
export function googleAdsAccountSwitcherUseful(accounts: GoogleAdsAccountRow[]): boolean {
  const { groups, clients } = groupGoogleAdsAccounts(accounts);
  if (groups.some((g) => g.manager != null)) return true;
  return clients.length > 1;
}
