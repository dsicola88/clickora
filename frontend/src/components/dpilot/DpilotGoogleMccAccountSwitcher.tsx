/**
 * Seletor MCC → conta de anúncios no Ads Studio (estilo Google Ads).
 * Sem «Todas as contas»: só contas cliente. A escolha actualiza Integrações + sync do projecto.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, ChevronDown, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { fill } from "@/i18n";
import { useAuth } from "@/contexts/AuthContext";
import { userCanWriteIntegrations } from "@/lib/workspaceCapabilities";
import {
  type GoogleAdsAccountRow,
  findGoogleAdsAccount,
  findManagerForClient,
  formatGoogleAdsCustomerId,
  googleAdsAccountLabel,
  googleAdsAccountSwitcherUseful,
  groupGoogleAdsAccounts,
  onlyGoogleAdsDigits,
  sameGoogleAdsCustomerId,
} from "@/lib/googleAdsAccounts";
import { syncGoogleAdsFromIntegrations } from "@/lib/googleAdsSync";
import { cn } from "@/lib/utils";
import { integrationsService } from "@/services/integrationsService";

type Variant = "light" | "dark";

export function DpilotGoogleMccAccountSwitcher({
  projectId,
  currentCustomerId,
  variant = "light",
  onSwitched,
  className,
}: {
  projectId: string;
  currentCustomerId?: string | null;
  variant?: Variant;
  onSwitched?: () => void;
  className?: string;
}) {
  const { t } = useAppLocale();
  const { user } = useAuth();
  const canWrite = userCanWriteIntegrations(user);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const settingsQuery = useQuery({
    queryKey: ["integrations", "google-ads"],
    queryFn: async () => {
      const { data, error } = await integrationsService.getGoogleAdsSettings();
      if (error) throw new Error(error);
      return data!;
    },
  });

  const accountsQuery = useQuery({
    queryKey: ["integrations", "google-ads-accounts"],
    enabled: Boolean(settingsQuery.data?.has_refresh_token),
    queryFn: async () => {
      const { data, error } = await integrationsService.listGoogleAdsAccounts();
      if (error) throw new Error(error);
      return data!;
    },
  });

  const accounts = accountsQuery.data?.accounts ?? [];
  const activeId = onlyGoogleAdsDigits(
    currentCustomerId || settingsQuery.data?.google_ads_customer_id || "",
  );
  const activeAccount = findGoogleAdsAccount(accounts, activeId);
  const activeManager = findManagerForClient(accounts, activeId);
  const useful = googleAdsAccountSwitcherUseful(accounts);
  const { groups, directClients } = useMemo(() => groupGoogleAdsAccounts(accounts), [accounts]);

  const pick = useMutation({
    mutationFn: async (account: { id: string; manager_id: string | null }) => {
      const nextId = onlyGoogleAdsDigits(account.id);
      if (nextId && nextId === activeId) return { skipped: true as const };

      const { error } = await integrationsService.patchGoogleAdsSettings({
        google_ads_customer_id: account.id,
        google_ads_login_customer_id: account.manager_id ?? "",
        google_ads_enabled: true,
      });
      if (error) throw new Error(error);

      const boot = await integrationsService.bootstrapGoogleAds();
      if (boot.error) throw new Error(boot.error);
      if (!boot.data?.ok) {
        throw new Error(boot.data?.detail || boot.data?.error || t("pages.googleAds.bootstrapIncomplete"));
      }

      /** Sync silencioso: um único toast no fim (evita duplicar com googleAdsSync). */
      const sync = await syncGoogleAdsFromIntegrations(projectId, {
        toastId: `google-mcc-switch-${projectId}`,
        silent: true,
      });
      if (sync.ok === false) {
        throw new Error(sync.error);
      }

      const imported = sync.imported;
      const detail =
        imported != null
          ? `${boot.data.detail} · ${imported} campanha(s)`
          : boot.data.detail;

      return { skipped: false as const, detail, customer_id: sync.customer_id };
    },
    onSuccess: (result) => {
      if (result.skipped) {
        setOpen(false);
        return;
      }
      toast.success(t("pages.dpilot.google.cm.mccSwitcher.switched"), {
        description: result.detail,
      });
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads-accounts"] });
      void qc.invalidateQueries({ queryKey: ["paid"] });
      void qc.invalidateQueries({ queryKey: ["dpilot"] });
      setOpen(false);
      onSwitched?.();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
    },
  });

  const dark = variant === "dark";
  const locked = !canWrite || pick.isPending;
  const settingsPending = settingsQuery.isLoading || settingsQuery.isPending;

  if (settingsPending) {
    return (
      <div
        className={cn(
          "inline-flex items-center gap-2 rounded-md px-2 py-1.5 text-[11px]",
          dark ? "text-slate-300" : "text-muted-foreground",
          className,
        )}
        data-no-i18n
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        <span>{t("pages.googleAds.accountsLoading")}</span>
      </div>
    );
  }

  const hasToken = Boolean(settingsQuery.data?.has_refresh_token);
  const triggerName = activeAccount
    ? googleAdsAccountLabel(activeAccount)
    : activeId
      ? formatGoogleAdsCustomerId(activeId)
      : t("pages.dpilot.google.cm.mccSwitcher.noAccount");
  const triggerId = activeId ? formatGoogleAdsCustomerId(activeId) : null;
  const mccLine = activeManager
    ? fill(t("pages.dpilot.google.cm.mccSwitcher.mccLine"), {
        name: googleAdsAccountLabel(activeManager),
      })
    : settingsQuery.data?.google_ads_login_customer_id
      ? fill(t("pages.dpilot.google.cm.mccSwitcher.mccLine"), {
          name: formatGoogleAdsCustomerId(settingsQuery.data.google_ads_login_customer_id),
        })
      : null;

  /** Sem OAuth: se o Studio já tem customer id, mostra rótulo; senão some. */
  if (settingsQuery.isError || !hasToken) {
    if (!activeId) return null;
    return (
      <div
        className={cn("min-w-0 text-left", dark ? "text-slate-200" : "text-foreground", className)}
        data-no-i18n
      >
        <p className={cn("truncate text-xs font-semibold", dark ? "text-white" : "text-foreground")}>
          {triggerName}
        </p>
        <p className={cn("font-mono text-[10px]", dark ? "text-slate-300" : "text-muted-foreground")}>
          {triggerId}
        </p>
      </div>
    );
  }

  const accountsPending = accountsQuery.isLoading || accountsQuery.isPending;

  const shellClass = cn(
    "flex min-w-[11rem] max-w-[16rem] items-center gap-2 rounded-md border px-2.5 py-1.5 text-left",
    dark
      ? "border-white/20 bg-white/10 text-white"
      : "border-border/70 bg-background text-foreground",
    className,
  );

  if (accountsPending) {
    return (
      <div className={cn(shellClass, "opacity-80")} data-no-i18n>
        <Loader2 className={cn("h-4 w-4 shrink-0 animate-spin", dark ? "text-sky-300" : "text-[#1a73e8]")} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold leading-tight">{triggerName}</span>
          {triggerId ? (
            <span className={cn("block font-mono text-[10px]", dark ? "text-slate-300" : "text-muted-foreground")}>
              {triggerId}
            </span>
          ) : null}
        </span>
      </div>
    );
  }

  /** Sem MCC / uma só conta: rótulo estático (sem dropdown inútil). */
  if (!useful) {
    return (
      <div
        className={cn("min-w-0 text-left", dark ? "text-slate-200" : "text-foreground", className)}
        data-no-i18n
      >
        <p className={cn("truncate text-xs font-semibold", dark ? "text-white" : "text-foreground")}>
          {triggerName}
        </p>
        {triggerId ? (
          <p className={cn("font-mono text-[10px]", dark ? "text-slate-300" : "text-muted-foreground")}>
            {triggerId}
          </p>
        ) : null}
        {mccLine ? (
          <p className={cn("truncate text-[10px]", dark ? "text-sky-200/80" : "text-muted-foreground")}>
            {mccLine}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={pick.isPending}
          className={cn(shellClass, dark ? "hover:bg-white/15" : "hover:bg-muted/60", "transition-colors")}
          data-no-i18n
          aria-label={t("pages.dpilot.google.cm.mccSwitcher.aria")}
        >
          <Building2 className={cn("h-4 w-4 shrink-0", dark ? "text-sky-300" : "text-[#1a73e8]")} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold leading-tight">{triggerName}</span>
            {triggerId ? (
              <span
                className={cn(
                  "block font-mono text-[10px] leading-tight",
                  dark ? "text-slate-300" : "text-muted-foreground",
                )}
              >
                {triggerId}
              </span>
            ) : null}
            {mccLine ? (
              <span
                className={cn(
                  "block truncate text-[10px] leading-tight",
                  dark ? "text-sky-200/80" : "text-muted-foreground",
                )}
              >
                {mccLine}
              </span>
            ) : null}
          </span>
          {pick.isPending ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin opacity-80" aria-hidden />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" aria-hidden />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[20rem] p-0" data-no-i18n>
        <div className="border-b border-border/70 px-3 py-2.5">
          <p className="text-xs font-semibold text-foreground">{t("pages.dpilot.google.cm.mccSwitcher.title")}</p>
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            {t("pages.dpilot.google.cm.mccSwitcher.hint")}
          </p>
        </div>
        <div className="max-h-72 space-y-3 overflow-y-auto p-2">
          {accountsQuery.isError ? (
            <p className="px-1 text-[11px] text-destructive">{t("pages.dpilot.google.cm.mccSwitcher.loadFailed")}</p>
          ) : null}
          {groups.map(({ manager, clients }) => {
            if (!manager) return null;
            return (
              <div key={manager.id} className="space-y-1">
                <div className="flex items-start gap-2 px-1.5 py-1">
                  <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1a73e8]" aria-hidden />
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-semibold text-foreground">
                      {fill(t("pages.dpilot.google.cm.mccSwitcher.accountsOf"), {
                        name: googleAdsAccountLabel(manager),
                      })}
                    </p>
                    <p className="font-mono text-[10px] text-muted-foreground">
                      {formatGoogleAdsCustomerId(manager.id)}
                    </p>
                  </div>
                </div>
                {clients.length === 0 ? (
                  <p className="px-1.5 text-[11px] text-muted-foreground">{t("pages.googleAds.accountsEmpty")}</p>
                ) : (
                  clients.map((account) => (
                    <SwitcherRow
                      key={account.id}
                      account={account}
                      current={sameGoogleAdsCustomerId(account.id, activeId)}
                      locked={locked}
                      onPick={() => pick.mutate(account)}
                    />
                  ))
                )}
              </div>
            );
          })}
          {directClients.length > 0 ? (
            <div className="space-y-1">
              <p className="px-1.5 text-[11px] font-semibold text-foreground">
                {t("pages.googleAds.accountsDirectTitle")}
              </p>
              {directClients.map((account) => (
                <SwitcherRow
                  key={account.id}
                  account={account}
                  current={sameGoogleAdsCustomerId(account.id, activeId)}
                  locked={locked}
                  onPick={() => pick.mutate(account)}
                />
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border/70 px-3 py-2">
          <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" asChild>
            <Link to="/integracoes/google-ads">{t("pages.dpilot.google.cm.mccSwitcher.openIntegrations")}</Link>
          </Button>
          {!canWrite ? (
            <span className="text-[10px] text-muted-foreground">{t("pages.dpilot.google.cm.mccSwitcher.readOnly")}</span>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function SwitcherRow({
  account,
  current,
  locked,
  onPick,
}: {
  account: GoogleAdsAccountRow;
  current: boolean;
  locked: boolean;
  onPick: () => void;
}) {
  const { t } = useAppLocale();
  return (
    <button
      type="button"
      disabled={locked || current}
      onClick={onPick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
        current ? "bg-[#1a73e8]/10" : "hover:bg-muted/70",
        locked && !current ? "opacity-60" : null,
      )}
    >
      <span
        className={cn(
          "flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
          current ? "border-[#1a73e8] bg-[#1a73e8] text-white" : "border-border",
        )}
      >
        {current ? <Check className="h-2.5 w-2.5" aria-hidden /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-foreground">
          {googleAdsAccountLabel(account)}
        </span>
        <span className="block font-mono text-[10px] text-muted-foreground">
          {formatGoogleAdsCustomerId(account.id)}
        </span>
      </span>
      <span className="shrink-0 text-[10px] text-muted-foreground">
        {current ? t("pages.googleAds.accountsCurrent") : t("pages.dpilot.google.cm.mccSwitcher.use")}
      </span>
    </button>
  );
}
