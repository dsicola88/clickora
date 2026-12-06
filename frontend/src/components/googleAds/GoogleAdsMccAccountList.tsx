/**
 * Lista hierárquica MCC → contas de anúncios (sem «Todas as contas»).
 * Usada em Integrações → Google; o Ads Studio usa o switcher por cima desta estrutura.
 */
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { fill } from "@/i18n";
import { Button } from "@/components/ui/button";
import {
  type GoogleAdsAccountRow,
  googleAdsAccountLabel,
  groupGoogleAdsAccounts,
  formatGoogleAdsCustomerId,
  sameGoogleAdsCustomerId,
} from "@/lib/googleAdsAccounts";

export type { GoogleAdsAccountRow };

function AccountPickRow({
  account,
  current,
  locked,
  onPick,
}: {
  account: GoogleAdsAccountRow;
  current: boolean;
  locked: boolean;
  onPick: (account: { id: string; manager_id: string | null }) => void;
}) {
  const { t } = useAppLocale();
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-2.5 py-2">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-foreground">{googleAdsAccountLabel(account)}</p>
        <p className="font-mono text-[10px] text-muted-foreground">{formatGoogleAdsCustomerId(account.id)}</p>
      </div>
      <Button
        size="sm"
        variant={current ? "secondary" : "outline"}
        disabled={locked || current}
        onClick={() => onPick({ id: account.id, manager_id: account.manager_id })}
      >
        {current ? t("pages.googleAds.accountsCurrent") : t("pages.googleAds.accountsUse")}
      </Button>
    </div>
  );
}

export function GoogleAdsMccAccountList({
  loading,
  accounts,
  detail,
  currentId,
  locked,
  onPick,
}: {
  loading: boolean;
  accounts: GoogleAdsAccountRow[];
  detail: string;
  currentId: string;
  locked: boolean;
  onPick: (account: { id: string; manager_id: string | null }) => void;
}) {
  const { t } = useAppLocale();
  if (loading) {
    return <p className="text-xs text-muted-foreground">{t("pages.googleAds.accountsLoading")}</p>;
  }

  const { groups, directClients, managers, clients } = groupGoogleAdsAccounts(accounts);

  if (managers.length === 0 && clients.length === 0) {
    return (
      <div className="space-y-1 rounded-md border border-border/70 px-3 py-3">
        <p className="text-xs font-semibold text-foreground">{t("pages.googleAds.accountsTitle")}</p>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {detail || t("pages.googleAds.accountsEmpty")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-md border border-border/70 px-3 py-3">
      {clients.length > 1 ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pages.googleAds.accountsChoose")}</p>
      ) : null}
      {groups.map(({ manager, clients: children }) => {
        if (!manager) return null;
        const managerLabel =
          manager.name && manager.name !== manager.id
            ? `${manager.name} · ${formatGoogleAdsCustomerId(manager.id)}`
            : formatGoogleAdsCustomerId(manager.id);
        return (
          <div key={manager.id} className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">{t("pages.googleAds.accountsTitle")}</p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pages.googleAds.accountsDesc")}</p>
            <p className="text-[11px] font-medium text-muted-foreground">
              {fill(t("pages.googleAds.accountsManager"), { name: managerLabel })}
            </p>
            {children.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {t("pages.googleAds.accountsEmpty")}
              </p>
            ) : (
              children.map((account) => (
                <AccountPickRow
                  key={account.id}
                  account={account}
                  current={sameGoogleAdsCustomerId(account.id, currentId)}
                  locked={locked}
                  onPick={onPick}
                />
              ))
            )}
          </div>
        );
      })}
      {directClients.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-foreground">{t("pages.googleAds.accountsDirectTitle")}</p>
          {directClients.map((account) => (
            <AccountPickRow
              key={account.id}
              account={account}
              current={sameGoogleAdsCustomerId(account.id, currentId)}
              locked={locked}
              onPick={onPick}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
