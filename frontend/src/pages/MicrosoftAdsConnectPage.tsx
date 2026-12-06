import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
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

/**
 * Microsoft Advertising: OAuth + Account/Customer IDs + OfflineConversionGoal name (msclkid).
 */
export default function MicrosoftAdsConnectPage() {
  const { t } = useAppLocale();
  const { user } = useAuth();
  const locked = !userCanWriteIntegrations(user);
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [accountDraft, setAccountDraft] = useState("");
  const [customerDraft, setCustomerDraft] = useState("");
  const [goalDraft, setGoalDraft] = useState("");

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["integrations", "microsoft-ads"],
    queryFn: async () => {
      const { data, error } = await integrationsService.getMicrosoftAdsSettings();
      if (error) throw new Error(error);
      return data!;
    },
  });

  useEffect(() => {
    if (!data) return;
    setAccountDraft(data.microsoft_ads_account_id || "");
    setCustomerDraft(data.microsoft_ads_customer_id || "");
    setGoalDraft(data.microsoft_ads_conversion_name || "");
  }, [data]);

  useEffect(() => {
    const st = params.get("microsoft_ads_oauth");
    if (!st) return;
    if (st === "success") {
      toast.success(t("pages.microsoftAds.oauthReady"));
      void qc.invalidateQueries({ queryKey: ["integrations", "microsoft-ads"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    } else if (st === "error") {
      toast.error(params.get("reason") || t("pages.microsoftAds.oauthFail"));
    }
    setParams({}, { replace: true });
  }, [params, setParams, qc, t]);

  const connect = useMutation({
    mutationFn: async () => {
      const { data: d, error } = await integrationsService.beginMicrosoftAdsOAuth();
      if (error || !d?.authorize_url) throw new Error(error || t("pages.microsoftAds.oauthOpenFail"));
      return d.authorize_url;
    },
    onSuccess: (url) => {
      window.location.href = url;
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const save = useMutation({
    mutationFn: async () => {
      const { data: d, error } = await integrationsService.patchMicrosoftAdsSettings({
        microsoft_ads_account_id: accountDraft,
        microsoft_ads_customer_id: customerDraft,
        microsoft_ads_conversion_name: goalDraft,
        microsoft_ads_enabled: true,
      });
      if (error) throw new Error(error);
      return d;
    },
    onSuccess: () => {
      toast.success(t("pages.microsoftAds.saved"));
      void qc.invalidateQueries({ queryKey: ["integrations", "microsoft-ads"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeAccount = useMutation({
    mutationFn: async () => {
      const { error } = await integrationsService.patchMicrosoftAdsSettings({
        clear_microsoft_ads_refresh_token: true,
        microsoft_ads_enabled: false,
      });
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      setAccountDraft("");
      setCustomerDraft("");
      setGoalDraft("");
      toast.success(t("pages.microsoftAds.removed"));
      void qc.invalidateQueries({ queryKey: ["integrations", "microsoft-ads"] });
      void qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading) {
    return (
      <div className={PRO_PAGE_SHELL}>
        <LoadingState message={t("pages.microsoftAds.loading")} />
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
  const linked = Boolean(data.has_refresh_token);

  return (
    <div className={PRO_PAGE_SHELL}>
      <ProPageHeader
        title={t("pages.microsoftAds.title")}
        subtitle={t("pages.microsoftAds.subtitle")}
        meta={
          <>
            <ProStatusDot ok={Boolean(data.api_env_configured)} label={t("pages.microsoftAds.service")} />
            <ProStatusDot ok={linked} label={t("pages.microsoftAds.microsoftAccount")} />
            <ProStatusDot ok={ready} label={t("pages.microsoftAds.sales")} />
            {isFetching ? <span>{t("common.updating")}</span> : null}
          </>
        }
        actions={
          <Button variant="outline" size="sm" asChild>
            <Link to="/integracoes">{t("pages.microsoftAds.back")}</Link>
          </Button>
        }
      />

      {!data.api_env_configured ? (
        <ProAlert
          severity="critical"
          title={t("pages.microsoftAds.unavailableTitle")}
          detail={t("pages.microsoftAds.unavailableDetail")}
        />
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <ProPanel title={t("pages.microsoftAds.connectTitle")} description={t("pages.microsoftAds.connectDesc")}>
          <div className="space-y-4 px-4 py-4">
            <ol className="space-y-2 text-xs text-muted-foreground list-decimal pl-4">
              <li>{t("pages.microsoftAds.step1")}</li>
              <li>{t("pages.microsoftAds.step2")}</li>
              <li>
                {t("pages.microsoftAds.step3")}{" "}
                <ProInlineLink to="/resultados">{t("pages.microsoftAds.results")}</ProInlineLink>
              </li>
            </ol>

            <div className="flex flex-wrap gap-2">
              <Button disabled={locked || connect.isPending || linked} onClick={() => connect.mutate()} className="gap-2">
                {connect.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {linked ? t("pages.microsoftAds.linked") : t("pages.microsoftAds.connect")}
              </Button>
              {linked ? (
                <Button
                  variant="outline"
                  disabled={locked || connect.isPending}
                  onClick={() => connect.mutate()}
                  className="gap-2"
                >
                  {t("pages.microsoftAds.switchAccount")}
                </Button>
              ) : null}
              {linked || data.microsoft_ads_account_id ? (
                <Button
                  variant="outline"
                  className="text-destructive"
                  disabled={locked || removeAccount.isPending}
                  onClick={() => {
                    if (window.confirm(t("pages.microsoftAds.removeConfirm"))) removeAccount.mutate();
                  }}
                >
                  {removeAccount.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  {t("pages.microsoftAds.removeAccount")}
                </Button>
              ) : null}
            </div>

            {ready ? (
              <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed">
                  <p className="font-semibold text-foreground">{t("pages.microsoftAds.salesReady")}</p>
                  <p className="text-muted-foreground mt-0.5">{t("pages.microsoftAds.autoTagging")}</p>
                </div>
              </div>
            ) : null}
          </div>
        </ProPanel>

        <ProPanel title={t("pages.microsoftAds.statusTitle")} description={t("pages.microsoftAds.statusDesc")}>
          <ul className="divide-y divide-border/50 text-sm">
            {[
              [
                t("pages.microsoftAds.rowAccount"),
                data.has_refresh_token ? t("pages.microsoftAds.stateLinked") : t("pages.microsoftAds.statePending"),
              ],
              [t("pages.microsoftAds.rowAccountId"), data.microsoft_ads_account_id || "—"],
              [t("pages.microsoftAds.rowCustomerId"), data.microsoft_ads_customer_id || "—"],
              [t("pages.microsoftAds.rowGoal"), data.microsoft_ads_conversion_name || "—"],
              [t("pages.microsoftAds.rowUpload"), data.microsoft_ads_enabled ? t("pages.microsoftAds.on") : t("pages.microsoftAds.off")],
              [t("pages.microsoftAds.readyLabel"), data.can_upload ? t("pages.microsoftAds.readyYes") : t("pages.microsoftAds.readyNo")],
            ].map(([k, v]) => (
              <li key={k} className="flex justify-between gap-3 px-4 py-2.5">
                <span className="text-xs text-muted-foreground">{k}</span>
                <span className="text-xs font-mono font-medium text-right">{v}</span>
              </li>
            ))}
          </ul>
          <div className="border-t border-border/60 px-4 py-3 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/resultados">
                {t("pages.microsoftAds.results")} <ExternalLink className="ml-1 h-3 w-3" />
              </Link>
            </Button>
          </div>
        </ProPanel>
      </div>

      {linked ? (
        <ProPanel title={t("pages.microsoftAds.manualTitle")} description={t("pages.microsoftAds.manualDesc")}>
          <div className="grid gap-3 sm:grid-cols-2 px-4 py-4">
            <div className="space-y-1.5">
              <Label className="text-xs">{t("pages.microsoftAds.accountLabel")}</Label>
              <Input
                className="h-9 font-mono text-xs"
                value={accountDraft}
                disabled={locked}
                onChange={(e) => setAccountDraft(e.target.value)}
                placeholder="123456789"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{t("pages.microsoftAds.customerLabel")}</Label>
              <Input
                className="h-9 font-mono text-xs"
                value={customerDraft}
                disabled={locked}
                onChange={(e) => setCustomerDraft(e.target.value)}
                placeholder="987654321"
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">{t("pages.microsoftAds.goalLabel")}</Label>
              <Input
                className="h-9 text-xs"
                value={goalDraft}
                disabled={locked}
                onChange={(e) => setGoalDraft(e.target.value)}
                placeholder={t("pages.microsoftAds.goalPlaceholder")}
              />
              <p className="text-[10px] text-muted-foreground leading-relaxed">{t("pages.microsoftAds.goalHint")}</p>
            </div>
            <div className="sm:col-span-2">
              <Button size="sm" disabled={locked || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {t("common.save")}
              </Button>
            </div>
          </div>
        </ProPanel>
      ) : null}
    </div>
  );
}
