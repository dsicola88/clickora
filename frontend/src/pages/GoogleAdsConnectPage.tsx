import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { fill } from "@/i18n";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingState } from "@/components/LoadingState";
import { ErrorState } from "@/components/ErrorState";
import { useAuth } from "@/contexts/AuthContext";
import { userCanWriteIntegrations } from "@/lib/workspaceCapabilities";
import { integrationsService } from "@/services/integrationsService";
import {
  PRO_PAGE_SHELL,
  ProPageHeader,
  ProPanel,
  ProStatusDot,
  ProAlert,
  ProInlineLink,
} from "@/components/enterprise/ProShell";

type AdsAccountRow = {
  id: string;
  name: string;
  role: "manager" | "client";
  manager_id: string | null;
};

function AccountPickRow({
  account,
  current,
  locked,
  onPick,
}: {
  account: AdsAccountRow;
  current: boolean;
  locked: boolean;
  onPick: (account: { id: string; manager_id: string | null }) => void;
}) {
  const { t } = useAppLocale();
  const label = account.name && account.name !== account.id ? account.name : account.id;
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 px-2.5 py-2">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-foreground">{label}</p>
        <p className="font-mono text-[10px] text-muted-foreground">{account.id}</p>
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

function MccAccountList({
  loading,
  accounts,
  detail,
  currentId,
  locked,
  onPick,
}: {
  loading: boolean;
  accounts: AdsAccountRow[];
  detail: string;
  currentId: string;
  locked: boolean;
  onPick: (account: { id: string; manager_id: string | null }) => void;
}) {
  const { t } = useAppLocale();
  if (loading) {
    return <p className="text-xs text-muted-foreground">{t("pages.googleAds.accountsLoading")}</p>;
  }
  const managers = accounts.filter((account) => account.role === "manager");
  const clients = accounts.filter((account) => account.role === "client");
  if (managers.length === 0 && clients.length === 0) {
    return (
      <div className="space-y-1 rounded-md border border-border/70 px-3 py-3">
        <p className="text-xs font-semibold text-foreground">{t("pages.googleAds.accountsTitle")}</p>
        <p className="text-[11px] leading-relaxed text-muted-foreground">{detail || t("pages.googleAds.accountsEmpty")}</p>
      </div>
    );
  }
  const linkedClients = clients.filter((account) => account.manager_id);
  const directClients = clients.filter((account) => !account.manager_id);

  return (
    <div className="space-y-3 rounded-md border border-border/70 px-3 py-3">
      {clients.length > 1 ? (
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pages.googleAds.accountsChoose")}</p>
      ) : null}
      {managers.map((manager) => {
        const children = linkedClients.filter((account) => account.manager_id === manager.id);
        const managerLabel = manager.name && manager.name !== manager.id ? `${manager.name} · ${manager.id}` : manager.id;
        return (
          <div key={manager.id} className="space-y-1.5">
            <p className="text-xs font-semibold text-foreground">{t("pages.googleAds.accountsTitle")}</p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pages.googleAds.accountsDesc")}</p>
            <p className="text-[11px] font-medium text-muted-foreground">
              {fill(t("pages.googleAds.accountsManager"), { name: managerLabel })}
            </p>
            {children.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pages.googleAds.accountsEmpty")}</p>
            ) : (
              children.map((account) => (
                <AccountPickRow
                  key={account.id}
                  account={account}
                  current={account.id === currentId}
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
              current={account.id === currentId}
              locked={locked}
              onPick={onPick}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Ligação Google Ads one-click: OAuth → conta + ação GCLID + upload + sync custos.
 */
export default function GoogleAdsConnectPage() {
  const { t } = useAppLocale();
  const { user } = useAuth();
  const locked = !userCanWriteIntegrations(user);
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [customerDraft, setCustomerDraft] = useState("");
  const [mccDraft, setMccDraft] = useState("");

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["integrations", "google-ads"],
    queryFn: async () => {
      const { data, error } = await integrationsService.getGoogleAdsSettings();
      if (error) throw new Error(error);
      return data!;
    },
  });

  const accountsQuery = useQuery({
    queryKey: ["integrations", "google-ads-accounts"],
    enabled: Boolean(data?.has_refresh_token),
    queryFn: async () => {
      const { data: listed, error } = await integrationsService.listGoogleAdsAccounts();
      if (error) throw new Error(error);
      return listed!;
    },
  });

  useEffect(() => {
    if (!data) return;
    setCustomerDraft(data.google_ads_customer_id || "");
    setMccDraft(data.google_ads_login_customer_id || "");
  }, [data]);

  useEffect(() => {
    const st = params.get("google_ads_oauth");
    if (!st) return;
    if (st === "success") {
      const boot = params.get("boot");
      if (boot === "ok") {
        toast.success(t("pages.googleAds.oauthReady"));
      } else if (boot === "partial") {
        toast.message(params.get("boot_detail") || t("pages.googleAds.oauthPartialFallback"));
      } else if (boot === "error") {
        toast.error(params.get("boot_detail") || t("pages.googleAds.oauthBootFail"));
      } else {
        toast.message(t("pages.googleAds.oauthConfirming"));
      }
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads-accounts"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    } else if (st === "error") {
      const reason = params.get("reason") || "";
      toast.error(
        reason === "no_refresh_token"
          ? t("pages.googleAds.oauthNoRefresh")
          : reason || t("pages.googleAds.oauthFail"),
      );
    }
    setParams({}, { replace: true });
  }, [params, setParams, qc, t]);

  const connect = useMutation({
    mutationFn: async () => {
      const { data: d, error } = await integrationsService.beginGoogleAdsOAuth();
      if (error || !d?.authorize_url) throw new Error(error || t("pages.googleAds.oauthOpenFail"));
      return d.authorize_url;
    },
    onSuccess: (url) => {
      window.location.href = url;
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const bootstrap = useMutation({
    mutationFn: async () => {
      const { data: d, error } = await integrationsService.bootstrapGoogleAds();
      if (error) throw new Error(error);
      if (!d?.ok) throw new Error(d?.detail || d?.error || t("pages.googleAds.bootstrapIncomplete"));
      return d;
    },
    onSuccess: (d) => {
      toast.success(d.detail);
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads-accounts"] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
    },
  });

  const saveIds = useMutation({
    mutationFn: async () => {
      const { data: d, error } = await integrationsService.patchGoogleAdsSettings({
        google_ads_customer_id: customerDraft,
        google_ads_login_customer_id: mccDraft,
        google_ads_enabled: true,
      });
      if (error) throw new Error(error);
      return d;
    },
    onSuccess: async (d) => {
      toast.success(t("pages.googleAds.saved"));
      /** Não correr bootstrap aqui — reescrevia a conta manual (ex. 160…) pela 1.ª acessível. */
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
      if (d && typeof d === "object" && "google_ads_customer_id" in d) {
        const cid = String((d as { google_ads_customer_id?: string }).google_ads_customer_id ?? "");
        if (cid) setCustomerDraft(cid);
        const mcc = String((d as { google_ads_login_customer_id?: string }).google_ads_login_customer_id ?? "");
        setMccDraft(mcc);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeAccount = useMutation({
    mutationFn: async () => {
      const { error } = await integrationsService.patchGoogleAdsSettings({
        clear_google_ads_refresh_token: true,
        google_ads_enabled: false,
        google_ads_customer_id: "",
        google_ads_login_customer_id: "",
        google_ads_conversion_action_id: "",
      });
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      setCustomerDraft("");
      setMccDraft("");
      toast.success(t("pages.googleAds.removed"));
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads-accounts"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
      /** Studio lista campanhas locais — invalidar após purge no disconnect. */
      void qc.invalidateQueries({ queryKey: ["paid"] });
      void qc.invalidateQueries({ queryKey: ["dpilot"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const pickAccount = useMutation({
    mutationFn: async (account: { id: string; manager_id: string | null }) => {
      const { error } = await integrationsService.patchGoogleAdsSettings({
        google_ads_customer_id: account.id,
        google_ads_login_customer_id: account.manager_id ?? "",
        google_ads_enabled: true,
      });
      if (error) throw new Error(error);
      const boot = await integrationsService.bootstrapGoogleAds();
      if (boot.error) throw new Error(boot.error);
      if (!boot.data?.ok) throw new Error(boot.data?.detail || boot.data?.error || t("pages.googleAds.bootstrapIncomplete"));
      return boot.data;
    },
    onSuccess: (d) => {
      toast.success(d.detail);
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads-accounts"] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
      void qc.invalidateQueries({ queryKey: ["integrations", "google-ads"] });
    },
  });

  if (isLoading) {
    return (
      <div className={PRO_PAGE_SHELL}>
        <LoadingState message={t("pages.googleAds.loading")} />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className={PRO_PAGE_SHELL}>
        <ErrorState message={t("common.loadFailed")} onRetry={() => void refetch()} />
      </div>
    );
  }

  const ready = Boolean(data.can_upload && data.has_refresh_token);
  const linked = Boolean(data?.has_refresh_token && data.google_ads_customer_id);
  const costsReady = linked;

  return (
    <div className={PRO_PAGE_SHELL}>
      <ProPageHeader
        title={t("pages.googleAds.title")}
        subtitle={t("pages.googleAds.subtitle")}
        meta={
          <>
            <ProStatusDot ok={Boolean(data?.api_env_configured)} label={t("pages.googleAds.service")} />
            <ProStatusDot ok={Boolean(data?.has_refresh_token)} label={t("pages.googleAds.googleAccount")} />
            <ProStatusDot ok={costsReady} label={t("pages.googleAds.costs")} />
            <ProStatusDot ok={ready} label={t("pages.googleAds.sales")} />
            {isFetching ? <span>{t("common.updating")}</span> : null}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" asChild>
              <Link to="/tracking/dpilot">Abrir Ads Studio</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/integracoes">{t("pages.googleAds.back")}</Link>
            </Button>
          </div>
        }
      />

      {!data?.api_env_configured ? (
        <ProAlert
          severity="critical"
          title={t("pages.googleAds.unavailableTitle")}
          detail={t("pages.googleAds.unavailableDetail")}
        />
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <ProPanel
          title={t("pages.googleAds.connectTitle")}
          description={t("pages.googleAds.connectDesc")}
        >
          <div className="space-y-4 px-4 py-4">
            <ol className="space-y-2 text-xs text-muted-foreground list-decimal pl-4">
              <li>{t("pages.googleAds.step1")}</li>
              <li>{t("pages.googleAds.step2")}</li>
              <li>
                {t("pages.googleAds.step3")}{" "}
                <ProInlineLink to="/resultados">{t("pages.googleAds.results")}</ProInlineLink>
              </li>
            </ol>

            <div className="flex flex-wrap gap-2">
              <Button disabled={locked || connect.isPending || linked} onClick={() => connect.mutate()} className="gap-2">
                {connect.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {linked ? t("pages.googleAds.linked") : t("pages.googleAds.connect")}
              </Button>
              {linked ? (
                <Button
                  variant="outline"
                  disabled={locked || connect.isPending}
                  onClick={() => connect.mutate()}
                  className="gap-2"
                >
                  {t("pages.googleAds.switchAccount")}
                </Button>
              ) : null}
              {data?.has_refresh_token ? (
                <Button
                  variant="secondary"
                  disabled={locked || bootstrap.isPending}
                  onClick={() => bootstrap.mutate()}
                  className="gap-2"
                >
                  {bootstrap.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                  {t("pages.googleAds.refreshLink")}
                </Button>
              ) : null}
              {data?.has_refresh_token || data?.google_ads_customer_id ? (
                <Button
                  variant="outline"
                  className="text-destructive"
                  disabled={locked || removeAccount.isPending}
                  onClick={() => {
                    if (window.confirm(t("pages.googleAds.removeConfirm"))) removeAccount.mutate();
                  }}
                >
                  {removeAccount.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {t("pages.googleAds.removeAccount")}
                </Button>
              ) : null}
            </div>

            {data?.has_refresh_token ? (
              accountsQuery.isError ? (
                <p className="text-xs text-muted-foreground">
                  {accountsQuery.error instanceof Error ? accountsQuery.error.message : t("pages.googleAds.accountsLoading")}
                </p>
              ) : (
                <MccAccountList
                  loading={accountsQuery.isLoading}
                  accounts={accountsQuery.data?.accounts ?? []}
                  detail={accountsQuery.data?.detail ?? ""}
                  currentId={data.google_ads_customer_id}
                  locked={locked || pickAccount.isPending}
                  onPick={(account) => pickAccount.mutate(account)}
                />
              )
            ) : null}

            {ready ? (
              <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold text-foreground">{t("pages.googleAds.salesReady")}</p>
                  <p className="text-muted-foreground mt-0.5">
                    {fill(t("pages.googleAds.salesReadyBody"), {
                      id: data?.google_ads_customer_id ?? "",
                      manager: data?.google_ads_login_customer_id
                        ? fill(t("pages.googleAds.managerSet"), { id: data.google_ads_login_customer_id })
                        : t("pages.googleAds.managerMissing"),
                    })}
                  </p>
                  <p className="text-muted-foreground mt-1.5">{t("pages.googleAds.studioNext")}</p>
                  <div className="mt-2">
                    <Button size="sm" asChild>
                      <Link to="/tracking/dpilot">Continuar no Ads Studio</Link>
                    </Button>
                  </div>
                  <p className="text-muted-foreground mt-2">{t("pages.googleAds.autoTagging")}</p>
                  <p className="text-muted-foreground mt-1.5">{t("pages.googleAds.apiErrorHint")}</p>
                </div>
              </div>
            ) : null}
          </div>
        </ProPanel>

        <ProPanel title={t("pages.googleAds.statusTitle")} description={t("pages.googleAds.statusDesc")}>
          <ul className="divide-y divide-border/50 text-sm">
            {[
              [t("pages.googleAds.rowAccount"), data?.has_refresh_token ? t("pages.googleAds.stateLinked") : t("pages.googleAds.statePending")],
              [t("pages.googleAds.rowCustomer"), data?.google_ads_customer_id || "—"],
              [t("pages.googleAds.rowManager"), data?.google_ads_login_customer_id || t("pages.googleAds.notSet")],
              [t("pages.googleAds.rowUpload"), data?.google_ads_enabled ? t("pages.googleAds.on") : t("pages.googleAds.off")],
              [t("pages.googleAds.readyLabel"), data?.can_upload ? t("pages.googleAds.readyYes") : t("pages.googleAds.readyNo")],
            ].map(([k, v]) => (
              <li key={k} className="flex justify-between gap-3 px-4 py-2.5">
                <span className="text-xs text-muted-foreground">{k}</span>
                <span className="text-xs font-mono font-medium text-right">{v}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-border/60 px-4 py-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/integracoes/automizer">{t("pages.googleAds.updateCosts")}</Link>
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link to="/resultados">
                {t("pages.googleAds.results")} <ExternalLink className="ml-1 h-3 w-3" />
              </Link>
            </Button>
          </div>
        </ProPanel>
      </div>

      {data?.has_refresh_token ? (
        <ProPanel
          title={t("pages.googleAds.manualTitle")}
          description={
            data.google_ads_customer_id
              ? t("pages.googleAds.manualDescHas")
              : t("pages.googleAds.manualDescMissing")
          }
        >
          <div className="grid gap-3 sm:grid-cols-2 px-4 py-4">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("pages.googleAds.customerLabel")}</Label>
              <Input
                className="h-9 font-mono text-xs"
                value={customerDraft}
                disabled={locked}
                onChange={(e) => setCustomerDraft(e.target.value)}
                placeholder="1234567890"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("pages.googleAds.managerLabel")}</Label>
              <Input
                className="h-9 font-mono text-xs"
                value={mccDraft}
                disabled={locked}
                onChange={(e) => setMccDraft(e.target.value)}
                placeholder={t("pages.googleAds.managerPlaceholder")}
              />
              <p className="text-[10px] text-muted-foreground leading-relaxed">
                Conta particular / solo: deixe vazio. Conta sob MCC: número do gestor (login-customer-id).
              </p>
            </div>
            <div className="sm:col-span-2">
              <Button size="sm" disabled={locked || saveIds.isPending} onClick={() => saveIds.mutate()}>
                {t("common.save")}
              </Button>
            </div>
          </div>
        </ProPanel>
      ) : null}
    </div>
  );
}
