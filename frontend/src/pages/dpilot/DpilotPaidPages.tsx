import { fill } from "@/i18n";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { useCallback, useEffect, useMemo, useRef, useState, memo, startTransition } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Activity, Info, Loader2 } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  campaignPlatformLabel,
  campaignStatusLabel,
  changeRequestStatusBadgeClass,
  changeRequestStatusLabel,
  changeRequestTypeLabel,
  formatUsdFromMicros,
  optimizerDecisionTypeLabel,
  optimizerExecutionBadgeClass,
  optimizerExecutionSummary,
  optimizerFlagsHint,
  optimizerRuleCodeLabel,
  changeRequestCampaignIdFromPayload,
  friendlyGoogleAdsNetworkError,
  summarizeChangeRequestPayload,
  toastGoogleAdsError,
} from "@/lib/paidAdsUi";
import { approvalQueueTransparencyBullets, explainOptimizerDecision } from "@/lib/paidAdsTransparency";
import type { CampaignRow, ChangeRequestRow, OptimizerDecisionRow, PaidOverviewDto } from "@/services/paidAdsService";
import { cn } from "@/lib/utils";
import { DpilotGoogleMccAccountSwitcher } from "@/components/dpilot/DpilotGoogleMccAccountSwitcher";
import { integrationsService } from "@/services/integrationsService";
import { paidAdsService } from "@/services/paidAdsService";
import { useDpilotPaid } from "./DpilotPaidContext";
import { DpilotCampaignsHub } from "./DpilotCampaignsHub";
import { DpilotPaidOauthGrid } from "./DpilotPaidOauthGrid";
import { DpilotCampaignOptimizerDialog } from "./DpilotCampaignOptimizerDialog";
import { DpilotCampaignArchiveButton } from "./DpilotCampaignArchiveButton";
import { DpilotCampaignPurgeArchivedButton } from "./DpilotCampaignPurgeArchivedButton";
import { DpilotChangeRequestPurgeButton } from "./DpilotChangeRequestPurgeButton";
import { DpilotGuardrailsCeilingCard } from "./DpilotGuardrailsCeilingCard";
import { DpilotGuardrailsScopeCard } from "./DpilotGuardrailsScopeCard";
import { DpilotOptimizerPauseLimitsCard } from "./DpilotOptimizerPauseLimitsCard";
import { DpilotTransparencyMotorCard } from "./DpilotTransparencyMotorCard";
import { DpilotWeeklyMotorDigestCard } from "./DpilotWeeklyMotorDigestCard";
import { DpilotTransparencyPrinciplesCard } from "./DpilotTransparencyPrinciplesCard";
import { DpilotAutopilotSimpleBanner } from "./DpilotAutopilotSimpleBanner";
import { DpilotProjectHealthCard } from "./DpilotProjectHealthCard";
import { DpilotNetworksReadinessCard } from "./DpilotNetworksReadinessCard";
import { DpilotCreativeSwapActions } from "./DpilotCreativeSwapActions";

export function Gate({ children }: { children: React.ReactNode }) {
  const { t } = useAppLocale();
  const { loading, err, overview, reload, loadingExtras } = useDpilotPaid();
  if (loading) {
    return (
      <div className="space-y-4 py-2" aria-busy="true" aria-label={t("pages.dpilot.hub.loadingAria")}>
        <Skeleton className="h-8 w-56 max-w-full" />
        <Skeleton className="h-24 w-full max-w-2xl" />
        <Skeleton className="h-24 w-full max-w-2xl" />
      </div>
    );
  }
  if (err || !overview?.project) {
    return (
      <div className="rounded-xl border border-destructive/25 bg-destructive/5 p-5 space-y-4">
        <p className="text-sm text-destructive leading-relaxed">
          {err || t("common.error")}
        </p>
        <Button type="button" variant="outline" size="sm" onClick={() => reload()} disabled={loadingExtras}>
          {loadingExtras ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
              {t("pages.dpilot.hub.updating")}
            </>
          ) : (
            t("common.retry")
          )}
        </Button>
      </div>
    );
  }
  return <>{children}</>;
}

export function DpilotVisaoPage() {
  const { t } = useAppLocale();
  const p = useDpilotPaid();
  const paidModeRaw = p.overview?.project.paid_mode ?? "";
  const paidModeLabel =
    paidModeRaw === "autopilot"
      ? "Autopilot"
      : paidModeRaw === "copilot"
        ? "Copilot"
        : paidModeRaw.replace(/_/g, " ") || "—";

  return (
    <Gate>
      <PageHeader
        title={t("pages.dpilot.title")}
        description={t("pages.dpilot.subtitle")}
        actions={
          <Button asChild>
            <Link to={`/tracking/dpilot/p/${p.projectId}/campanhas`}>Abrir Campanhas</Link>
          </Button>
        }
      />
      <Card className="mt-4 border-[#1a73e8]/25 bg-gradient-to-br from-[#1a73e8]/10 to-transparent">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Ads Studio · Multi-rede</CardTitle>
          <CardDescription>
            Google Search, Meta e TikTok: KPIs, pausar/activar, orçamento, import e gestão no mesmo
            funil Clickora (presell → /track/r/).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button size="sm" asChild>
            <Link to={`/tracking/dpilot/p/${p.projectId}/campanhas`}>Todas as campanhas</Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link to={`/tracking/dpilot/p/${p.projectId}/google/visao`}>Google</Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link to={`/tracking/dpilot/p/${p.projectId}/meta/visao`}>Meta</Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link to={`/tracking/dpilot/p/${p.projectId}/tiktok/visao`}>TikTok</Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link to={`/tracking/dpilot/p/${p.projectId}/google/termos-pesquisa`}>Termos Search</Link>
          </Button>
        </CardContent>
      </Card>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Card className="border-border/70 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Google Ads</CardTitle>
            <CardDescription className="text-xs">Search · termos · Final URL</CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" className="w-full" asChild>
              <Link to={`/tracking/dpilot/p/${p.projectId}/google/campanhas`}>Gerir Google</Link>
            </Button>
          </CardContent>
        </Card>
        <Card className="border-border/70 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Meta Ads</CardTitle>
            <CardDescription className="text-xs">Visão · pause/budget · import</CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" className="w-full" variant="secondary" asChild>
              <Link to={`/tracking/dpilot/p/${p.projectId}/meta/campanhas`}>Gerir Meta</Link>
            </Button>
          </CardContent>
        </Card>
        <Card className="border-border/70 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">TikTok Ads</CardTitle>
            <CardDescription className="text-xs">Visão · pause/budget · import</CardDescription>
          </CardHeader>
          <CardContent>
            <Button size="sm" className="w-full" variant="secondary" asChild>
              <Link to={`/tracking/dpilot/p/${p.projectId}/tiktok/campanhas`}>Gerir TikTok</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
      <div className="mt-4">
        <DpilotAutopilotSimpleBanner />
      </div>
      {p.overview && (
        <p className="mt-4 text-xs text-muted-foreground">
          {t("pages.dpilot.hub.projectId")} <code className="rounded bg-muted px-1 py-0.5">{p.projectId}</code>
        </p>
      )}
      <Card className="mt-4 border-border/80 bg-muted/20">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">{t("pages.dpilot.hub.quickFlow")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <div className="flex gap-3 rounded-lg border border-border/60 bg-background/80 p-3">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
              aria-hidden
            >
              1
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">{t("pages.dpilot.hub.connectAccount")}</p>
              <Button variant="link" className="h-auto p-0 text-xs" asChild>
                <Link to={`/tracking/dpilot/p/${p.projectId}/google`}>{t("pages.dpilot.hub.openConnections")}</Link>
              </Button>
            </div>
          </div>
          <div className="flex gap-3 rounded-lg border border-border/60 bg-background/80 p-3">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
              aria-hidden
            >
              2
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">{t("pages.dpilot.hub.presellCreatives")}</p>
              <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                <Button variant="link" className="h-auto p-0 text-xs" asChild>
                  <Link to="/presells">{t("pages.dpilot.hub.presells")}</Link>
                </Button>
                <Button variant="link" className="h-auto p-0 text-xs" asChild>
                  <Link to={`/tracking/dpilot/p/${p.projectId}/campanhas`}>{t("pages.dpilot.hub.campaignsLink")}</Link>
                </Button>
              </div>
            </div>
          </div>
          <div className="flex gap-3 rounded-lg border border-border/60 bg-background/80 p-3">
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary"
              aria-hidden
            >
              3
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-medium">{t("pages.dpilot.hub.approvalsLink")}</p>
              <Button variant="link" className="h-auto p-0 text-xs" asChild>
                <Link to={`/tracking/dpilot/p/${p.projectId}/aprovacoes`}>{t("pages.dpilot.hub.goApprovals")}</Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="mt-4 space-y-4">
        <DpilotNetworksReadinessCard projectId={p.projectId} />
        <DpilotProjectHealthCard projectId={p.projectId} />
        <DpilotTransparencyPrinciplesCard />
        <DpilotTransparencyMotorCard projectId={p.projectId} />
        <DpilotWeeklyMotorDigestCard projectId={p.projectId} />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("pages.dpilot.hub.mode")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{paidModeLabel}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Google</CardTitle>
            <CardDescription>OAuth</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm">
              {(p.overview?.connection as { status?: string; account_name?: string | null })?.status ===
              "connected" ? (
                <span className="text-emerald-600 dark:text-emerald-400">{t("pages.dpilot.hub.connected")}</span>
              ) : (
                <span className="text-muted-foreground">{t("pages.dpilot.hub.notConnected")}</span>
              )}{" "}
              {
                (p.overview?.connection as { account_name?: string | null })?.account_name
                  ? `— ${(p.overview?.connection as { account_name?: string | null }).account_name}`
                  : null
              }
            </p>
          </CardContent>
        </Card>
        <DpilotGuardrailsCeilingCard />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("pages.dpilot.hub.queues")}</CardTitle>
            <CardDescription>{t("pages.dpilot.hub.pending")}</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold">{p.overview?.pending_approvals ?? "—"}</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4">
        <DpilotGuardrailsScopeCard />
      </div>

      <div className="mt-4">
        <DpilotOptimizerPauseLimitsCard />
      </div>

      <Card className="mt-6 border-primary/15 bg-gradient-to-br from-primary/[0.06] via-transparent to-transparent">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            {t("pages.dpilot.hub.motorLog")}
          </CardTitle>
          <CardDescription>{t("pages.dpilot.hub.motorLogDesc")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-3">
          <Button variant="secondary" size="sm" asChild>
            <Link to={`/tracking/dpilot/p/${p.projectId}/auditoria`}>{t("pages.dpilot.hub.openAudit")}</Link>
          </Button>
        </CardContent>
      </Card>
    </Gate>
  );
}

export function DpilotLigacoesPage() {
  const { projectId } = useDpilotPaid();
  return <Navigate to={`/tracking/dpilot/p/${projectId}/google`} replace />;
}

export function DpilotGooglePage() {
  const { t } = useAppLocale();
  const { projectId, overview, isConnConnected, reload, connecting, disconnecting, startOAuth, disconnect } =
    useDpilotPaid();
  const [convReady, setConvReady] = useState<boolean | null>(null);
  const [customerLabel, setCustomerLabel] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);
  const autoSyncedRef = useRef(false);

  const paidOk = isConnConnected(overview?.connection);
  const oauthBusy = connecting !== null || disconnecting !== null || linking;

  const syncFromIntegrations = useCallback(
    async (opts?: { silent?: boolean }) => {
      setLinking(true);
      try {
        const { syncGoogleAdsFromIntegrations } = await import("@/lib/googleAdsSync");
        const result = await syncGoogleAdsFromIntegrations(projectId, { silent: opts?.silent });
        if (!result.ok) return;
        reload();
      } finally {
        setLinking(false);
      }
    },
    [projectId, reload],
  );

  useEffect(() => {
    let cancelled = false;
    void integrationsService.getGoogleAdsSettings().then((res) => {
      if (cancelled) return;
      if (res.error || !res.data) {
        setConvReady(null);
        setCustomerLabel(null);
        return;
      }
      const ready = Boolean(res.data.has_refresh_token && res.data.google_ads_customer_id);
      setConvReady(ready);
      setCustomerLabel(res.data.google_ads_customer_id ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Se Integrações já está ligada e o Studio ainda não — sincroniza sozinho (um só «Ligar»). */
  useEffect(() => {
    if (convReady !== true || paidOk || linking || autoSyncedRef.current) return;
    autoSyncedRef.current = true;
    void syncFromIntegrations({ silent: true });
  }, [convReady, paidOk, linking, syncFromIntegrations]);

  const readyAccount =
    (overview?.connection as { account_name?: string | null } | undefined)?.account_name ||
    customerLabel ||
    "Google Ads";

  return (
    <Gate>
      <div data-no-i18n className="mt-0 space-y-4 max-w-xl">
      <PageHeader
        title={t("pages.dpilot.google.cm.settings.title")}
        description={t("pages.dpilot.google.cm.settings.description")}
        actions={
          paidOk ? (
            <Button asChild>
              <Link to={`/tracking/dpilot/p/${projectId}/google/campanhas`}>
                {t("pages.dpilot.google.cm.common.viewCampaigns")}
              </Link>
            </Button>
          ) : null
        }
      />
      <div className="space-y-4">
        {!convReady ? (
          <Card className="border-amber-500/30">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{t("pages.dpilot.google.cm.settings.connectTitle")}</CardTitle>
              <CardDescription>{t("pages.dpilot.google.cm.settings.connectDesc")}</CardDescription>
            </CardHeader>
            <CardContent>
              <Button asChild>
                <Link to="/integracoes/google-ads">{t("pages.dpilot.google.cm.settings.connectCta")}</Link>
              </Button>
            </CardContent>
          </Card>
        ) : !paidOk ? (
          <Card className="border-[#1a73e8]/25">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{t("pages.dpilot.google.cm.settings.syncTitle")}</CardTitle>
              <CardDescription>
                {fill(t("pages.dpilot.google.cm.settings.syncDesc"), { customer: customerLabel ?? "—" })}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button type="button" disabled={oauthBusy} onClick={() => void syncFromIntegrations()}>
                {linking ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    {t("pages.dpilot.google.cm.settings.syncing")}
                  </>
                ) : (
                  t("pages.dpilot.google.cm.settings.useAndImport")
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={oauthBusy}
                onClick={() => void startOAuth("google")}
              >
                {t("pages.dpilot.google.cm.settings.authorizeOther")}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-emerald-500/25">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{t("pages.dpilot.google.cm.settings.readyTitle")}</CardTitle>
              <CardDescription>
                {fill(t("pages.dpilot.google.cm.settings.readyDesc"), { account: readyAccount })}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <DpilotGoogleMccAccountSwitcher
                projectId={projectId}
                currentCustomerId={customerLabel}
                variant="light"
                onSwitched={() => {
                  reload();
                  void integrationsService.getGoogleAdsSettings().then((res) => {
                    if (res.data?.google_ads_customer_id) {
                      setCustomerLabel(res.data.google_ads_customer_id);
                    }
                  });
                }}
              />
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to={`/tracking/dpilot/p/${projectId}/google/campanhas`}>
                    {t("pages.dpilot.google.cm.common.openCampaigns")}
                  </Link>
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={oauthBusy}
                  onClick={() => void syncFromIntegrations()}
                >
                  {linking ? <Loader2 className="h-4 w-4 animate-spin" /> : t("pages.dpilot.google.cm.settings.resyncShort")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={oauthBusy}
                  onClick={() => {
                    if (!window.confirm(t("pages.dpilot.google.cm.settings.disconnectConfirm"))) return;
                    void disconnect("google");
                  }}
                >
                  {t("pages.dpilot.google.cm.settings.disconnectStudio")}
                </Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
      </div>
    </Gate>
  );
}

export function DpilotMetaPage() {
  const { t } = useAppLocale();
  const { projectId, metaConn, isConnConnected, metaCounts, oauthConfig } = useDpilotPaid();
  return (
    <Gate>
      <PageHeader
        title={t("pages.dpilot.hub.metaTitle")}
        actions={
          <Button asChild>
            <Link to={`/tracking/dpilot/p/${projectId}/meta/nova`}>{t("pages.dpilot.hub.newMeta")}</Link>
          </Button>
        }
      />
      <div className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("pages.dpilot.hub.countCampaigns")}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{metaCounts?.campaigns ?? "—"}</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("pages.dpilot.hub.countDrafts")}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{metaCounts?.drafts ?? "—"}</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("pages.dpilot.hub.countPending")}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{metaCounts?.pending ?? "—"}</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("pages.dpilot.hub.countCreatives")}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{metaCounts?.creatives ?? "—"}</CardContent>
          </Card>
        </div>
        {oauthConfig?.meta?.available && (
          <p className="text-sm text-muted-foreground">
            {t("pages.dpilot.hub.accountPrefix")}{" "}
            {isConnConnected(metaConn) ? (metaConn?.account_name ?? t("pages.dpilot.hub.accountConnected")) : t("pages.dpilot.hub.accountOffMeta")}
          </p>
        )}
        <DpilotPaidOauthGrid only="meta" />
      </div>
    </Gate>
  );
}

export function DpilotTiktokPage() {
  const { t } = useAppLocale();
  const { projectId, tikConn, isConnConnected, tiktokCounts, oauthConfig } = useDpilotPaid();
  return (
    <Gate>
      <PageHeader
        title={t("pages.dpilot.hub.tiktokTitle")}
        actions={
          <Button asChild>
            <Link to={`/tracking/dpilot/p/${projectId}/tiktok/nova`}>{t("pages.dpilot.hub.newTiktok")}</Link>
          </Button>
        }
      />
      <div className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("pages.dpilot.hub.countCampaigns")}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{tiktokCounts?.campaigns ?? "—"}</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("pages.dpilot.hub.countDrafts")}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{tiktokCounts?.drafts ?? "—"}</CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">{t("pages.dpilot.hub.countPending")}</CardTitle>
            </CardHeader>
            <CardContent className="text-2xl font-semibold">{tiktokCounts?.pending ?? "—"}</CardContent>
          </Card>
        </div>
        {oauthConfig?.tiktok?.available && (
          <p className="text-sm text-muted-foreground">
            {t("pages.dpilot.hub.accountPrefix")}{" "}
            {isConnConnected(tikConn) ? (tikConn?.account_name ?? t("pages.dpilot.hub.accountConnected")) : t("pages.dpilot.hub.accountOffTiktok")}
          </p>
        )}
        <DpilotPaidOauthGrid only="tiktok" />
      </div>
    </Gate>
  );
}

function CampaignListWithFilters({
  list,
  empty,
  projectId,
  reload,
  showPlatformFilter,
}: {
  list: CampaignRow[];
  empty: string;
  projectId: string;
  reload: () => void;
  showPlatformFilter: boolean;
}) {
  const [searchParams] = useSearchParams();
  const campaignFocus = searchParams.get("campaign");
  const [plat, setPlat] = useState<string>("all");
  const [st, setSt] = useState<string>("excluding_archived");
  const filtered = useMemo(() => {
    let xs = list;
    if (showPlatformFilter && plat !== "all") {
      xs = xs.filter((c) => c.platform === plat);
    }
    if (st === "excluding_archived") {
      xs = xs.filter((c) => c.status !== "archived");
    } else if (st !== "all") {
      xs = xs.filter((c) => c.status === st);
    }
    return xs;
  }, [list, plat, st, showPlatformFilter]);

  useEffect(() => {
    if (!campaignFocus) return;
    const id = `dpilot-campaign-${campaignFocus}`;
    const t = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    return () => clearTimeout(t);
  }, [campaignFocus, filtered]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {showPlatformFilter ? (
          <div className="space-y-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">Plataforma</p>
            <Select value={plat} onValueChange={setPlat}>
              <SelectTrigger className="w-[190px]" aria-label="Filtrar por plataforma">
                <SelectValue placeholder="Rede" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as redes</SelectItem>
                <SelectItem value="google_ads">Google Ads</SelectItem>
                <SelectItem value="meta_ads">Meta</SelectItem>
                <SelectItem value="tiktok_ads">TikTok Ads</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">Estado</p>
          <Select value={st} onValueChange={setSt}>
            <SelectTrigger className="w-[190px]" aria-label="Filtrar por estado da campanha">
              <SelectValue placeholder="Estado" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="excluding_archived">Em trabalho (sem arquivadas)</SelectItem>
              <SelectItem value="all">Todos os estados</SelectItem>
              <SelectItem value="draft">{campaignStatusLabel("draft")}</SelectItem>
              <SelectItem value="pending_publish">{campaignStatusLabel("pending_publish")}</SelectItem>
              <SelectItem value="live">{campaignStatusLabel("live")}</SelectItem>
              <SelectItem value="paused">{campaignStatusLabel("paused")}</SelectItem>
              <SelectItem value="archived">{campaignStatusLabel("archived")}</SelectItem>
              <SelectItem value="error">{campaignStatusLabel("error")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="text-[10px] leading-snug text-muted-foreground">
        Dica: o filtro por defeito é «Em trabalho (sem arquivadas)». Para libertar espaço, escolha «Arquivada» e use{" "}
        <span className="font-medium text-foreground/90">Apagar</span> — remove só o registo no Clickora (não apaga na
        rede).
      </p>
      {campaignsTable(filtered, empty, { projectId, reload })}
    </div>
  );
}

function campaignsTable(
  list: CampaignRow[],
  empty: string,
  controls?: { projectId: string; reload: () => void },
) {
  if (list.length === 0) {
    return <p className="text-sm text-muted-foreground leading-relaxed">{empty}</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Nome</TableHead>
          <TableHead>Plataforma</TableHead>
          <TableHead>Estado</TableHead>
          {controls ? (
            <>
              <TableHead className="hidden md:table-cell w-[120px]">Pausa (motor)</TableHead>
              <TableHead className="w-[7.5rem] text-right text-xs font-medium text-muted-foreground">Acções</TableHead>
            </>
          ) : null}
          <TableHead className="hidden lg:table-cell">Motor</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.map((c) => {
          const hint = optimizerFlagsHint(c.optimizer_flags);
          return (
            <TableRow key={c.id} id={`dpilot-campaign-${c.id}`}>
              <TableCell className="font-medium">{c.name}</TableCell>
              <TableCell className="text-muted-foreground">{campaignPlatformLabel(c.platform)}</TableCell>
              <TableCell>
                <Badge variant="outline" className="font-normal">
                  {campaignStatusLabel(c.status)}
                </Badge>
              </TableCell>
              {controls ? (
                <>
                  <TableCell className="hidden md:table-cell align-middle">
                    <DpilotCampaignOptimizerDialog
                      projectId={controls.projectId}
                      campaign={c}
                      reload={controls.reload}
                    />
                  </TableCell>
                  <TableCell className="text-right align-middle">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {c.platform === "google_ads" && c.status !== "archived" ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="h-8 gap-1 border-[#1a73e8]/45 bg-[#1a73e8]/10 text-[13px] font-medium text-[#174ea6] hover:bg-[#1a73e8]/16 dark:border-blue-400/40 dark:bg-blue-500/15 dark:text-blue-200 dark:hover:bg-blue-500/22"
                          asChild
                        >
                          <Link to={`/tracking/dpilot/p/${controls.projectId}/campanhas/${c.id}/google`}>
                            Gestão Google Ads
                          </Link>
                        </Button>
                      ) : null}
                      <DpilotCampaignArchiveButton
                        projectId={controls.projectId}
                        campaign={c}
                        reload={controls.reload}
                      />
                      <DpilotCampaignPurgeArchivedButton
                        projectId={controls.projectId}
                        campaign={c}
                        reload={controls.reload}
                      />
                    </div>
                  </TableCell>
                </>
              ) : null}
              <TableCell className="hidden max-w-[16rem] lg:table-cell">
                {hint ? (
                  <div className="space-y-1">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Badge variant="secondary" className="cursor-help font-normal">
                          Optimização
                        </Badge>
                      </TooltipTrigger>
                      <TooltipContent className="max-w-xs text-left" side="bottom">
                        {hint}
                      </TooltipContent>
                    </Tooltip>
                    {controls ? (
                      <DpilotCreativeSwapActions
                        projectId={controls.projectId}
                        campaign={c}
                        reload={controls.reload}
                      />
                    ) : null}
                  </div>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function DpilotCampanhasPage() {
  return (
    <Gate>
      <DpilotCampaignsHub />
    </Gate>
  );
}

export function DpilotMetaCampanhasPage() {
  const { projectId } = useDpilotPaid();
  return <Navigate to={`/tracking/dpilot/p/${projectId}/campanhas?plat=meta_ads`} replace />;
}

export function DpilotTiktokCampanhasPage() {
  const { projectId } = useDpilotPaid();
  return <Navigate to={`/tracking/dpilot/p/${projectId}/campanhas?plat=tiktok_ads`} replace />;
}

/** Detecta campanha com orçamento acima do teto dos guardrails — para sugestão opcional («snap» ao limite). */
function budgetSnapSuggestion(args: {
  payload: Record<string, unknown> | null | undefined;
  overview: PaidOverviewDto | null;
  campaigns: CampaignRow[];
}): { show: boolean; campaignId: string | null; suggestedMicros: number | null } {
  const p = args.payload && typeof args.payload === "object" ? (args.payload as Record<string, unknown>) : {};
  const campaignId = typeof p.campaign_id === "string" ? p.campaign_id : null;
  const raw = args.overview?.guardrails?.max_daily_budget_micros;
  const maxM = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
  const camp = campaignId ? args.campaigns.find((c) => c.id === campaignId) : undefined;
  const fromCamp =
    typeof camp?.daily_budget_micros === "number" && Number.isFinite(camp.daily_budget_micros)
      ? camp.daily_budget_micros
      : null;
  const dm = p.daily_budget_micros ?? p.dailyBudgetMicros;
  const fromPayload = typeof dm === "number" && Number.isFinite(dm) ? dm : null;
  const cur = fromCamp ?? fromPayload;
  if (!campaignId || maxM == null || cur == null) {
    return { show: false, campaignId, suggestedMicros: maxM };
  }
  return {
    show: cur > maxM,
    campaignId,
    suggestedMicros: maxM,
  };
}

function parseGeoList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter(Boolean);
}

function intersectGeoWithAllowedList(geoTargets: string[], allowedCountries: string[]): string[] {
  const normAllowed = allowedCountries.map((c) => c.trim().toUpperCase()).filter(Boolean);
  if (normAllowed.length === 0) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of geoTargets) {
      const u = String(raw).trim().toUpperCase();
      if (!u || seen.has(u)) continue;
      seen.add(u);
      out.push(u);
    }
    return out;
  }
  const allowed = new Set(normAllowed);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of geoTargets) {
    const u = String(raw).trim().toUpperCase();
    if (!allowed.has(u) || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

/** Países da campanha incluem geografias não permitidas quando há lista fechada nos guardrails; sugere intersecção. */
function geoSnapSuggestion(args: {
  payload: Record<string, unknown> | null | undefined;
  overview: PaidOverviewDto | null;
  campaigns: CampaignRow[];
}): {
  show: boolean;
  campaignId: string | null;
  /** Lista resultante ao remover países proibidos (útil para rotular o botão). */
  suggestedCountries: string[];
} {
  const p = args.payload && typeof args.payload === "object" ? (args.payload as Record<string, unknown>) : {};
  const campaignId = typeof p.campaign_id === "string" ? p.campaign_id : null;
  const rawAllowed = args.overview?.guardrails?.allowed_countries;
  const allowedCountries = Array.isArray(rawAllowed)
    ? rawAllowed.map((x) => String(x).trim()).filter(Boolean)
    : [];
  if (!campaignId) {
    return { show: false, campaignId, suggestedCountries: [] };
  }
  /** Lista vazia nos guardrails = sem bloqueio geográfico — não há botão de «snap» por país. */
  if (allowedCountries.length === 0) {
    return { show: false, campaignId, suggestedCountries: [] };
  }
  const camp = args.campaigns.find((c) => c.id === campaignId);
  const geoFromCamp = parseGeoList(camp?.geo_targets);
  const geoFromPayload = parseGeoList(p.geo_targets ?? p.geoTargets);
  const current = geoFromCamp.length ? geoFromCamp : geoFromPayload;

  const allowedSet = new Set(allowedCountries.map((c) => c.trim().toUpperCase()));
  const hasForbidden = current.some((g) => !allowedSet.has(String(g).trim().toUpperCase()));
  const suggested = intersectGeoWithAllowedList(current, allowedCountries);

  return {
    show: hasForbidden && suggested.length > 0,
    campaignId,
    suggestedCountries: suggested,
  };
}

function sortChangeRequests(rows: ChangeRequestRow[]): ChangeRequestRow[] {
  const rank = (s: string) => {
    if (s === "pending") return 0;
    if (s === "approved") return 1;
    return 2;
  };
  return [...rows].sort((a, b) => {
    const d = rank(a.status) - rank(b.status);
    if (d !== 0) return d;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

const ChangeRequestCard = memo(function ChangeRequestCard({
  cr,
  projectId,
  overview,
  campaigns,
  reload,
  review,
  reviewBusyChangeRequestId,
}: {
  cr: ChangeRequestRow;
  projectId: string;
  overview: PaidOverviewDto | null;
  campaigns: CampaignRow[];
  reload: () => void;
  review: (id: string, status: "approved" | "rejected" | "applied") => void | Promise<void>;
  reviewBusyChangeRequestId: string | null;
}) {
  const title = changeRequestTypeLabel(cr.type);
  const { lines, guardrailMessages } = summarizeChangeRequestPayload(cr.payload, {
    changeRequestType: cr.type,
  });
  const paidMode = overview?.project?.paid_mode ?? "copilot";
  const transparencyBullets = useMemo(
    () =>
      approvalQueueTransparencyBullets({
        paidMode,
        hasHardGuardrailBlocks: guardrailMessages.length > 0,
      }),
    [paidMode, guardrailMessages.length],
  );
  const busy = reviewBusyChangeRequestId === cr.id;
  const editCampaignId = changeRequestCampaignIdFromPayload(cr.payload ?? null);
  const errFriendly = friendlyGoogleAdsNetworkError(cr.error_message);
  const { t } = useAppLocale();
  const [snapBusy, setSnapBusy] = useState<null | "budget" | "geo">(null);

  const budgetSnap = useMemo(
    () => budgetSnapSuggestion({ payload: cr.payload ?? undefined, overview, campaigns }),
    [cr.payload, overview, campaigns],
  );

  const geoSnap = useMemo(
    () => geoSnapSuggestion({ payload: cr.payload ?? undefined, overview, campaigns }),
    [cr.payload, overview, campaigns],
  );

  const onSnapBudget = useCallback(async () => {
    if (!budgetSnap.campaignId || budgetSnap.suggestedMicros == null) return;
    setSnapBusy("budget");
    try {
      const { error, data } = await paidAdsService.snapCampaignDailyBudgetToGuardrail(
        projectId,
        budgetSnap.campaignId,
      );
      if (error) {
        toast.error(error);
        return;
      }
      if (data?.adjusted) {
        toast.success(t("pages.dpilot.hub.budgetAligned"), {
          description: fill(t("pages.dpilot.hub.budgetAlignedDesc"), {
            amount: formatUsdFromMicros(budgetSnap.suggestedMicros),
          }),
        });
      } else {
        toast.info(t("pages.dpilot.hub.budgetAlready"));
      }
      reload();
    } finally {
      setSnapBusy(null);
    }
  }, [budgetSnap.campaignId, budgetSnap.suggestedMicros, projectId, reload, t]);

  const onSnapGeo = useCallback(async () => {
    if (!geoSnap.campaignId || geoSnap.suggestedCountries.length === 0) return;
    setSnapBusy("geo");
    try {
      const { error, data } = await paidAdsService.snapCampaignGeoTargetsToGuardrail(projectId, geoSnap.campaignId);
      if (error) {
        toast.error(error);
        return;
      }
      if (data?.adjusted) {
        toast.success(t("pages.dpilot.hub.geoAligned"), {
          description: fill(t("pages.dpilot.hub.geoAlignedDesc"), {
            countries: geoSnap.suggestedCountries.join(", "),
          }),
        });
      } else {
        toast.info(t("pages.dpilot.hub.geoAlready"));
      }
      reload();
    } finally {
      setSnapBusy(null);
    }
  }, [geoSnap.campaignId, geoSnap.suggestedCountries, projectId, reload, t]);

  return (
    <div className="rounded-xl border border-border/80 bg-card/50 p-4 shadow-sm">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold leading-snug">{title}</h3>
            <Badge variant="outline" className={cn("shrink-0", changeRequestStatusBadgeClass(cr.status))}>
              {changeRequestStatusLabel(cr.status, t)}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {fill(t("pages.dpilot.google.cm.approvals.cardRequestAt"), {
              when: new Date(cr.created_at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }),
            })}
          </p>
          <Alert className="border-sky-500/30 bg-sky-500/[0.07]">
            <AlertTitle className="text-xs font-semibold text-foreground">
              {t("pages.dpilot.google.cm.approvals.cardWhyTitle")}
            </AlertTitle>
            <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
              <ul className="mt-1.5 list-inside list-disc space-y-1 marker:text-sky-600/80">
                {transparencyBullets.map((b) => (
                  <li key={b.slice(0, 48)}>{b}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
          {editCampaignId ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="secondary" className="h-8">
                <Link to={`/tracking/dpilot/p/${projectId}/campanhas/${editCampaignId}/google`}>
                  {t("pages.dpilot.google.cm.approvals.openStudio")}
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="h-8">
                <Link to={`/tracking/dpilot/p/${projectId}/google/visao`}>
                  {t("pages.dpilot.google.cm.approvals.googleOverview")}
                </Link>
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button asChild size="sm" variant="outline" className="h-8">
                <Link to={`/tracking/dpilot/p/${projectId}/google/campanhas`}>
                  {t("pages.dpilot.google.cm.approvals.googleCampaigns")}
                </Link>
              </Button>
              <Button asChild size="sm" variant="outline" className="h-8">
                <Link to={`/tracking/dpilot/p/${projectId}/google/visao`}>
                  {t("pages.dpilot.google.cm.approvals.overview")}
                </Link>
              </Button>
            </div>
          )}
          {lines.length > 0 ? (
            <ul className="list-inside list-disc space-y-0.5 text-xs text-muted-foreground">
              {lines.map((line, i) => (
                <li key={`${i}-${line.slice(0, 24)}`} className="marker:text-muted-foreground/70">
                  {line}
                </li>
              ))}
            </ul>
          ) : null}
          {guardrailMessages.length > 0 ? (
            <div className="space-y-2">
              <div className="rounded-md border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-xs text-amber-950 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-50">
                <p className="font-medium text-amber-950/90 dark:text-amber-50/95">
                  {t("pages.dpilot.google.cm.approvals.guardrailReasons")}
                </p>
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  {guardrailMessages.map((m, i) => (
                    <li key={`g-${i}-${m.slice(0, 32)}`}>{m}</li>
                  ))}
                </ul>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {editCampaignId ? (
                  <>
                    O rascunho edita-se na lista de{" "}
                    <Link className="font-medium underline underline-offset-2" to={`/tracking/dpilot/p/${projectId}/campanhas?campaign=${editCampaignId}`}>
                      Campanhas
                    </Link>
                    {" "}
                    ou os limites em{" "}
                    <Link className="font-medium underline underline-offset-2" to={`/tracking/dpilot/p/${projectId}/visao`}>
                      Visão geral
                    </Link>
                    . Depois volte a «Aplicar na rede».
                  </>
                ) : (
                  <>
                    Abra a{" "}
                    <Link className="font-medium underline underline-offset-2" to={`/tracking/dpilot/p/${projectId}/campanhas`}>
                      campanha correspondente
                    </Link>{" "}
                    ou os{" "}
                    <Link className="font-medium underline underline-offset-2" to={`/tracking/dpilot/p/${projectId}/visao`}>
                      guardrails
                    </Link>{" "}
                    antes de publicar.
                  </>
                )}
              </p>
            </div>
          ) : null}
          {budgetSnap.show && budgetSnap.campaignId && budgetSnap.suggestedMicros != null ? (
            <div className="flex flex-col gap-2 rounded-md border border-border/70 bg-muted/20 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy || snapBusy !== null}
                  className="shrink-0"
                  onClick={() => void onSnapBudget()}
                >
                  {snapBusy === "budget" ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />
                      A aplicar…
                    </>
                  ) : (
                    <>Alinhar orçamento ao teto configurado ({formatUsdFromMicros(budgetSnap.suggestedMicros)}/dia)</>
                  )}
                </Button>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  Usa o <strong className="font-medium text-foreground">orçamento máximo diário</strong> que está em{" "}
                  <Link className="font-medium underline underline-offset-2" to={`/tracking/dpilot/p/${projectId}/visao`}>
                    Visão geral
                  </Link>{" "}
                  (guardrails neste workspace), não um valor mágico fixo na app — altere esse teto lá se precisar de outro limite antes de clicar aqui.
                </span>
              </div>
            </div>
          ) : null}
          {geoSnap.show && geoSnap.campaignId && geoSnap.suggestedCountries.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-md border border-border/70 bg-muted/20 px-2.5 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={busy || snapBusy !== null}
                  className="shrink-0"
                  onClick={() => void onSnapGeo()}
                >
                  {snapBusy === "geo" ? (
                    <>
                      <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />
                      A aplicar…
                    </>
                  ) : (
                    <>
                      Aplicar países sugeridos ({geoSnap.suggestedCountries.join(", ")})
                    </>
                  )}
                </Button>
                <span className="text-[11px] leading-snug text-muted-foreground">
                  Opcional — remove apenas geografias não permitidas; não publica na rede.
                </span>
              </div>
            </div>
          ) : null}
          {cr.error_message ? (
            <div className="space-y-1.5">
              <p className="text-xs leading-relaxed text-destructive">
                <span className="font-medium">Erro na rede:</span>{" "}
                {errFriendly ?? "A Google recusou este pedido. Abra os detalhes técnicos se precisar de suporte."}
              </p>
              {!errFriendly && /invalid\s+argument|INVALID_ARGUMENT/i.test(cr.error_message) ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Confirme a{" "}
                  <Link
                    className="font-medium underline underline-offset-2"
                    to={`/tracking/dpilot/p/${projectId}/google`}
                  >
                    Conta Google
                  </Link>
                  , orçamento mínimo e faturação — depois tente «Aplicar na rede» de novo.
                </p>
              ) : null}
              <details className="rounded-md border border-border/60 bg-muted/20 px-2.5 py-1.5">
                <summary className="cursor-pointer text-[11px] font-medium text-muted-foreground">
                  Detalhe técnico (suporte)
                </summary>
                <p className="mt-1.5 whitespace-pre-wrap break-all font-mono text-[10px] leading-snug text-muted-foreground">
                  {cr.error_message}
                </p>
              </details>
            </div>
          ) : null}
          <details className="text-[10px] text-muted-foreground/80">
            <summary className="cursor-pointer font-medium">Ref. para suporte</summary>
            <p className="mt-1 break-all font-mono">{cr.id}</p>
          </details>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 sm:justify-end">
          {busy ? (
            <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" aria-hidden />
              A processar…
            </span>
          ) : cr.status === "pending" ? (
            <>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() =>
                      startTransition(() => {
                        void review(cr.id, "approved");
                      })
                    }
                  >
                    {t("pages.dpilot.google.cm.approvals.approve")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-left" side="bottom">
                  {t("pages.dpilot.google.cm.approvals.approveTip")}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      startTransition(() => {
                        void review(cr.id, "rejected");
                      })
                    }
                  >
                    {t("pages.dpilot.google.cm.common.reject")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-left" side="bottom">
                  {t("pages.dpilot.google.cm.approvals.rejectTip")}
                </TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      startTransition(() => {
                        void review(cr.id, "applied");
                      })
                    }
                  >
                    {t("pages.dpilot.google.cm.approvals.applyNetwork")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-left" side="bottom">
                  {t("pages.dpilot.google.cm.approvals.applyNetworkTip")}
                </TooltipContent>
              </Tooltip>
            </>
          ) : cr.status === "approved" ? (
            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      startTransition(() => {
                        void review(cr.id, "applied");
                      })
                    }
                  >
                    {t("pages.dpilot.google.cm.approvals.applyNetwork")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-left" side="bottom">
                  {t("pages.dpilot.google.cm.approvals.applyNetworkApprovedTip")}
                </TooltipContent>
              </Tooltip>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  startTransition(() => {
                    void review(cr.id, "rejected");
                  })
                }
              >
                {t("pages.dpilot.google.cm.approvals.archiveRequest")}
              </Button>
            </div>
          ) : cr.status === "failed" ? (
            <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      startTransition(() => {
                        void review(cr.id, "applied");
                      })
                    }
                  >
                    {t("pages.dpilot.google.cm.approvals.retryApply")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs text-left" side="bottom">
                  {t("pages.dpilot.google.cm.approvals.retryTip")}
                </TooltipContent>
              </Tooltip>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  startTransition(() => {
                    void review(cr.id, "rejected");
                  })
                }
              >
                {t("pages.dpilot.google.cm.approvals.archiveRequest")}
              </Button>
              <DpilotChangeRequestPurgeButton changeRequestId={cr.id} reload={reload} />
            </div>
          ) : cr.status === "rejected" ? (
            <DpilotChangeRequestPurgeButton changeRequestId={cr.id} reload={reload} />
          ) : null}
        </div>
      </div>
    </div>
  );
});

ChangeRequestCard.displayName = "ChangeRequestCard";

export function DpilotAprovacoesPage() {
  const { t } = useAppLocale();
  const p = useDpilotPaid();
  const [searchParams] = useSearchParams();
  const campaignFocus = searchParams.get("campaign")?.trim() || null;
  /** Por defeito só o que o media buyer precisa tratar — histórico fica um clique atrás. */
  const [queueView, setQueueView] = useState<"actionable" | "history">("actionable");
  const sorted = useMemo(() => sortChangeRequests(p.changeRequests), [p.changeRequests]);
  const scoped = useMemo(() => {
    if (!campaignFocus) return sorted;
    return sorted.filter((cr) => changeRequestCampaignIdFromPayload(cr.payload) === campaignFocus);
  }, [sorted, campaignFocus]);
  const actionable = useMemo(
    () => scoped.filter((cr) => cr.status === "pending" || cr.status === "approved"),
    [scoped],
  );
  const history = useMemo(
    () => scoped.filter((cr) => cr.status !== "pending" && cr.status !== "approved"),
    [scoped],
  );
  const visible = queueView === "actionable" ? actionable : history;
  const focusName = useMemo(() => {
    if (!campaignFocus) return null;
    return p.campaigns.find((c) => c.id === campaignFocus)?.name ?? null;
  }, [campaignFocus, p.campaigns]);
  const { reviewBusyChangeRequestId, projectId, overview, campaigns, reload } = p;

  const scopedCount = scoped.length;
  const filterCountSuffix = scopedCount === 0 ? t("pages.dpilot.google.cm.approvals.filterNone") : fill(t("pages.dpilot.google.cm.approvals.filterCount"), { n: scopedCount });

  return (
    <Gate>
      <div data-no-i18n>
      <PageHeader
        title={t("pages.dpilot.hub.approvalsTitle")}
        description={t("pages.dpilot.hub.approvalsDesc")}
      />
      <Alert className="mt-4 border-primary/20 bg-primary/5">
        <Info className="h-4 w-4 text-primary" aria-hidden />
        <AlertTitle className="text-sm font-semibold">{t("pages.dpilot.hub.approvalsFlowTitle")}</AlertTitle>
        <AlertDescription className="text-xs leading-relaxed text-muted-foreground">
          {t("pages.dpilot.hub.approvalsFlowBody")}
        </AlertDescription>
      </Alert>
      {campaignFocus ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <span>
            {fill(t("pages.dpilot.google.cm.approvals.filterBanner"), {
              name: focusName ?? campaignFocus.slice(0, 8) + "…",
              count: filterCountSuffix,
            })}
          </span>
          <Button variant="outline" size="sm" className="h-7 text-xs" asChild>
            <Link to={`/tracking/dpilot/p/${projectId}/google/aprovacoes`}>{t("pages.dpilot.google.cm.approvals.viewAll")}</Link>
          </Button>
        </div>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={queueView === "actionable" ? "default" : "outline"}
          className="h-8"
          onClick={() => setQueueView("actionable")}
        >
          {fill(t("pages.dpilot.google.cm.approvals.tabActionable"), { n: actionable.length })}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={queueView === "history" ? "default" : "outline"}
          className="h-8"
          onClick={() => setQueueView("history")}
        >
          {fill(t("pages.dpilot.google.cm.approvals.tabHistory"), { n: history.length })}
        </Button>
      </div>
      <Card className="mt-4">
        <CardContent className="pt-6">
          {visible.length === 0 ? (
            <p className="text-sm text-muted-foreground leading-relaxed">
              {queueView === "actionable"
                ? campaignFocus
                  ? t("pages.dpilot.google.cm.approvals.emptyActionableFocus")
                  : t("pages.dpilot.google.cm.approvals.emptyActionable")
                : t("pages.dpilot.google.cm.approvals.emptyHistory")}
            </p>
          ) : (
            <div className="space-y-4">
              {visible.map((cr) => (
                <ChangeRequestCard
                  key={cr.id}
                  cr={cr}
                  projectId={projectId}
                  overview={overview}
                  campaigns={campaigns}
                  reload={reload}
                  review={p.review}
                  reviewBusyChangeRequestId={reviewBusyChangeRequestId}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
      </div>
    </Gate>
  );
}

const MOTOR_PAGE_SIZE = 40;

export function DpilotAuditoriaPage() {
  const { t } = useAppLocale();
  const { projectId } = useDpilotPaid();
  const [motorRows, setMotorRows] = useState<OptimizerDecisionRow[]>([]);
  const [motorTotal, setMotorTotal] = useState(0);
  const [motorLoading, setMotorLoading] = useState(true);
  const [motorLoadingMore, setMotorLoadingMore] = useState(false);
  const [motorErr, setMotorErr] = useState<string | null>(null);

  const [aiRows, setAiRows] = useState<Record<string, unknown>[]>([]);
  const [aiLoading, setAiLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setMotorLoading(true);
    setMotorErr(null);
    setMotorRows([]);
    void paidAdsService.listOptimizerDecisions(projectId, { limit: MOTOR_PAGE_SIZE, offset: 0 }).then(({ data, error }) => {
      if (cancelled) return;
      setMotorLoading(false);
      if (data?.decisions && data.pagination) {
        setMotorRows(data.decisions);
        setMotorTotal(data.pagination.total);
      } else {
        setMotorErr(error ?? "Histórico do motor indisponível.");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const loadMoreMotor = useCallback(() => {
    if (motorLoadingMore || motorRows.length >= motorTotal) return;
    setMotorLoadingMore(true);
    void paidAdsService
      .listOptimizerDecisions(projectId, { limit: MOTOR_PAGE_SIZE, offset: motorRows.length })
      .then(({ data, error }) => {
        setMotorLoadingMore(false);
        if (data?.decisions) {
          setMotorRows((prev) => [...prev, ...data.decisions]);
          setMotorTotal(data.pagination.total);
        } else if (error) {
          setMotorErr(error);
        }
      });
  }, [projectId, motorLoadingMore, motorRows.length, motorTotal]);

  useEffect(() => {
    let cancel = false;
    setAiLoading(true);
    void paidAdsService.listAiRuns(projectId).then(({ data, error }) => {
      if (cancel) return;
      setAiLoading(false);
      if (data?.ai_runs) setAiRows(data.ai_runs);
      else if (error) setAiRows([]);
    });
    return () => {
      cancel = true;
    };
  }, [projectId]);

  const motorHasMore = motorRows.length < motorTotal;

  return (
    <Gate>
      <PageHeader
        title={t("pages.dpilot.hub.auditTitle")}
      />

      <Card className="mt-4 border-border/80">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="h-4 w-4 text-primary" aria-hidden />
            {t("pages.dpilot.hub.motorTitle")}
          </CardTitle>
          <CardDescription>
            Paginação offset/limit no servidor; cada linha corresponde a um evento persistido na base de dados com
            correlacionação opcional (<code className="text-[11px]">tick_id</code> no snapshot).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {motorLoading ? (
            <div className="space-y-2" aria-busy="true">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full max-w-md" />
            </div>
          ) : motorErr ? (
            <p className="text-sm text-destructive">{motorErr}</p>
          ) : motorRows.length === 0 ? (
            <p className="text-sm text-muted-foreground leading-relaxed">
              Sem decisões registadas ainda. Quando o optimizer estiver activo no servidor (<code className="text-xs">
                PAID_OPTIMIZER_ENABLED=true
              </code>
              ), os eventos aparecem aqui com marca temporal e resultado da execução.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border border-border/60">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="whitespace-nowrap">Quando</TableHead>
                      <TableHead>Campanha</TableHead>
                      <TableHead className="hidden md:table-cell">Rede</TableHead>
                      <TableHead className="hidden lg:table-cell">Decisão</TableHead>
                      <TableHead className="hidden xl:table-cell max-w-[min(320px,32vw)]">Porque</TableHead>
                      <TableHead className="hidden xl:table-cell">Regra</TableHead>
                      <TableHead>Resultado</TableHead>
                      <TableHead className="hidden lg:table-cell max-w-[220px]">Detalhe técnico</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {motorRows.map((row) => {
                      const ex = explainOptimizerDecision(row);
                      return (
                      <TableRow key={row.id}>
                        <TableCell className="whitespace-nowrap align-top text-xs text-muted-foreground tabular-nums">
                          {new Date(row.created_at).toLocaleString("pt-PT", {
                            dateStyle: "short",
                            timeStyle: "medium",
                          })}
                        </TableCell>
                        <TableCell className="align-top">
                          <span className="font-medium">{row.campaign_name ?? "—"}</span>
                          <p className="mt-0.5 font-mono text-[10px] text-muted-foreground break-all">{row.campaign_id}</p>
                        </TableCell>
                        <TableCell className="hidden align-top text-sm md:table-cell">
                          {campaignPlatformLabel(row.platform)}
                        </TableCell>
                        <TableCell className="hidden align-top lg:table-cell">
                          <span className="text-sm">{optimizerDecisionTypeLabel(row.decision_type)}</span>
                        </TableCell>
                        <TableCell className="hidden align-top xl:table-cell max-w-[min(320px,32vw)]">
                          <p className="text-xs leading-snug text-muted-foreground">{ex.why}</p>
                          {ex.signals.length > 0 ? (
                            <p className="mt-1 text-[10px] text-muted-foreground/90">{ex.signals.join(" · ")}</p>
                          ) : null}
                          {ex.nextSuggestedAction ? (
                            <p className="mt-2 rounded border border-emerald-500/25 bg-emerald-500/[0.06] px-2 py-1 text-[10px] leading-snug text-emerald-950 dark:text-emerald-100/95">
                              <span className="font-semibold">Próxima acção:</span> {ex.nextSuggestedAction}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="hidden align-top text-xs xl:table-cell">
                          {optimizerRuleCodeLabel(row.rule_code)}
                        </TableCell>
                        <TableCell className="align-top">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Badge
                                variant="outline"
                                className={optimizerExecutionBadgeClass({
                                  dry_run: row.dry_run,
                                  execution_ok: row.execution_ok,
                                })}
                              >
                                {optimizerExecutionSummary({
                                  dry_run: row.dry_run,
                                  execution_ok: row.execution_ok,
                                  executed: row.executed,
                                })}
                              </Badge>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-sm text-left text-xs" side="bottom">
                              <span className="font-medium">Execução:</span>{" "}
                              {row.executed ? "registada" : "pendente/incompleta"} · dry_run:{" "}
                              {row.dry_run ? "sim" : "não"}
                            </TooltipContent>
                          </Tooltip>
                        </TableCell>
                        <TableCell className="hidden align-top lg:table-cell max-w-[220px]">
                          {row.execution_detail ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <p className="cursor-help truncate text-xs text-muted-foreground">{row.execution_detail}</p>
                              </TooltipTrigger>
                              <TooltipContent className="max-w-lg text-left text-xs">
                                <pre className="whitespace-pre-wrap font-sans">{row.execution_detail}</pre>
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4 text-xs text-muted-foreground">
                <span>
                  A mostrar <strong className="text-foreground">{motorRows.length}</strong> de{" "}
                  <strong className="text-foreground">{motorTotal}</strong> decisões neste projecto.
                </span>
                {motorHasMore ? (
                  <Button type="button" variant="outline" size="sm" disabled={motorLoadingMore} onClick={() => loadMoreMotor()}>
                    {motorLoadingMore ? (
                      <>
                        <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" aria-hidden />
                        A carregar…
                      </>
                    ) : (
                      "Carregar mais"
                    )}
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card className="mt-8 border-border/80">
        <CardHeader>
          <CardTitle className="text-base">{t("pages.dpilot.hub.aiTitle")}</CardTitle>
          <CardDescription>Últimos pedidos ao modelo para gerar planos de campanha neste projecto.</CardDescription>
        </CardHeader>
        <CardContent>
          {aiLoading ? (
            <p className="text-sm text-muted-foreground">{t("common.loading")}</p>
          ) : aiRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("pages.dpilot.hub.aiEmpty")}</p>
          ) : (
            <ul className="space-y-2">
              {aiRows.map((r, i) => (
                <li key={i} className="rounded border border-border/60 bg-muted/20 p-3 text-xs font-mono">
                  <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all">{JSON.stringify(r, null, 2)}</pre>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </Gate>
  );
}

export function DpilotEquipaPage() {
  const { t } = useAppLocale();
  return (
    <div>
      <PageHeader
        title={t("pages.dpilot.hub.teamTitle")}
      />
      <Card className="mt-4">
        <CardContent className="pt-6 text-sm text-muted-foreground leading-relaxed">
          <p>
            {t("pages.dpilot.hub.teamBefore")}{" "}
            <Button variant="link" className="h-auto p-0" asChild>
              <Link to="/conta">{t("pages.dpilot.hub.accountLink")}</Link>
            </Button>
            {t("pages.dpilot.hub.teamAfter")}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export function DpilotLandingsPage() {
  const { t } = useAppLocale();
  return (
    <div>
      <PageHeader
        title={t("pages.dpilot.hub.landingsTitle")}
      />
      <Card className="mt-4">
        <CardContent className="pt-6 space-y-3 text-sm text-muted-foreground">
          <p>{t("pages.dpilot.hub.landingsBody")}</p>
          <Button asChild>
            <Link to="/presells">{t("pages.dpilot.hub.openPresells")}</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
