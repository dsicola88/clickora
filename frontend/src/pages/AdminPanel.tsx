import { fill, numberLocaleFor } from "@/i18n";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { NavLink, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { adminService } from "@/services/adminService";
import { brandingService } from "@/services/brandingService";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Users,
  FileText,
  BarChart3,
  ShieldAlert,
  Search,
  Ban,
  CheckCircle,
  ImageIcon,
  Trash2,
  Upload,
  TrendingUp,
  MousePointerClick,
  CalendarClock,
  CreditCard,
  Sparkles,
  Calendar,
  KeyRound,
  Bell,
  FlaskConical,
  Timer,
  GraduationCap,
  LayoutTemplate,
  ExternalLink,
  ChevronDown,
} from "lucide-react";
import { toast } from "sonner";
import { LoadingState } from "@/components/LoadingState";
import { ErrorState } from "@/components/ErrorState";
import { useEffect, useRef, useState } from "react";
import { APP_PAGE_SHELL } from "@/lib/appPageLayout";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/utils";
import { SubscriptionDatesDialog } from "@/components/admin/SubscriptionDatesDialog";
import { AdminPasswordDialog } from "@/components/admin/AdminPasswordDialog";
import { PlanEditorCard } from "@/components/admin/PlanEditorCard";
import { PlansLandingEditor } from "@/components/admin/PlansLandingEditor";
import { AdminLessonsPanel } from "@/components/admin/AdminLessonsPanel";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { coerceLandingExtras } from "@/lib/plansLandingExtras";
import type { AdminUser } from "@/types/api";

const PUBLIC_BRANDING_KEY = ["public-branding"] as const;

const ADMIN_TABS_SUPER = ["overview", "users", "plans", "brand", "lessons"] as const;
const ADMIN_TABS_BASIC = ["overview", "users", "plans"] as const;

const ADMIN_BASE = "/admin";

function normalizeAdminTab(tab: string | null, isSuperAdmin: boolean): string {
  const allowed = isSuperAdmin ? ADMIN_TABS_SUPER : ADMIN_TABS_BASIC;
  if (tab && (allowed as readonly string[]).includes(tab)) return tab;
  return "overview";
}

export function AdminEntryRedirect() {
  const { t } = useAppLocale();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { isAdmin, isSuperAdmin, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (!isAdmin) {
      navigate("/inicio", { replace: true });
      return;
    }
    const q = searchParams.get("tab");
    if (q !== null) {
      navigate(`${ADMIN_BASE}/${normalizeAdminTab(q, isSuperAdmin)}`, { replace: true });
    } else {
      navigate(`${ADMIN_BASE}/overview`, { replace: true });
    }
  }, [loading, isAdmin, isSuperAdmin, searchParams, navigate]);

  if (loading) return <LoadingState />;
  if (!isAdmin) return null;
  return <LoadingState message={t("pages.admin.opening")} />;
}

function formatMoneyCents(cents: number, locale: string) {
  return new Intl.NumberFormat(locale, { style: "currency", currency: "USD" }).format(cents / 100);
}

function roleBadge(role: string, t: ReturnType<typeof useAppLocale>["t"]) {
  if (role === "super_admin") return { label: t("pages.admin.roleSuper"), className: "bg-violet-600 hover:bg-violet-600 text-white" };
  if (role === "admin") return { label: t("pages.admin.roleAdmin"), className: "bg-primary/90 hover:bg-primary/90 text-primary-foreground" };
  if (role === "moderator") return { label: t("pages.admin.roleMod"), className: "bg-amber-600/90 hover:bg-amber-600/90 text-white" };
  return { label: t("pages.admin.roleUser"), className: "" };
}

export default function AdminPanel() {
  const { t, locale } = useAppLocale();
  const dateLocale = numberLocaleFor(locale);
  const { isAdmin, isSuperAdmin, loading: authLoading } = useAuth();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { tab: tabParam } = useParams<{ tab: string }>();
  const [searchParams] = useSearchParams();
  const activeTab = normalizeAdminTab(tabParam ?? null, isSuperAdmin);

  useEffect(() => {
    const q = searchParams.get("tab");
    if (q !== null) {
      navigate(`${ADMIN_BASE}/${normalizeAdminTab(q, isSuperAdmin)}`, { replace: true });
    }
  }, [searchParams, isSuperAdmin, navigate]);

  useEffect(() => {
    if (!tabParam) return;
    const normalized = normalizeAdminTab(tabParam, isSuperAdmin);
    if (normalized !== tabParam) {
      navigate(`${ADMIN_BASE}/${normalized}`, { replace: true });
    }
  }, [tabParam, isSuperAdmin, navigate]);
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  /** Filtros client-side na lista Assinantes (sem alterar API). */
  const [userPlanFilter, setUserPlanFilter] = useState<"all" | "free_trial" | "other_plan">("all");
  const [userStatusFilter, setUserStatusFilter] = useState<"all" | "active" | "suspended" | "other">("all");
  const [userExpiringFilter, setUserExpiringFilter] = useState<"all" | "7d">("all");
  const [subscriptionUser, setSubscriptionUser] = useState<AdminUser | null>(null);
  const [subscriptionSaving, setSubscriptionSaving] = useState(false);
  const [passwordUser, setPasswordUser] = useState<AdminUser | null>(null);
  const [passwordSaving, setPasswordSaving] = useState(false);

  const { data: users = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-users"],
    queryFn: async () => {
      const { data, error } = await adminService.getAllUsers();
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: isAdmin,
  });

  const { data: overview, isLoading: overviewLoading } = useQuery({
    queryKey: ["admin-overview"],
    queryFn: async () => {
      const { data, error } = await adminService.getOverview();
      if (error) throw new Error(error);
      if (!data) throw new Error(t("pages.admin.emptyResponse"));
      return data;
    },
    enabled: isAdmin,
  });

  const { data: plans = [] } = useQuery({
    queryKey: ["admin-plans"],
    queryFn: async () => {
      const { data, error } = await adminService.getPlans();
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: isAdmin,
  });

  const { data: plansLandingForEditors } = useQuery({
    queryKey: ["admin-plans-landing"],
    queryFn: async () => {
      const { data, error } = await adminService.getPlansLanding();
      if (error) throw new Error(error);
      if (!data) throw new Error(t("pages.admin.emptyResponse"));
      return data;
    },
    enabled: isAdmin && isSuperAdmin && activeTab === "plans",
  });

  const { data: brandingMeta } = useQuery({
    queryKey: PUBLIC_BRANDING_KEY,
    queryFn: () => brandingService.getPublicMeta(),
    enabled: isSuperAdmin,
    staleTime: 30_000,
  });

  const [supportEmailDraft, setSupportEmailDraft] = useState("");
  const [supportPhoneDraft, setSupportPhoneDraft] = useState("");

  useEffect(() => {
    if (!brandingMeta) return;
    setSupportEmailDraft(brandingMeta.support_email ?? "");
    setSupportPhoneDraft(brandingMeta.support_phone_display || brandingMeta.support_phone || "");
  }, [brandingMeta?.support_email, brandingMeta?.support_phone, brandingMeta?.support_phone_display, brandingMeta?.updated_at]);

  const uploadFaviconMutation = useMutation({
    mutationFn: (file: File) => adminService.uploadFavicon(file),
    onSuccess: (result) => {
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(t("pages.admin.toastFavicon"));
      queryClient.invalidateQueries({ queryKey: PUBLIC_BRANDING_KEY });
      window.dispatchEvent(new CustomEvent("clickora:branding"));
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("common.error")),
  });

  const clearFaviconMutation = useMutation({
    mutationFn: () => adminService.clearFavicon(),
    onSuccess: (result) => {
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(t("pages.admin.toastFaviconRemoved"));
      queryClient.invalidateQueries({ queryKey: PUBLIC_BRANDING_KEY });
      window.dispatchEvent(new CustomEvent("clickora:branding"));
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : t("common.error")),
  });

  const saveSupportContactsMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await adminService.patchSupportContacts({
        support_email: supportEmailDraft.trim() || null,
        support_phone: supportPhoneDraft.trim() || null,
      });
      if (error) throw new Error(error);
      return data;
    },
    onSuccess: () => {
      toast.success(t("pages.admin.toastSupport"));
      queryClient.invalidateQueries({ queryKey: PUBLIC_BRANDING_KEY });
      window.dispatchEvent(new CustomEvent("clickora:branding"));
    },
    onError: (e: Error) => toast.error(e.message || t("pages.admin.toastSaveFailed")),
  });

  const suspendMutation = useMutation({
    mutationFn: async ({ userId, isSuspended }: { userId: string; isSuspended: boolean }) => {
      const res = isSuspended ? await adminService.reactivateUser(userId) : await adminService.suspendUser(userId);
      if (res.error) throw new Error(res.error);
      return res;
    },
    onSuccess: (_, { isSuspended }) => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      toast.success(isSuspended ? t("pages.admin.toastUserOn") : t("pages.admin.toastUserOff"));
    },
    onError: () => toast.error(t("pages.admin.toastStatusFailed")),
  });

  const updatePlanMutation = useMutation({
    mutationFn: async ({ userId, planType }: { userId: string; planType: string }) => {
      const res = await adminService.updateUserPlan(userId, planType);
      if (res.error) throw new Error(res.error);
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
      toast.success(t("pages.admin.toastPlanUpdated"));
    },
    onError: () => toast.error(t("pages.admin.toastPlanFailed")),
  });

  const invalidateAdmin = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
    queryClient.invalidateQueries({ queryKey: ["admin-plans"] });
    queryClient.invalidateQueries({ queryKey: ["admin-plans-landing"] });
  };

  const canAdminResetPassword = (u: AdminUser) =>
    isSuperAdmin || (u.role !== "super_admin" && u.role !== "admin");

  if (authLoading) return <LoadingState />;
  if (!isAdmin) {
    navigate("/inicio");
    return null;
  }
  if (isLoading) return <LoadingState message={t("pages.admin.loadAdmins")} />;
  if (isError) return <ErrorState message={t("pages.admin.loadError")} onRetry={() => refetch()} />;

  const nowRef = new Date();
  const in7dRef = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const filtered = users.filter((u) => {
    const q = search.toLowerCase();
    const textOk = u.email?.toLowerCase().includes(q) || u.full_name?.toLowerCase().includes(q);
    if (!textOk) return false;

    if (userPlanFilter === "free_trial" && u.plan_type !== "free_trial") return false;
    if (userPlanFilter === "other_plan" && (u.plan_type === null || u.plan_type === "free_trial")) return false;

    if (userStatusFilter === "active" && u.sub_status !== "active") return false;
    if (userStatusFilter === "suspended" && u.sub_status !== "suspended") return false;
    if (userStatusFilter === "other" && (u.sub_status === "active" || u.sub_status === "suspended")) return false;

    if (userExpiringFilter === "7d") {
      if (u.sub_status !== "active") return false;
      const ends = u.sub_ends_at ? new Date(u.sub_ends_at) : null;
      if (!ends || ends < nowRef || ends > in7dRef) return false;
    }

    return true;
  });

  const chartSignups =
    overview?.signups_by_day.map((d) => ({
      label: new Date(d.date + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
      registos: d.count,
    })) ?? [];

  const chartLeads =
    overview?.conversions_by_day.map((d) => ({
      label: new Date(d.date + "T12:00:00").toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
      conversoes: d.count,
    })) ?? [];

  return (
    <div className={cn(APP_PAGE_SHELL)}>
      <SubscriptionDatesDialog
        user={subscriptionUser}
        open={subscriptionUser !== null}
        onOpenChange={(o) => {
          if (!o) setSubscriptionUser(null);
        }}
        saving={subscriptionSaving}
        onSave={async (payload) => {
          if (!subscriptionUser) return;
          setSubscriptionSaving(true);
          try {
            const { error } = await adminService.updateUserSubscription(subscriptionUser.user_id, payload);
            if (error) throw new Error(error);
            toast.success(t("pages.admin.toastDatesSaved"));
            invalidateAdmin();
          } catch (e: unknown) {
            toast.error(e instanceof Error ? e.message : t("pages.admin.toastSaveError"));
            throw e;
          } finally {
            setSubscriptionSaving(false);
          }
        }}
      />
      <AdminPasswordDialog
        user={passwordUser}
        open={passwordUser !== null}
        onOpenChange={(o) => {
          if (!o) setPasswordUser(null);
        }}
        saving={passwordSaving}
        onSave={async (newPassword) => {
          if (!passwordUser) return;
          setPasswordSaving(true);
          try {
            const { error } = await adminService.setUserPassword(passwordUser.user_id, newPassword);
            if (error) throw new Error(error);
            toast.success(t("pages.admin.toastPasswordReset"));
          } catch (e: unknown) {
            toast.error(e instanceof Error ? e.message : t("pages.admin.toastPasswordFailed"));
            throw e;
          } finally {
            setPasswordSaving(false);
          }
        }}
      />
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <ShieldAlert className="h-7 w-7 text-primary" />
            {t("pages.admin.panelTitle")}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {isSuperAdmin ? t("pages.admin.panelSubtitleSuper") : t("pages.admin.panelSubtitleAdmin")}
          </p>
        </div>
      </div>

      <nav
        className={cn(
          "grid w-full max-w-4xl gap-1 bg-muted/60 p-1 h-auto rounded-lg",
          isSuperAdmin ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "grid-cols-2 sm:grid-cols-3",
        )}
        aria-label={t("pages.admin.sectionsAria")}
      >
        <NavLink
          to={`${ADMIN_BASE}/overview`}
          className={({ isActive }) =>
            cn(
              "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isActive ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-background/50",
            )
          }
        >
          <Sparkles className="h-4 w-4" />
          {t("pages.admin.tabOverview")}
        </NavLink>
        <NavLink
          to={`${ADMIN_BASE}/users`}
          className={({ isActive }) =>
            cn(
              "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isActive ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-background/50",
            )
          }
        >
          <Users className="h-4 w-4" />
          {t("pages.admin.tabUsers")}
        </NavLink>
        <NavLink
          to={`${ADMIN_BASE}/plans`}
          className={({ isActive }) =>
            cn(
              "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isActive ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-background/50",
            )
          }
        >
          <CreditCard className="h-4 w-4" />
          {t("pages.admin.tabPlans")}
        </NavLink>
        {isSuperAdmin && (
          <NavLink
            to={`${ADMIN_BASE}/brand`}
            className={({ isActive }) =>
              cn(
                "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-background/50",
              )
            }
          >
            <ImageIcon className="h-4 w-4" />
            {t("pages.admin.tabBrand")}
          </NavLink>
        )}
        {isSuperAdmin && (
          <NavLink
            to={`${ADMIN_BASE}/lessons`}
            className={({ isActive }) =>
              cn(
                "inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                isActive ? "bg-background shadow-sm text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-background/50",
              )
            }
          >
            <GraduationCap className="h-4 w-4" />
            {t("pages.admin.tabLessons")}
          </NavLink>
        )}
      </nav>

      <div className="space-y-6">
        {activeTab === "overview" ? (
        <div className="space-y-6 mt-6">
          {overviewLoading || !overview ? (
            <LoadingState message={t("pages.admin.loadingMetrics")} />
          ) : (
            <>
              {overview.hotmart_plan_map && !overview.hotmart_plan_map.map_configured ? (
                <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
                  <CalendarClock className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400 mt-0.5" />
                  <p className="text-foreground/90">
                    <strong>Hotmart plan map vazio.</strong> {overview.hotmart_plan_map.hint} Fallback:{" "}
                    <code className="text-xs">{overview.hotmart_plan_map.default_plan_type}</code>.
                  </p>
                </div>
              ) : overview.hotmart_plan_map?.map_configured ? (
                <div className="rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
                  Hotmart: {overview.hotmart_plan_map.map_entry_count} código(s) mapeado(s)
                  {overview.hotmart_plan_map.map_keys.length
                    ? ` — ${overview.hotmart_plan_map.map_keys.slice(0, 8).join(", ")}${
                        overview.hotmart_plan_map.map_keys.length > 8 ? "…" : ""
                      }`
                    : ""}
                  .
                </div>
              ) : null}

              {overview.subscriptions_expiring_14d > 0 && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm">
                  <CalendarClock className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-400 mt-0.5" />
                  <p className="text-foreground/90">
                    <strong>{overview.subscriptions_expiring_14d}</strong> assinatura(s) ativa(s) com data de fim nos próximos 14 dias.
                    Confirme em <span className="font-medium">Assinantes</span> (coluna &quot;Fim / expiração&quot; ou filtro &quot;Fim ≤7d&quot;).
                  </p>
                </div>
              )}

              {(overview.trials_expiring_7d ?? 0) > 0 && (
                <div className="flex items-start gap-3 rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm">
                  <Timer className="h-5 w-5 shrink-0 text-sky-800 dark:text-sky-300 mt-0.5" />
                  <p className="text-foreground/90">
                    <strong>{overview.trials_expiring_7d}</strong> teste(s) grátis ativo(s) com fim nos próximos 7 dias.
                    Use o filtro <span className="font-medium">Plano: teste grátis</span> e <span className="font-medium">Fim em ≤7 dias</span> em{" "}
                    <span className="font-medium">Assinantes</span>.
                  </p>
                </div>
              )}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  { icon: Users, label: "Utilizadores", value: overview.total_users, sub: "contas" },
                  { icon: CheckCircle, label: "Assinaturas ativas", value: overview.active_users, sub: "subscrições" },
                  { icon: FlaskConical, label: "Testes grátis ativos", value: overview.active_trials ?? 0, sub: "plano trial" },
                  { icon: Timer, label: "Trials a expirar (7d)", value: overview.trials_expiring_7d ?? 0, sub: "ativos" },
                  { icon: FileText, label: "Presells", value: overview.total_presells, sub: "páginas" },
                  { icon: BarChart3, label: "Eventos", value: overview.total_events, sub: "tracking" },
                  {
                    icon: MousePointerClick,
                    label: "Vendas aprovadas",
                    value: overview.total_conversions,
                    sub: "registadas nas presells",
                  },
                  { icon: TrendingUp, label: "A expirar (14d)", value: overview.subscriptions_expiring_14d, sub: "todas as ativas" },
                ].map((k) => (
                  <Card key={k.label} className="border-border/80 shadow-sm">
                    <CardContent className="p-4">
                      <div className="flex items-center gap-2 text-muted-foreground text-xs font-medium mb-1">
                        <k.icon className="h-3.5 w-3.5" />
                        {k.label}
                      </div>
                      <p className="text-2xl font-bold tabular-nums text-foreground">{k.value.toLocaleString()}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">{k.sub}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {isAdmin && (
                <Card className="border-border/80 border-violet-500/25 bg-violet-500/[0.06]">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      <Bell className="h-5 w-5 text-violet-600 dark:text-violet-400 shrink-0" />
                      Alertas no telemóvel quando há uma venda
                    </CardTitle>
                    <CardDescription>
                      {isSuperAdmin
                        ? "Isto é feito uma vez no servidor. Depois, cada assinante só precisa de tocar em Ativar no site — no telemóvel não há app nem definições do sistema a configurar."
                        : "A parte inicial é feita por quem gere o servidor (super administrador). Depois o assinante usa só o menu Integrações no site; no telemóvel não instala nada nem configura o aparelho."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground space-y-3">
                    {isSuperAdmin ? (
                      <>
                        <p className="text-foreground/90">
                          Como <strong className="font-medium text-foreground">super administrador</strong>, o que precisa de saber
                          é: o sistema precisa de duas &quot;chaves&quot; guardadas no sítio onde corre a API (Railway ou similar),
                          igual a quando se colocam outras palavras-passe de serviço. Sem isso, o botão nas Integrações não consegue
                          enviar notificações — com isso, funciona para toda a plataforma.
                        </p>
                        <ol className="list-decimal pl-5 space-y-2.5 marker:text-foreground/70 text-foreground/85">
                          <li>
                            <strong className="font-medium text-foreground">Atualizar a base de dados</strong> no próximo arranque
                            da API (o mesmo processo que já usam quando há alterações à base — deploy normal).
                          </li>
                          <li>
                            <strong className="font-medium text-foreground">Obter o par de chaves</strong> — a equipa técnica gera
                            dois textos longos (público e privado). O privado é secreto, como uma palavra-passe.
                          </li>
                          <li>
                            <strong className="font-medium text-foreground">Colar no painel do servidor</strong> da API, nas
                            variáveis com nomes que a documentação do projecto indica (chaves público/privado e um e-mail de
                            contacto em formato mailto).
                          </li>
                          <li>
                            <strong className="font-medium text-foreground">Publicar de novo</strong> a API e confirmar que está
                            tudo a correr sem avisos sobre estas chaves em falta.
                          </li>
                          <li>
                            <strong className="font-medium text-foreground">Assinantes</strong>: em{" "}
                            <span className="font-medium text-foreground">Tracking → Integrações</span> tocam em Ativar no
                            browser (telefone ou PC). Não precisam de instalar app nem de ir às definições do telemóvel — só ao
                            site.
                          </li>
                        </ol>
                        <div className="rounded-lg border border-border/60 bg-background/60 px-3 py-2.5 space-y-2 text-xs leading-relaxed">
                          <p>
                            <strong className="text-foreground/90">Privacidade entre contas:</strong> cada utilizador só recebe
                            alertas das suas próprias vendas. Uma conta nunca vê notificações de outra.
                          </p>
                          <p>
                            <strong className="text-foreground/90">Cuidado:</strong> não partilhe a chave privada nem a coloque no
                            site visível ao público. O site em produção deve abrir em HTTPS (cadeado no browser).
                          </p>
                          <p className="text-muted-foreground/90 pt-1 border-t border-border/50">
                            <span className="font-medium text-foreground/80">Detalhe para quem usa terminal:</span> gerar chaves com{" "}
                            <code className="rounded bg-muted px-1 py-0.5 text-[11px]">npx web-push generate-vapid-keys</code> e
                            copiar para as variáveis de ambiente da API (nomes no ficheiro{" "}
                            <code className="rounded bg-muted px-1 py-0.5 text-[11px]">.env.example</code> do backend).
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-2.5 text-foreground/85">
                        <p>
                          <strong className="font-medium text-foreground">O que é isto?</strong> Permite que um afiliado receba um
                          aviso no telemóvel ou no computador quando regista uma venda, sem abrir o Telegram.
                        </p>
                        <p>
                          <strong className="font-medium text-foreground">O seu papel:</strong> não precisa de configurar nada técnico
                          aqui. Quem trata do servidor (super administrador ou alguém da infra) faz a configuração inicial uma vez.
                        </p>
                        <p>
                          <strong className="font-medium text-foreground">Depois:</strong> cada assinante entra no site,{" "}
                          <span className="font-medium text-foreground">Tracking → Integrações</span>, e toca em Ativar. No
                          telemóvel não configura o aparelho — só o browser quando pedir permissão.
                        </p>
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              <div className="grid gap-6 lg:grid-cols-2">
                <Card className="border-border/80">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Novos registos (30 dias)</CardTitle>
                    <CardDescription>Contas criadas por dia na plataforma</CardDescription>
                  </CardHeader>
                  <CardContent className="h-64 pt-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartSignups} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="admReg" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={28} />
                        <Tooltip
                          contentStyle={{
                            borderRadius: "8px",
                            border: "1px solid hsl(var(--border))",
                            background: "hsl(var(--card))",
                          }}
                        />
                        <Area type="monotone" dataKey="registos" stroke="hsl(var(--primary))" fill="url(#admReg)" strokeWidth={2} name="Registos" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                <Card className="border-border/80">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">Vendas aprovadas (30 dias)</CardTitle>
                    <CardDescription>Eventos de conversão nas presells, por dia</CardDescription>
                  </CardHeader>
                  <CardContent className="h-64 pt-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartLeads} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="admLead" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="hsl(142 76% 36%)" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="hsl(142 76% 36%)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
                        <XAxis dataKey="label" tick={{ fontSize: 10 }} interval="preserveStartEnd" />
                        <YAxis allowDecimals={false} tick={{ fontSize: 10 }} width={28} />
                        <Tooltip
                          contentStyle={{
                            borderRadius: "8px",
                            border: "1px solid hsl(var(--border))",
                            background: "hsl(var(--card))",
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="conversoes"
                          stroke="hsl(142 76% 36%)"
                          fill="url(#admLead)"
                          strokeWidth={2}
                          name="Conversões"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </div>
        ) : null}

        {activeTab === "users" ? (
        <div className="space-y-4 mt-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end">
            <div className="relative w-full max-w-md flex-1 min-w-[200px]">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Pesquisar por e-mail ou nome…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10"
              />
            </div>
            <Select
              value={userPlanFilter}
              onValueChange={(v) => setUserPlanFilter(v as typeof userPlanFilter)}
            >
              <SelectTrigger className="w-full sm:w-[200px] h-9 text-xs" aria-label="Filtrar por plano">
                <SelectValue placeholder="Plano" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  Plano: todos
                </SelectItem>
                <SelectItem value="free_trial" className="text-xs">
                  Plano: teste grátis
                </SelectItem>
                <SelectItem value="other_plan" className="text-xs">
                  Plano: outros
                </SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={userStatusFilter}
              onValueChange={(v) => setUserStatusFilter(v as typeof userStatusFilter)}
            >
              <SelectTrigger className="w-full sm:w-[200px] h-9 text-xs" aria-label="Filtrar por estado da subscrição">
                <SelectValue placeholder="Estado" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  Estado: todos
                </SelectItem>
                <SelectItem value="active" className="text-xs">
                  Estado: ativa
                </SelectItem>
                <SelectItem value="suspended" className="text-xs">
                  Estado: suspensa
                </SelectItem>
                <SelectItem value="other" className="text-xs">
                  Estado: outro (cancel./expir./—)
                </SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={userExpiringFilter}
              onValueChange={(v) => setUserExpiringFilter(v as typeof userExpiringFilter)}
            >
              <SelectTrigger className="w-full sm:w-[200px] h-9 text-xs" aria-label="Filtrar por data de fim">
                <SelectValue placeholder="Expiração" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="text-xs">
                  Fim: qualquer
                </SelectItem>
                <SelectItem value="7d" className="text-xs">
                  Fim em ≤7 dias (ativos)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-xs text-muted-foreground">
            Mostrando {filtered.length} de {users.length} utilizador(es) com os filtros atuais.
          </p>

          <div className="rounded-xl border border-border bg-card overflow-x-auto shadow-sm">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Utilizador</TableHead>
                  <TableHead>Função</TableHead>
                  <TableHead>Plano</TableHead>
                  <TableHead>Estado</TableHead>
                  <TableHead className="whitespace-nowrap">Início assin.</TableHead>
                  <TableHead className="whitespace-nowrap">Fim / expiração</TableHead>
                  <TableHead className="text-right">Presells</TableHead>
                  <TableHead className="text-right">Eventos</TableHead>
                  <TableHead className="text-right" title="Vendas aprovadas (postback)">
                    Vendas
                  </TableHead>
                  <TableHead className="whitespace-nowrap">Alterar plano</TableHead>
                  <TableHead className="w-12 text-center">Datas</TableHead>
                  <TableHead className="w-12 text-center" title="Redefinir senha">
                    Senha
                  </TableHead>
                  <TableHead className="w-[52px]" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((u) => {
                  const rb = roleBadge(u.role, t);
                  const ends = u.sub_ends_at ? new Date(u.sub_ends_at) : null;
                  const expired =
                    u.ends_at_passed === true || (u.ends_at_passed === undefined && Boolean(ends && ends < new Date()));
                  return (
                    <TableRow key={u.user_id}>
                      <TableCell>
                        <div>
                          <p className="font-medium text-foreground">{u.full_name || "—"}</p>
                          <p className="text-xs text-muted-foreground">{u.email}</p>
                          <p className="text-[10px] text-muted-foreground mt-0.5">
                            Conta: {new Date(u.created_at).toLocaleDateString("pt-BR")}
                          </p>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge className={cn("font-normal", rb.className)} variant={rb.className ? "default" : "secondary"}>
                          {rb.label}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={u.plan_type === "free_trial" ? "secondary" : "default"}>{u.plan_name || "—"}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant={u.sub_status === "active" ? "default" : "destructive"}>{u.sub_status || "—"}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {u.sub_starts_at ? new Date(u.sub_starts_at).toLocaleDateString("pt-BR") : "—"}
                      </TableCell>
                      <TableCell className="text-xs whitespace-nowrap">
                        {!u.sub_ends_at ? (
                          <span className="text-muted-foreground">Sem data fim</span>
                        ) : (
                          <span className={cn(expired && "text-destructive font-medium")}>
                            {ends!.toLocaleDateString("pt-BR")}
                            {expired ? " · expirado" : ""}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{u.pages_count}</TableCell>
                      <TableCell className="text-right tabular-nums">{u.events_count.toLocaleString()}</TableCell>
                      <TableCell className="text-right tabular-nums">{u.conversions_count?.toLocaleString() ?? "0"}</TableCell>
                      <TableCell>
                        <Select
                          value={u.plan_type ?? ""}
                          onValueChange={(planType) => updatePlanMutation.mutate({ userId: u.user_id, planType })}
                          disabled={updatePlanMutation.isPending}
                        >
                          <SelectTrigger className="w-[150px] h-9 text-xs">
                            <SelectValue placeholder="Plano" />
                          </SelectTrigger>
                          <SelectContent>
                            {plans.map((p) => (
                              <SelectItem key={p.id} value={p.type} className="text-xs">
                                {p.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          title="Editar datas da assinatura"
                          onClick={() => setSubscriptionUser(u)}
                        >
                          <Calendar className="h-4 w-4" />
                        </Button>
                      </TableCell>
                      <TableCell className="text-center">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          className="h-8 w-8"
                          title={
                            canAdminResetPassword(u)
                              ? "Redefinir senha do utilizador"
                              : "Apenas o super administrador pode alterar esta senha"
                          }
                          disabled={!canAdminResetPassword(u)}
                          onClick={() => setPasswordUser(u)}
                        >
                          <KeyRound className="h-4 w-4" />
                        </Button>
                      </TableCell>
                      <TableCell>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8"
                          disabled={suspendMutation.isPending}
                          onClick={() => suspendMutation.mutate({ userId: u.user_id, isSuspended: u.sub_status === "suspended" })}
                          title={u.sub_status === "suspended" ? "Reativar" : "Suspender"}
                        >
                          {u.sub_status === "suspended" ? (
                            <CheckCircle className="h-4 w-4 text-primary" />
                          ) : (
                            <Ban className="h-4 w-4 text-destructive" />
                          )}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {filtered.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={13} className="text-center text-muted-foreground py-10">
                      Nenhum utilizador encontrado
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </div>
        ) : null}

        {activeTab === "plans" ? (
        <div className="space-y-4 mt-6">
          {isSuperAdmin ? (
            <>
              {(() => {
                const extras = coerceLandingExtras(plansLandingForEditors?.landing_extras);
                const builderOn = extras.builder_enabled === true && Boolean(extras.page_document);
                return (
                  <Card className="border-border/80 overflow-hidden">
                    <CardHeader className="pb-3">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="space-y-1.5">
                          <CardTitle className="flex items-center gap-2 text-lg">
                            <LayoutTemplate className="h-5 w-5 text-primary" />
                            Página de vendas
                          </CardTitle>
                          <CardDescription className="max-w-2xl leading-relaxed">
                            <strong>Visual:</strong> Abrir editor → <strong>Temas</strong> →{" "}
                            <strong>Publicar</strong> (activa /planos no modo visual).{" "}
                            <strong>Clássico:</strong> secções abaixo — ao Guardar, escolha se /planos
                            usa visual ou clássico (interruptor no editor clássico). Os preços dos
                            cartões alimentam o widget «Planos (vivos)».
                          </CardDescription>
                          {builderOn ? (
                            <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                              Modo visual activo em /planos. O clássico pode guardar SEO/nav sem apagar
                              o documento — desactive o interruptor lá para voltar o site ao clássico.
                            </p>
                          ) : (
                            <p className="text-xs text-muted-foreground">
                              Modo clássico em /planos. Publique no visual para activar temas, ou edite
                              e Guarde nas secções clássicas abaixo.
                            </p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2 shrink-0">
                          <Button asChild className="gap-1.5">
                            <NavLink to="/admin/sales-page-builder">
                              <LayoutTemplate className="h-4 w-4" />
                              Abrir editor visual
                            </NavLink>
                          </Button>
                          <Button variant="outline" size="default" className="gap-1.5" asChild>
                            <a href="/" target="_blank" rel="noreferrer">
                              <ExternalLink className="h-4 w-4" />
                              Ver página
                            </a>
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                  </Card>
                );
              })()}

              <div className="rounded-lg border border-border/60 bg-muted/20 px-4 py-3">
                <p className="text-sm font-medium text-foreground">Preços e limites dos planos</p>
                <p className="mt-1 text-xs text-muted-foreground max-w-2xl leading-relaxed">
                  Ajuste valores e quotas em tempo real. Aplicam-se a novas faturações e à verificação de limites dos
                  utilizadores. Estes cartões alimentam o widget «Planos (vivos)» no editor visual.
                </p>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                {plans.map((p) => (
                  <PlanEditorCard
                    key={p.id}
                    plan={p}
                    onSaved={invalidateAdmin}
                    priceLabels={plansLandingForEditors?.plan_display_labels}
                  />
                ))}
              </div>
              {plans.length === 0 && (
                <p className="text-center text-muted-foreground py-8">Sem planos na base de dados</p>
              )}

              <Collapsible defaultOpen={false} className="rounded-lg border border-border/60">
                <CollapsibleTrigger className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-medium hover:bg-muted/40">
                  <span>Editor clássico (SEO, nav, tema e secções antigas)</span>
                  <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                </CollapsibleTrigger>
                <CollapsibleContent className="border-t border-border/60 px-2 pb-4 pt-2 sm:px-4">
                  <p className="mb-3 text-xs text-muted-foreground leading-relaxed">
                    Use só se precisar de campos legados (hero tipado, FAQ fixa, site chrome). Preferimos o editor
                    visual acima para layout e conteúdo.
                  </p>
                  <PlansLandingEditor onInvalidateAdmin={invalidateAdmin} />
                </CollapsibleContent>
              </Collapsible>
            </>
          ) : (
            <Card className="border-border/80">
              <CardHeader>
                <CardTitle className="text-lg">Tipos de plano</CardTitle>
                <CardDescription>Consulta apenas. A edição de preços é reservada ao super administrador.</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Nome</TableHead>
                      <TableHead>Tipo (interno)</TableHead>
                      <TableHead className="text-right">Preço</TableHead>
                      <TableHead className="text-right">Max presells</TableHead>
                      <TableHead className="text-right">Max cliques/mês</TableHead>
                      <TableHead className="text-right">Domínios</TableHead>
                      <TableHead className="text-right">IA / mês</TableHead>
                      <TableHead>Branding</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {plans.map((p) => (
                      <TableRow key={p.id}>
                        <TableCell className="font-medium">{p.name}</TableCell>
                        <TableCell>
                          <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{p.type}</code>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{formatMoneyCents(p.price_cents, dateLocale)}</TableCell>
                        <TableCell className="text-right">{p.max_presell_pages ?? "—"}</TableCell>
                        <TableCell className="text-right">{p.max_clicks_per_month?.toLocaleString() ?? "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{p.max_custom_domains}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          {p.max_presell_ai_generations ?? "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant={p.has_branding ? "secondary" : "outline"}>{p.has_branding ? "Sim" : "Não"}</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                    {plans.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center text-muted-foreground py-8">
                          Sem planos na base de dados
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>
        ) : null}

        {activeTab === "brand" && isSuperAdmin ? (
          <div className="space-y-4 mt-6">
            <Card className="border-primary/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <Bell className="h-5 w-5 text-primary" />
                  Contactos de suporte
                </CardTitle>
                <CardDescription>
                  Email e WhatsApp oficiais (Ajuda, Conta, páginas legais). Sem valores inventados — o que guardar aqui é o que a app mostra.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 max-w-xl">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground" htmlFor="admin-support-email">
                    Email
                  </label>
                  <Input
                    id="admin-support-email"
                    type="email"
                    autoComplete="off"
                    placeholder="ex.: dclickoraoficial@gmail.com"
                    value={supportEmailDraft}
                    onChange={(e) => setSupportEmailDraft(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-foreground" htmlFor="admin-support-phone">
                    Telefone / WhatsApp
                  </label>
                  <Input
                    id="admin-support-phone"
                    type="tel"
                    autoComplete="off"
                    placeholder="ex.: +244 926 510 294"
                    value={supportPhoneDraft}
                    onChange={(e) => setSupportPhoneDraft(e.target.value)}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Use o formato internacional. O botão WhatsApp é gerado automaticamente.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={saveSupportContactsMutation.isPending}
                  onClick={() => saveSupportContactsMutation.mutate()}
                >
                  {saveSupportContactsMutation.isPending ? "A guardar…" : "Guardar contactos"}
                </Button>
              </CardContent>
            </Card>

            <Card className="border-primary/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <ImageIcon className="h-5 w-5 text-primary" />
                  Favicon e marca
                </CardTitle>
                <CardDescription>
                  Ícone do separador do browser (PNG, ICO, SVG ou WebP, até 512 KB). Visível para todos os visitantes nas presells públicas.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  {brandingMeta?.has_favicon ? (
                    <img
                      src={brandingService.faviconHref(brandingMeta.updated_at)}
                      alt=""
                      className="h-12 w-12 rounded-md border border-border object-contain bg-muted/30"
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-md border border-dashed border-muted-foreground/40 text-xs text-muted-foreground">
                      —
                    </div>
                  )}
                  <div className="text-sm text-muted-foreground">
                    {brandingMeta?.has_favicon ? (
                      <span>
                        Favicon ativo
                        {brandingMeta.updated_at && (
                          <span className="block text-xs opacity-80">
                            Atualizado {new Date(brandingMeta.updated_at).toLocaleString("pt-BR")}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span>A usar o favicon predefinido do site.</span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".ico,.png,.svg,.webp,image/png,image/x-icon,image/vnd.microsoft.icon,image/svg+xml,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) uploadFaviconMutation.mutate(f);
                      e.target.value = "";
                    }}
                  />
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    className="gap-2"
                    disabled={uploadFaviconMutation.isPending}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <Upload className="h-4 w-4" />
                    Importar favicon
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-2 text-destructive hover:text-destructive"
                    disabled={!brandingMeta?.has_favicon || clearFaviconMutation.isPending}
                    onClick={() => clearFaviconMutation.mutate()}
                  >
                    <Trash2 className="h-4 w-4" />
                    Remover
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        ) : null}
        {activeTab === "lessons" && isSuperAdmin ? <AdminLessonsPanel /> : null}
      </div>
    </div>
  );
}
