import { useEffect, useMemo, useRef, useState } from "react";
import { CookieBannerStylePicker } from "@/components/presell/CookieBannerStylePicker";
import { PresellPageStylePicker } from "@/components/presell/PresellPageStylePicker";
import { PresellTier1CtaPicker } from "@/components/presell/PresellTier1CtaPicker";
import { PresellMirrorHealthBanner } from "@/components/presell/PresellMirrorHealthBanner";
import { PresellSingleKpiStrip } from "@/components/presell/PresellSingleKpiStrip";
import { PresellMarketPackCloneBar } from "@/components/presell/PresellMarketPackCloneBar";
import {
  DEFAULT_PRESELL_PAGE_STYLE,
  getPresellPageStyle,
  resolvePresellPageStyleId,
  type PresellPageStyleId,
} from "@/lib/presellPageStyles";
import { isCookieRedirectToOfferEnabled } from "@/components/presell/PresellTypeControls";
import {
  DEFAULT_PRESELL_COOKIE_STYLE,
  resolvePresellCookieStyleId,
  type PresellCookieStyleId,
} from "@/lib/presellCookieBannerStyles";
import { Link, useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  FileText,
  Eye,
  Save,
  Plus,
  Copy,
  Check,
  Trash2,
  Settings,
  Code2,
  Download,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  Megaphone,
  MoreHorizontal,
  Pencil,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PRESELL_CREATION_LANGUAGES, normalizePresellLocale } from "@/lib/presellUiStrings";
import { presellLanguageFromImport } from "@/lib/presellCampaignLanguage";
import { cleanImportedSalesPageUrl } from "@/lib/presellAffiliateHop";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { presellService } from "@/services/presellService";
import { offersService } from "@/services/offersService";
import { PresellDomainBindingsControl } from "@/components/presell/PresellDomainBindingsControl";
import { LoadingState } from "@/components/LoadingState";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { FieldError } from "@/components/FieldError";
import { PageHeader } from "@/components/PageHeader";
import { APP_PAGE_SHELL } from "@/lib/appPageLayout";
import { PRO_PAGE_SHELL, ProPageHeader } from "@/components/enterprise/ProShell";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { fill } from "@/i18n";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { presellAutoCreatorSchema, presellCreatorStep1Schema } from "@/lib/validations";
import {
  getApiBaseUrl,
  resolveTrackApiBaseForExport,
  resolveTrackApiBaseForPanelEmbed,
} from "@/lib/apiOrigin";
import {
  PresellPublishReadiness,
  buildPublishReadinessFromPresell,
  publishBlockedByReadiness,
  resolvePresellAffiliateLink,
} from "@/components/PresellPublishReadiness";
import { buildEliteQualityBar } from "@/lib/presellEliteQuality";
import { readBrandKitPro } from "@/lib/brandKitPro";
import { bakeMirrorOfferHrefsForPresell } from "@/lib/presellCtaBake";
import { sanitizeImportedPolicyUrls } from "@/lib/presellFooterPolicies";
import { bakeAndMaybePublishPresell } from "@/lib/publishPresellFlow";
import { defaultAffiliateDisclosureSetting } from "@/lib/presellPublicComplianceCopy";
import { tenantQueryKey } from "@/lib/tenantQueryKey";
import { userCanWritePresells } from "@/lib/workspaceCapabilities";
import {
  adsHostname,
  getPublicPresellFullUrl,
  PUBLIC_DOMAIN_REQUIRED_MESSAGE,
  isCustomDomainHttpsPendingForPresell,
  getPublicPresellOriginForPresell,
  isMainPlatformPresellOrigin,
  isPresellUuidParam,
  listVerifiedHostingDomains,
  ownerPresellPreviewPath,
  resolveDefaultCustomDomainIdForAccount,
  resolvePublicPresellPath,
} from "@/lib/publicPresellOrigin";
import { buildPresellStandaloneHtml } from "@/lib/presellExportHtml";
import { useCustomDomains } from "@/hooks/useCustomDomains";
import {
  resolveManualPresellVideoUrl,
  resolveVideoEmbedSrc,
} from "@/lib/youtubeEmbed";
import { buildClickoraEmbedScriptHtml } from "@/lib/clickoraEmbedScript";
import { mergeClickoraTrackingIntoHeader } from "@/lib/presellTrackingMerge";
import { parsePresellBuilderPageDocument } from "@/lib/presellBuilderContent";
import { userCanAccessDpilotAds } from "@/lib/dpilotAccess";
import { dpilotAdsHandoffHref } from "@/lib/dpilotPresellHandoff";
import {
  buildGoogleAdsPresellUrlParts,
  presellAdsCampaignName,
} from "@/lib/googleAdsPresellUrl";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Presell } from "@/types/api";
import {
  DEFAULT_PRESELL_CONFIG_SETTINGS,
  hydratePresellConfigSettings,
  type PresellConfigSettings,
} from "@/lib/presellConfigDefaults";
import {
  CONSENT_MARKET_COUNTRY_OPTIONS,
  needsExplicitMarketCountry,
} from "@/lib/consentMarketPolicy";
import { PresellAdvancedTrackingCollapsible } from "@/components/presell/PresellAdvancedTrackingCollapsible";
import { MirrorHtmlEditor } from "@/components/presell/MirrorHtmlEditor";
import type { MirrorHtmlVisualPreviewHandle } from "@/components/presell/MirrorHtmlVisualPreview";
import { PresellTrackingHealthPanel } from "@/components/presell/PresellTrackingHealthPanel";
import { PresellAdsCompliancePanel } from "@/components/presell/PresellAdsCompliancePanel";
import {
  PresellRastreamentoScriptCard,
  PresellCliquesPorPaisCard,
  usePresellAnalyticsDashboardQuery,
} from "@/components/presell/PresellScriptAnalyticsPanel";
import { PresellTypeCombobox } from "@/components/presell/PresellTypeCombobox";
import {
  IMPORT_PRESENTATION_OPTIONS,
  essentialsFieldsFromImport,
  resolveImportPresentationFromContent,
  type PresellImportPresentation,
} from "@/lib/presellImportPresentation";
import {
  PRESELL_NICHE_OPTIONS,
  applyImportedPolicyToSettings,
  presellTypeForNichePresentation,
  type PresellGenerationNiche,
} from "@/lib/presellGenerationNiche";
import {
  OFFER_MARKET_OPTIONS,
  normalizeOfferMarket,
  readOfferMarketFromContent,
  type OfferMarketCode,
} from "@/lib/offerMarket";
import { getPresellTypeLabel, getPresellTypeOption } from "@/lib/presellTypeOptions";
import { rangeLast30Days } from "@/lib/dateRangePresets";
import {
  PRESELL_DASH_ANALYTICS_TAB_PARAM,
  parsePresellDashAnalyticsTab,
  type PresellDashAnalyticsTab,
} from "@/lib/presellDashboardAnalyticsTab";

type PresellSettings = PresellConfigSettings;

function sanitizeSlug(raw: string): string {
  const s = raw
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_-]/g, "");
  return s || "pagina";
}

function toastErrorFromCatch(err: unknown, fallback: string) {
  const msg = err instanceof Error ? err.message.trim() : "";
  toast.error(msg || fallback);
}

export default function PresellDashboard() {
  const navigate = useNavigate();
  const { user, isAdmin, isSuperAdmin } = useAuth();
  const canAdvertiseDpilot = userCanAccessDpilotAds(user, isSuperAdmin);
  const { t, m } = useAppLocale();
  const presellOfferMsg = m.pages.continuity.presellOffer;
  const [offerDetached, setOfferDetached] = useState(false);
  const queryClient = useQueryClient();
  /** Isola cache React Query por conta (evita mostrar dados da sessão anterior). */
  const tenantKey = tenantQueryKey(user);
  const canWritePresells = userCanWritePresells(user);
  const [showCreator, setShowCreator] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingPage, setEditingPage] = useState<Presell | null>(null);
  /**
   * Domínio público carregado do servidor ao abrir o editor. O save só envia `custom_domain_id`
   * se o utilizador o alterou nesta sessão — evita reverter um failover/troca feito pelo monitor
   * ou noutro separador enquanto o editor estava aberto.
   */
  const loadedCustomDomainIdRef = useRef<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  /** A carregar HTML (copiar fragmento para widget ou descarregar .html completo). */
  const [htmlExportBusyId, setHtmlExportBusyId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [isSavingPage, setIsSavingPage] = useState(false);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  /** Assistente em 3 passos (criação; edição reutiliza o mesmo layout). */
  const [creatorStep, setCreatorStep] = useState(1);

  const location = useLocation();
  const [, setSearchParams] = useSearchParams();
  const dashRangePreset = useMemo(() => rangeLast30Days(), []);
  const [dashFrom, setDashFrom] = useState(dashRangePreset.from);
  const [dashTo, setDashTo] = useState(dashRangePreset.to);
  const presellAnalyticsQuery = usePresellAnalyticsDashboardQuery(tenantKey, dashFrom, dashTo);
  const analyticsPeriodLabel = presellAnalyticsQuery.data?.period
    ? `${new Date(presellAnalyticsQuery.data.period.from + "T12:00:00").toLocaleDateString("pt-BR")} — ${new Date(presellAnalyticsQuery.data.period.to + "T12:00:00").toLocaleDateString("pt-BR")}`
    : null;

  const abaInUrl = parsePresellDashAnalyticsTab(location.search);
  const isMetricsView = abaInUrl !== null;

  /** Migra bookmarks antigos (#rastreamento-script / #cliques-pais) para ?aba=. */
  useEffect(() => {
    const raw = (location.hash || "").replace(/^#/, "");
    if (raw !== "rastreamento-script" && raw !== "cliques-pais") return;
    const search =
      raw === "rastreamento-script"
        ? `?${PRESELL_DASH_ANALYTICS_TAB_PARAM}=rastreamento`
        : `?${PRESELL_DASH_ANALYTICS_TAB_PARAM}=pais`;
    navigate({ pathname: "/presells", search, hash: "" }, { replace: true });
  }, [location.hash, navigate]);

  const onAnalyticsTabChange = (v: PresellDashAnalyticsTab) => {
    setSearchParams({ [PRESELL_DASH_ANALYTICS_TAB_PARAM]: v }, { replace: true });
  };

  const { data: customDomains = [] } = useCustomDomains({ enabled: !!tenantKey });

  const verifiedHostingDomains = listVerifiedHostingDomains(customDomains);
  const hasVerifiedCustomDomain = verifiedHostingDomains.length > 0;

  /** Mesmo padrão do Tracking → dashboard: script async no &lt;head&gt; da presell. */
  const trackingEmbedScript = useMemo(() => {
    const uid = user?.id;
    if (!uid) return "";
    const publicUrl =
      editingId != null
        ? getPublicPresellFullUrl(customDomains, editingPage?.custom_domain_id ?? null, {
            id: editingId,
          })
        : null;
    const apiBase = resolveTrackApiBaseForPanelEmbed(customDomains, publicUrl);
    return buildClickoraEmbedScriptHtml({
      apiBase,
      userId: uid,
      ...(editingId ? { presellId: editingId } : {}),
    });
  }, [user?.id, customDomains, editingId, editingPage?.custom_domain_id]);

  /**
   * Nova presell: junta o script Clickora ao head ao abrir o formulário.
   * Edição: actualiza o embed Clickora quando o domínio de tracking muda (preserva outro código no head).
   */
  useEffect(() => {
    if (!showCreator || !trackingEmbedScript) return;
    setConfigSettings((prev) => {
      const header = String(prev.headerCode ?? "");
      const next = mergeClickoraTrackingIntoHeader(header, trackingEmbedScript);
      if (next === header) return prev;
      return { ...prev, headerCode: next };
    });
  }, [showCreator, trackingEmbedScript]);

  const { data: pages = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["presells", tenantKey],
    queryFn: async () => {
      const { data, error } = await presellService.getAll();
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: !!tenantKey,
  });

  const { data: savedOffers = [] } = useQuery({
    queryKey: ["offers", tenantKey],
    queryFn: async () => {
      const { data, error } = await offersService.list();
      if (error) return [];
      return data ?? [];
    },
    enabled: !!tenantKey,
    staleTime: 30_000,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await presellService.delete(id);
      if (res.error) throw new Error(res.error);
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["presells"] });
      toast.success(t("pages.presells.toastRemoved"));
    },
    onError: () => toast.error(t("pages.presells.toastRemoveError")),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: Presell["status"] }) => {
      const { data, error } = await presellService.toggleStatus(id, status);
      if (error) throw new Error(error);
      const blocked = data as { compliance_blocked?: boolean; message?: string; compliance?: { error?: string } } | null;
      if (blocked?.compliance_blocked) {
        throw new Error(
          blocked.compliance?.error ||
            blocked.message ||
            t("pages.presells.toastPublishBlocked"),
        );
      }
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["presells"] });
      toast.success(t("pages.presells.toastStatusUpdated"));
    },
    onError: (e: Error) => {
      toast.error(e.message || t("pages.presells.toastStatusError"));
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: Partial<Presell>) => {
      const wantPublished = data.status === "published";
      const { data: created, error } = await presellService.create({
        ...data,
        status: "draft",
      });
      if (error) throw new Error(error);
      if (!created?.id) return created;
      const content = { ...((created.content || data.content || {}) as Record<string, unknown>) };
      const affiliate = String(content.affiliateLink ?? "").trim();
      const publicUrl = getPublicPresellFullUrl(customDomains, created.custom_domain_id, created);
      const pub = await bakeAndMaybePublishPresell({
        page: created,
        content,
        affiliateLink: affiliate,
        wantPublished,
        publicUrl,
        trackApiBase: resolveTrackApiBaseForExport(customDomains, publicUrl),
        customDomainHttpsPending: isCustomDomainHttpsPendingForPresell(
          customDomains,
          created.custom_domain_id,
        ),
      });
      if (pub.block && wantPublished) {
        toast.warning(
          fill(t("pages.presells.toastDraftBlocked"), {
            label: pub.block.label,
            hint: pub.block.hint || "",
          }).trim(),
        );
      } else if (wantPublished && pub.complianceBlocked) {
        toast.warning(t("pages.presells.toastDraftCompliance"), {
          duration: 8000,
        });
      }
      return pub.page;
    },
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["presells"] });
      setShowCreator(false);
      resetForm();
      if (created?.id) {
        navigate("/campanhas");
        toast.success(t("pages.presells.toastCreatedContinue"), { duration: 8000 });
      } else {
        toast.success(t("pages.presells.toastCreatedAuto"));
      }
    },
    onError: (e: Error) => {
      toast.error(e.message || t("pages.presells.toastSaveError"));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<Presell> }) => {
      const { data: updated, error } = await presellService.update(id, data);
      if (error) throw new Error(error);
      return updated;
    },
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["presells"] });
      setShowCreator(false);
      setEditingId(null);
      setEditingPage(null);
      resetForm();
      const blocked = Boolean(
        updated &&
          typeof updated === "object" &&
          (updated as { compliance_blocked?: boolean }).compliance_blocked,
      );
      if (blocked) {
        // A auditoria síncrona pode ter pausado a página — o toast segue o estado devolvido pelo servidor.
        const paused = (updated as { status?: string }).status === "paused";
        toast.warning(
          t(paused ? "pages.presells.toastUpdatedPausedCompliance" : "pages.presells.toastUpdatedWarnings"),
          { duration: 9000 },
        );
      } else {
        toast.success(t("pages.presells.toastUpdated"));
      }
    },
    onError: (e: Error) => {
      queryClient.invalidateQueries({ queryKey: ["presells"] });
      const msg = (e.message || "").trim();
      const pausedHint = /pausad/i.test(msg) ? t("pages.presells.toastPausedRetry") : "";
      toast.error(`${msg || t("pages.presells.toastSaveError")}${pausedHint}`.trim(), {
        duration: 10000,
      });
    },
  });

  const duplicateMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await presellService.duplicate(id);
      if (res.error) throw new Error(res.error);
      return res;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["presells"] });
      toast.success(t("pages.presells.toastDuplicated"));
    },
    onError: () => toast.error(t("pages.presells.toastDuplicateError")),
  });

  const [formData, setFormData] = useState({
    pageName: "",
    pageSlug: "",
    presellType: "cookies",
    generationNiche: "black" as PresellGenerationNiche,
    language: "pt-BR",
    offerMarket: "" as "" | OfferMarketCode,
    /** URL da página de vendas que o servidor importa (clone do conteúdo). */
    productLink: "",
    /** Hoplink da rede — destino do botão (obrigatório para atribuição no marketplace). */
    affiliateLink: "",
    /** Vazio = domínio padrão da conta; UUID = domínio verificado específico. */
    customDomainId: "",
    /** Oferta associada (entidade Offer); vazio = manual/legado. */
    offerId: "",
    importPresentation: "essentials" as PresellImportPresentation,
    /** CTA bridge — vazio = auto Tier-1 por idioma/estilo. */
    ctaText: "",
  });
  const [mirrorMobilePreview, setMirrorMobilePreview] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  /** Quando false, o slug segue o «Nome da página»; ao editar o slug à mão, passa a true (edição/alteração manual). */
  const [slugTouchedByUser, setSlugTouchedByUser] = useState(false);
  const [advancedSettingsOpen, setAdvancedSettingsOpen] = useState(false);

  const presellUrlPreview = useMemo(() => {
    const origin = getPublicPresellOriginForPresell(customDomains, formData.customDomainId || null).replace(
      /\/+$/,
      "",
    );
    const slugPart = sanitizeSlug(formData.pageSlug || formData.pageName);
    const emptyBoth = !formData.pageSlug.trim() && !formData.pageName.trim();
    const pageId = editingId || "00000000-0000-4000-8000-000000000000";
    const path = resolvePublicPresellPath(
      {
        id: pageId,
        slug: emptyBoth ? null : slugPart,
        type: formData.presellType || editingPage?.type,
      },
      origin,
    );
    /** Sem domínio para publicar: não há URL pública (nunca o domínio principal). */
    const fullUrl = origin ? `${origin}${path}` : "";
    const onCustom = !isMainPlatformPresellOrigin(origin);
    const canBare = onCustom && !emptyBoth && slugPart && !isPresellUuidParam(slugPart);
    let prefix: string;
    if (canBare) {
      prefix = `${origin}/`;
    } else if (path.startsWith("/l/")) {
      prefix = `${origin}/l/`;
    } else {
      prefix = `${origin}/p/`;
    }
    const pathLabel = emptyBoth
      ? "…"
      : canBare
        ? slugPart
        : (path.split("/")[2] || slugPart || "…");
    return {
      origin,
      prefix,
      slugPart,
      pathLabel,
      fullUrl,
    };
  }, [
    customDomains,
    editingId,
    editingPage?.type,
    formData.customDomainId,
    formData.pageSlug,
    formData.pageName,
    formData.presellType,
  ]);

  const [typeOptions, setTypeOptions] = useState({
    cookiePolicyUrl: "",
    /** Tipo cookies: Aceitar → oferta rastreada (opt-in; por defeito desligado). */
    cookieRedirectToOffer: false,
    /** Tipo cookies: predefinição visual do banner (settings.cookieBannerStyle). */
    cookieBannerStyle: DEFAULT_PRESELL_COOKIE_STYLE as PresellCookieStyleId,
    minAge: "18",
    /** Só VSL: se o import não achar vídeo, colar link do YouTube (watch ou youtu.be). */
    manualYoutubeUrl: "",
  });

  const [configSettings, setConfigSettings] = useState(() => ({ ...DEFAULT_PRESELL_CONFIG_SETTINGS }));
  /** Rascunho do HTML espelhado ao editar (sincroniza com `content.importMirrorSrcDoc`). */
  const [mirrorHtmlDraft, setMirrorHtmlDraft] = useState("");
  const mirrorVisualPreviewRef = useRef<MirrorHtmlVisualPreviewHandle | null>(null);
  const [mirrorReimportBusy, setMirrorReimportBusy] = useState(false);

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (formErrors[field]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[field];
        return next;
      });
    }
  };

  const effectiveAffiliateLink = useMemo(
    () => formData.affiliateLink.trim(),
    [formData.affiliateLink],
  );

  const goCreatorNext = () => {
    if (creatorStep === 1) {
      const r = presellCreatorStep1Schema.safeParse({
        pageName: formData.pageName,
        productLink: formData.productLink,
        language: formData.language,
        affiliateLink: formData.affiliateLink,
      });
      if (!r.success) {
        const errs: Record<string, string> = {};
        r.error.errors.forEach((e) => {
          if (e.path[0]) errs[String(e.path[0])] = e.message;
        });
        setFormErrors(errs);
        toast.error(t("pages.presells.toastFixStep1"));
        return;
      }
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next.pageName;
        delete next.productLink;
        delete next.language;
        delete next.affiliateLink;
        return next;
      });
      setCreatorStep(2);
      return;
    }
    if (creatorStep === 2) setCreatorStep(3);
  };

  const goCreatorPrev = () => {
    if (creatorStep > 1) setCreatorStep((s) => s - 1);
  };

  const resetForm = (opts?: { presetCustomDomain?: boolean }) => {
    const presetDomainId =
      opts?.presetCustomDomain && hasVerifiedCustomDomain
        ? resolveDefaultCustomDomainIdForAccount(customDomains) ?? ""
        : "";
    setOfferDetached(false);
    setFormData({
      pageName: "",
      pageSlug: "",
      presellType: "cookies",
      generationNiche: "black",
      language: "pt-BR",
      offerMarket: "",
      productLink: "",
      affiliateLink: "",
      customDomainId: presetDomainId,
      offerId: "",
      importPresentation: "essentials",
      ctaText: "",
    });
    setMirrorMobilePreview(false);
    setCreatorStep(1);
    setSlugTouchedByUser(false);
    setTypeOptions({
      cookiePolicyUrl: "",
      cookieRedirectToOffer: false,
      cookieBannerStyle: DEFAULT_PRESELL_COOKIE_STYLE,
      minAge: "18",
      manualYoutubeUrl: "",
    });
    setFormErrors({});
    setConfigSettings({ ...DEFAULT_PRESELL_CONFIG_SETTINGS });
    setMirrorHtmlDraft("");
  };

  const populateFormFromPresell = (page: Presell) => {
    loadedCustomDomainIdRef.current = page.custom_domain_id ?? null;
    const content = (page.content || {}) as Record<string, unknown>;
    const settings = (page.settings || {}) as Record<string, unknown>;
    const affiliate = resolvePresellAffiliateLink(page);
    const source = cleanImportedSalesPageUrl(String(content.sourceUrl ?? ""));
    const rawNiche = String(content.generationNiche ?? content.generation_niche ?? "").trim();
    const mirrorLen = String(content.importMirrorSrcDoc ?? content.import_mirror_src_doc ?? "").length;
    const niche: PresellGenerationNiche =
      rawNiche === "white" || rawNiche === "black"
        ? rawNiche
        : mirrorLen >= 2500
          ? "white"
          : "black";
    const importPresentation =
      resolveImportPresentationFromContent(content, niche) ?? "essentials";
    setOfferDetached(false);
    setFormData({
      pageName: page.title,
      pageSlug: page.slug,
      presellType: page.type,
      language: normalizePresellLocale(page.language),
      offerMarket: readOfferMarketFromContent(content) ?? "",
      generationNiche: niche,
      productLink: source || affiliate,
      affiliateLink: affiliate,
      customDomainId: page.custom_domain_id ?? "",
      offerId: page.offer_id ?? "",
      importPresentation,
      ctaText: String(content.ctaText ?? content.cta_text ?? "").trim(),
    });
    setMirrorMobilePreview(false);
    setSlugTouchedByUser(true);
    setTypeOptions({
      cookiePolicyUrl: String(settings.cookiePolicyUrl ?? ""),
      cookieRedirectToOffer: isCookieRedirectToOfferEnabled(settings as Record<string, unknown>),
      cookieBannerStyle: resolvePresellCookieStyleId(settings as Record<string, unknown>),
      minAge: String(settings.minAge ?? "18"),
      manualYoutubeUrl: page.video_url || "",
    });
    setConfigSettings(hydratePresellConfigSettings(settings));
    setMirrorHtmlDraft(
      typeof content.importMirrorSrcDoc === "string" ? content.importMirrorSrcDoc : "",
    );
  };

  /** Abre o formulário com hoplink/URLs já preenchidos — mudar tipo sem reimportar. */
  const startEditPresell = async (page: Presell) => {
    // A lista omite `content`/`tracking` (performance) — carregar o detalhe.
    const { data: full, error } = await presellService.getById(page.id);
    if (error || !full) {
      toast.error(error || t("pages.presells.toastLoadEditError"));
      return;
    }
    populateFormFromPresell(full);
    setEditingId(full.id);
    setEditingPage(full);
    setCreatorStep(1);
    setShowCreator(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const exitCreator = () => {
    setShowCreator(false);
    setEditingId(null);
    setEditingPage(null);
    resetForm();
  };

  const adsUrlPartsForPage = (page: Presell) => {
    const base = getPublicPresellFullUrl(customDomains, page.custom_domain_id, page);
    return buildGoogleAdsPresellUrlParts(base, presellAdsCampaignName(page.title, page.slug), "Google Ads");
  };

  const adsFinalUrlForPage = (page: Presell) => adsUrlPartsForPage(page).finalUrl;

  const handleCopyAdsPart = (page: Presell, part: "final" | "suffix") => {
    if (page.status !== "published") {
      toast.error(t("pages.presells.toastPublishBeforeCopy"));
      return;
    }
    const { finalUrl, finalUrlSuffix } = adsUrlPartsForPage(page);
    if (!finalUrl) {
      toast.error(PUBLIC_DOMAIN_REQUIRED_MESSAGE);
      return;
    }
    if (part === "suffix" && !finalUrlSuffix) {
      toast.error(PUBLIC_DOMAIN_REQUIRED_MESSAGE);
      return;
    }
    const value = part === "final" ? finalUrl : finalUrlSuffix;
    void navigator.clipboard.writeText(value);
    const key = `${page.id}:${part}`;
    setCopiedKey(key);
    toast.success(
      part === "final"
        ? t("pages.createPresell.copyFinalUrlDone")
        : t("pages.createPresell.copySuffixDone"),
    );
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 2000);
  };

  const handleCopyHtml = async (page: Presell) => {
    setHtmlExportBusyId(page.id);
    try {
      const { data, error } = await presellService.getById(page.id);
      if (error || !data) {
        toast.error(error || t("pages.presells.toastLoadPageError"));
        return;
      }
      const publicUrl = getPublicPresellFullUrl(customDomains, data.custom_domain_id, data);
      const html = buildPresellStandaloneHtml(data, {
        apiBase: resolveTrackApiBaseForExport(customDomains, publicUrl),
        publicPageUrl: publicUrl,
        format: "htmlWidget",
      });
      if (data.type === "builder" && !parsePresellBuilderPageDocument(data.content)) {
        toast.error(t("pages.presells.toastEditorDocMissing"));
        return;
      }
      await navigator.clipboard.writeText(html);
      toast.success(t("pages.presells.toastHtmlCopiedWidget"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("pages.presells.toastHtmlCopyError"));
    } finally {
      setHtmlExportBusyId(null);
    }
  };

  const handleDownloadFullHtml = async (page: Presell) => {
    setHtmlExportBusyId(page.id);
    try {
      const { data, error } = await presellService.getById(page.id);
      if (error || !data) {
        toast.error(error || t("pages.presells.toastLoadPageError"));
        return;
      }
      const publicUrl = getPublicPresellFullUrl(customDomains, data.custom_domain_id, data);
      if (data.type === "builder" && !parsePresellBuilderPageDocument(data.content)) {
        toast.error(t("pages.presells.toastEditorDocMissing"));
        return;
      }
      const html = buildPresellStandaloneHtml(data, {
        apiBase: resolveTrackApiBaseForExport(customDomains, publicUrl),
        publicPageUrl: publicUrl,
        format: "document",
      });
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objectUrl;
      const baseName = sanitizeSlug(data.slug || data.title || "presell");
      a.download = `${baseName}.html`;
      a.rel = "noopener";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
      toast.success(t("pages.presells.toastHtmlDownloaded"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("pages.presells.toastHtmlGenerateError"));
    } finally {
      setHtmlExportBusyId(null);
    }
  };

  const buildPresellSettingsPayload = (): PresellSettings => {
    const base: PresellSettings = {
      ...(configSettings as PresellSettings),
      headerCode: mergeClickoraTrackingIntoHeader(
        String(configSettings.headerCode ?? ""),
        trackingEmbedScript,
      ),
      cookiePolicyUrl: typeOptions.cookiePolicyUrl.trim(),
      minAge: typeOptions.minAge,
    };
    if (
      base.showAffiliateTrustFooter === true &&
      !String(base.affiliateDisclosure ?? "").trim()
    ) {
      base.affiliateDisclosure = defaultAffiliateDisclosureSetting(
        formData.language,
        typeof base.marketCountry === "string" ? base.marketCountry : undefined,
      );
    }
    if (formData.presellType === "cookies") {
      base.cookieRedirectToOffer = typeOptions.cookieRedirectToOffer;
      base.cookieBannerStyle = typeOptions.cookieBannerStyle;
    } else {
      delete base.cookieRedirectToOffer;
      delete base.cookieBannerStyle;
    }
    return base;
  };

  const handleSave = async () => {
    const result = presellAutoCreatorSchema.safeParse(formData);
    if (!result.success) {
      const errs: Record<string, string> = {};
      result.error.errors.forEach((e) => {
        if (e.path[0]) errs[String(e.path[0])] = e.message;
      });
      setFormErrors(errs);
      toast.error(t("pages.presells.toastRequiredFields"));
      return;
    }
    setFormErrors({});

    const slug = sanitizeSlug(formData.pageSlug || formData.pageName);
    const importUrl = formData.productLink.trim() || formData.affiliateLink.trim();
    const ctaAffiliate = formData.affiliateLink.trim();
    if (!ctaAffiliate) {
      toast.error(t("pages.presells.toastOfferLinkRequired"));
      setCreatorStep(1);
      setFormErrors((prev) => ({
        ...prev,
        affiliateLink: t("pages.presells.affiliateLinkError"),
      }));
      return;
    }

    if (editingId && editingPage) {
      setIsSavingPage(true);
      try {
        const isVsl = formData.presellType === "vsl" || formData.presellType === "vsl_tsl";
        const manualYt = typeOptions.manualYoutubeUrl.trim();
        let video_url: string | null = null;
        if (isVsl) {
          if (manualYt) {
            const embed = resolveManualPresellVideoUrl(manualYt);
            if (!embed) {
              toast.error(t("pages.presells.toastYoutubeInvalid"));
              return;
            }
            video_url = embed;
          } else if (editingPage.video_url) {
            video_url = resolveVideoEmbedSrc(editingPage.video_url);
          }
        }
        const prevContent = editingPage.content as Record<string, unknown>;
        const prevMirror = String(
          prevContent.importMirrorSrcDoc ?? prevContent.import_mirror_src_doc ?? "",
        ).trim();
        let mirrorToSave = mirrorHtmlDraft.trim();
        const captured = mirrorVisualPreviewRef.current?.captureDocumentHtml()?.trim();
        if (captured && captured.length > 200) mirrorToSave = captured;
        // Nunca apagar o espelho se o rascunho veio vazio (ex.: lista sem content).
        if (!mirrorToSave && prevMirror) mirrorToSave = prevMirror;
        if (mirrorToSave.length > 0) {
          const pubUrl = getPublicPresellFullUrl(
            customDomains,
            formData.customDomainId || editingPage.custom_domain_id,
            editingPage,
          );
          mirrorToSave = bakeMirrorOfferHrefsForPresell(
            mirrorToSave,
            editingId,
            ctaAffiliate,
            resolveTrackApiBaseForExport(customDomains, pubUrl),
          );
        }
        if (editingPage.status === "published" || editingPage.status === "paused") {
          const block = publishBlockedByReadiness(
            buildPublishReadinessFromPresell({
              status: "published",
              affiliateLink: ctaAffiliate,
              mirrorHtml: mirrorToSave || undefined,
              customDomainId: formData.customDomainId || editingPage.custom_domain_id || null,
              publicUrl: getPublicPresellFullUrl(customDomains, editingPage.custom_domain_id, editingPage),
              customDomainHttpsPending: isCustomDomainHttpsPendingForPresell(
                customDomains,
                formData.customDomainId || editingPage.custom_domain_id || null,
              ),
            }),
          );
          if (block) {
            toast.error(
              fill(t("pages.presells.toastFixBeforeSave"), {
                detail: block.hint || block.label,
              }).trim(),
            );
            return;
          }
        }
        const essentialsOnly =
          formData.generationNiche === "white" && formData.importPresentation === "essentials";
        const content: Record<string, unknown> = {
          ...prevContent,
          affiliateLink: ctaAffiliate,
          sourceUrl: prevContent.sourceUrl ?? importUrl,
          generationNiche: formData.generationNiche,
          ...(formData.generationNiche === "white"
            ? { importPresentation: formData.importPresentation, importMode: "template" }
            : { importPresentation: undefined }),
        };
        const ctaTrim = formData.ctaText.trim();
        if (ctaTrim) content.ctaText = ctaTrim;
        else delete content.ctaText;
        const normalizedOfferMarket = normalizeOfferMarket(formData.offerMarket);
        if (normalizedOfferMarket) {
          content.offerMarket = normalizedOfferMarket;
        } else {
          delete content.offerMarket;
          delete content.offer_market;
        }
        if (essentialsOnly) {
          delete content.importMirrorSrcDoc;
          delete content.import_mirror_src_doc;
          // O documento do editor continua a contar para a conformidade e para o builder.
          // Apagá-lo ao gravar estilo de cookies/página pausava a Final URL.
        } else if (mirrorToSave.length > 0) {
          content.importMirrorSrcDoc = mirrorToSave;
        } else if (prevMirror) {
          content.importMirrorSrcDoc = prevMirror;
        }
        await updateMutation.mutateAsync({
          id: editingId,
          data: {
            title: formData.pageName,
            slug,
            type: formData.presellType,
            language: formData.language,
            video_url: isVsl ? video_url : null,
            content,
            settings: buildPresellSettingsPayload(),
            // Só envia o domínio se foi alterado no formulário (não sobrescreve failover/troca do servidor).
            ...(hasVerifiedCustomDomain && formData.customDomainId !== (loadedCustomDomainIdRef.current ?? "")
              ? { custom_domain_id: formData.customDomainId ? formData.customDomainId : null }
              : {}),
            offer_id: formData.offerId ? formData.offerId : null,
          },
        });
      } catch (e) {
        toastErrorFromCatch(e, t("pages.presells.toastSaveError"));
      } finally {
        setIsSavingPage(false);
      }
      return;
    }

    setIsSavingPage(true);
    try {
      const normalizedOfferMarket = normalizeOfferMarket(formData.offerMarket);
      const { data, error } = await presellService.importFromUrl({
        product_url: importUrl,
        language: formData.language,
        affiliate_link: formData.affiliateLink.trim(),
        generation_niche: formData.generationNiche,
        ...(normalizedOfferMarket ? { offer_market: normalizedOfferMarket } : {}),
      });

      if (error || !data) {
        toast.error(error || t("pages.presells.toastReadProductError"));
        return;
      }

      const syncedLanguage = presellLanguageFromImport(
        normalizePresellLocale(formData.language),
        data.detected_language,
        data.detected_language_confidence,
      );
      if (syncedLanguage !== formData.language) {
        updateField("language", syncedLanguage);
        toast.message(`Idioma alinhado à sales page: ${syncedLanguage}`, { duration: 5000 });
      }

      const isVsl = formData.presellType === "vsl" || formData.presellType === "vsl_tsl";
      const manualYt = typeOptions.manualYoutubeUrl.trim();
      let video_url: string | undefined;
      if (isVsl) {
        if (data.video_url) {
          video_url = resolveVideoEmbedSrc(data.video_url);
        } else if (manualYt) {
          const embed = resolveManualPresellVideoUrl(manualYt);
          if (!embed) {
            toast.error(t("pages.presells.toastYoutubeInvalid"));
            return;
          }
          video_url = embed;
        }
      }
      const isDiscount = formData.presellType === "desconto";

      await createMutation.mutateAsync({
        title: formData.pageName,
        slug,
        type: formData.presellType,
        category: "sem",
        language: syncedLanguage,
        video_url,
        ...(hasVerifiedCustomDomain && formData.customDomainId
          ? { custom_domain_id: formData.customDomainId }
          : {}),
        ...(formData.offerId ? { offer_id: formData.offerId } : {}),
        content: {
          title: data.title,
          subtitle: data.subtitle,
          salesText: data.sales_text,
          ctaText: isDiscount ? data.official_buy_cta : data.cta_text,
          affiliateLink: formData.affiliateLink.trim() || data.affiliate_link,
          productName: data.product_name,
          productImages: data.images,
          sourceUrl: cleanImportedSalesPageUrl(String(data.source_url || "")) || data.source_url,
          generationNiche: data.generation_niche,
          ...(normalizedOfferMarket || data.offer_market
            ? { offerMarket: normalizedOfferMarket || data.offer_market }
            : {}),
          policyUrls: sanitizeImportedPolicyUrls(data.policy_urls) ?? undefined,
          /** Espelho visual para landings escuras (detetado no import). */
          storefrontTheme: data.storefront_theme,
          storefrontHeroTint: data.storefront_hero_tint,
          mirrorShowSpotlight: false,
          ...(formData.generationNiche === "white"
            ? { importPresentation: formData.importPresentation, importMode: "template" as const }
            : {}),
          ...(formData.generationNiche === "white" &&
          formData.importPresentation === "mirror" &&
          typeof data.import_mirror_src_doc === "string" &&
          data.import_mirror_src_doc.length > 0
            ? { importMirrorSrcDoc: data.import_mirror_src_doc }
            : {}),
          ...(typeof data.source_page_title === "string" && data.source_page_title.trim()
            ? { sourcePageTitle: data.source_page_title.trim() }
            : {}),
          ...(typeof data.favicon_url === "string" && data.favicon_url.trim()
            ? { faviconUrl: data.favicon_url.trim() }
            : {}),
          importMode: data.import_mode,
          /** Extraído da página do produto — usado no layout tipo loja (estrelas). */
          ...(data.rating_from_source
            ? {
                ratingValue: data.rating_value,
                ratingStars: data.rating_stars ?? 5,
                ratingFromSource: true,
              }
            : {}),
          ...(isDiscount
            ? {
                discountHeadline: data.discount_headline || data.title,
                ...(data.social_proof ? { socialProofLine: data.social_proof } : {}),
                urgencyTimerSeconds: data.urgency_timer_seconds > 0 ? data.urgency_timer_seconds : 0,
                discountPercent: data.discount_percent,
              }
            : {}),
        },
        settings: applyImportedPolicyToSettings(buildPresellSettingsPayload(), data.policy_urls),
        status: data.publishable === true ? "published" : "draft",
      });
      if (data.import_notes?.length) {
        toast.warning(data.import_notes.join(" "));
      } else if (data.publishable !== true) {
        toast.warning(
          t("pages.presells.toastDraftIncomplete"),
        );
      }
    } catch (e) {
      toastErrorFromCatch(e, t("pages.presells.toastCreateError"));
    } finally {
      setIsSavingPage(false);
    }
  };

  const handleDelete = (id: string) => setDeleteConfirmId(id);

  const toggleStatus = async (page: Presell) => {
    const newStatus = page.status === "published" ? "paused" : "published";
    if (newStatus === "published") {
      // Lista não traz content/tracking — sem GET o check achava hoplink em falta.
      const { data: full, error: loadErr } = await presellService.getById(page.id);
      if (loadErr || !full) {
        toast.error(loadErr || t("pages.presells.toastLoadPresellError"));
        return;
      }
      const content = { ...((full.content || {}) as Record<string, unknown>) };
      const affiliate = resolvePresellAffiliateLink(full);
      let mirror = typeof content.importMirrorSrcDoc === "string" ? content.importMirrorSrcDoc : "";
      if (mirror) {
        const pubUrl = getPublicPresellFullUrl(customDomains, full.custom_domain_id || page.custom_domain_id, full);
        mirror = bakeMirrorOfferHrefsForPresell(
          mirror,
          page.id,
          affiliate,
          resolveTrackApiBaseForExport(customDomains, pubUrl),
        );
        content.importMirrorSrcDoc = mirror;
        if (affiliate && !String(content.affiliateLink ?? "").trim()) {
          content.affiliateLink = affiliate;
        }
        const { error } = await presellService.update(page.id, { content } as never);
        if (error) {
          toast.error(error);
          return;
        }
      } else if (affiliate && !String(content.affiliateLink ?? "").trim()) {
        // Sincroniza offerUrl antigo → content.affiliateLink para próximos checks.
        const { error } = await presellService.update(page.id, {
          content: { ...content, affiliateLink: affiliate },
        } as never);
        if (error) {
          toast.error(error);
          return;
        }
      }
      const domainId = full.custom_domain_id || page.custom_domain_id || null;
      const items = buildPublishReadinessFromPresell({
        status: "published",
        affiliateLink: affiliate,
        mirrorHtml: mirror || null,
        customDomainId: domainId,
        publicUrl: getPublicPresellFullUrl(customDomains, domainId, full),
        customDomainHttpsPending: isCustomDomainHttpsPendingForPresell(customDomains, domainId),
      });
      const block = publishBlockedByReadiness(items);
      if (block) {
        toast.error(
          fill(t("pages.presells.toastDoNotPublishYet"), { detail: block.hint || block.label }).trim(),
          { duration: 9000 },
        );
        return;
      }
    }
    toggleMutation.mutate({ id: page.id, status: newStatus });
  };

  const filteredPages = pages.filter((p) => p.title.toLowerCase().includes(searchTerm.toLowerCase()));

  if (showCreator) {
    if (!canWritePresells) {
      return (
        <div className={APP_PAGE_SHELL}>
          <PageHeader
            title={t("pages.presells.noPermission")}
            description={t("pages.presells.noPermissionDesc")}
            actions={
              <Button variant="outline" onClick={exitCreator}>
                {t("pages.presells.backToPresells")}
              </Button>
            }
          />
        </div>
      );
    }
    const isEditing = Boolean(editingId);
    const showAllSteps = isEditing;
    const stepVisible = (n: 1 | 2 | 3) => showAllSteps || creatorStep === n;
    const selectedPresellTypeDetail = getPresellTypeOption(formData.presellType);
    return (
      <div className={APP_PAGE_SHELL}>
        <PageHeader
          title={isEditing ? t("pages.presells.editTitle") : t("pages.presells.newTitle")}
          description={
            isAdmin
              ? isEditing
                ? t("pages.presells.editSubtitle")
                : t("pages.presells.newSubtitle")
              : undefined
          }
          actions={
            <>
              <Button variant="outline" onClick={exitCreator}>
                {t("common.back")}
              </Button>
              {(isEditing || creatorStep === 3) && (
                <Button
                  onClick={handleSave}
                  disabled={createMutation.isPending || updateMutation.isPending || isSavingPage}
                  className="gap-2 gradient-primary border-0 text-primary-foreground hover:opacity-90"
                >
                  <Save className="h-4 w-4" />{" "}
                  {createMutation.isPending || updateMutation.isPending || isSavingPage
                    ? isEditing
                      ? t("pages.presells.saving")
                      : t("pages.presells.generatingPage")
                    : isEditing
                      ? t("pages.presells.saveChanges")
                      : t("pages.presells.createFullPage")}
                </Button>
              )}
            </>
          }
        />

        {isAdmin ? (
          <div className="rounded-xl border border-border/50 bg-muted/30 px-5 py-4 text-sm text-muted-foreground">
            {isEditing ? (
              <>
                <p className="font-medium text-card-foreground mb-2">{t("pages.presells.editingHeading")}</p>
                <p>{t("pages.presells.editingLocal")}</p>
              </>
            ) : (
              <>
                <p className="font-medium text-card-foreground mb-2">{t("pages.presells.howItWorks")}</p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-muted-foreground">
                  <li>
                    {t("pages.presells.how1a")}{" "}
                    <span className="font-medium text-foreground/90">{t("pages.presells.how1b")}</span>
                    {t("pages.presells.how1c")}
                  </li>
                  <li>
                    {t("pages.presells.how2a")}{" "}
                    <span className="font-medium text-foreground/90">{t("pages.presells.how2b")}</span>
                    {t("pages.presells.how2c")}{" "}
                    <span className="font-medium text-foreground/90">{t("pages.presells.how2d")}</span>
                    {t("pages.presells.how2e")}
                  </li>
                  <li>
                    {t("pages.presells.how3a")}{" "}
                    <span className="font-medium text-foreground/90">{t("pages.presells.how3b")}</span>
                    {t("pages.presells.how3c")}
                  </li>
                </ol>
              </>
            )}
          </div>
        ) : null}

        {!isEditing ? (
          <div className="rounded-xl border border-primary/20 bg-primary/[0.06] px-4 py-4 sm:px-5 mb-4">
            <p className="text-xs font-medium text-foreground/90 mb-3">{t("pages.presells.stepsTitle")}</p>
            <ol className="flex flex-col sm:flex-row sm:flex-wrap gap-3 sm:gap-8 text-sm">
              {(
                [
                  { n: 1 as const, label: t("pages.presells.stepNameUrls") },
                  { n: 2 as const, label: t("pages.presells.stepType") },
                  { n: 3 as const, label: t("pages.presells.stepPublish") },
                ] as const
              ).map(({ n, label }) => (
                <li key={n} className="flex items-center gap-2 min-w-0">
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                      creatorStep === n
                        ? "bg-primary text-primary-foreground ring-2 ring-primary/25 ring-offset-2 ring-offset-background"
                        : creatorStep > n
                          ? "bg-primary/90 text-primary-foreground"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {n}
                  </span>
                  <span
                    className={cn(
                      "truncate",
                      creatorStep === n ? "font-semibold text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {label}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <div className="bg-card rounded-xl shadow-card border border-border/50 w-full overflow-hidden">
          <div className="px-4 py-4 sm:px-6 sm:py-4 border-b border-border/50">
            <h2 className="font-semibold text-card-foreground">
              {isEditing
                ? t("pages.presells.formDataTitle")
                : creatorStep === 1
                  ? t("pages.presells.step1Title")
                  : creatorStep === 2
                    ? t("pages.presells.step2Title")
                    : t("pages.presells.step3Title")}
            </h2>
          </div>
          <div className="p-4 sm:p-6 lg:p-8 space-y-6">
            {stepVisible(1) ? (
              <div className="space-y-6 border-border/50 pb-6 sm:border-b sm:pb-8">
                <div className="space-y-2">
                  <Label htmlFor="pageName">{t("pages.presells.projectName")}</Label>
                  <Input
                    id="pageName"
                    placeholder={t("pages.presells.projectNamePlaceholder")}
                    value={formData.pageName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setFormData((prev) => ({
                        ...prev,
                        pageName: v,
                        ...(!slugTouchedByUser ? { pageSlug: v.trim() ? sanitizeSlug(v) : "" } : {}),
                      }));
                      setFormErrors((prev) => {
                        if (!prev.pageName) return prev;
                        const next = { ...prev };
                        delete next.pageName;
                        return next;
                      });
                    }}
                    className={formErrors.pageName ? "border-destructive focus-visible:ring-destructive" : ""}
                  />
                  <FieldError message={formErrors.pageName} />
                  <p className="text-xs text-muted-foreground">{t("pages.presells.projectNameHint")}</p>
                </div>

                <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3 sm:p-4">
                  <div>
                    <Label className="text-foreground">{t("pages.presells.nicheLabel")}</Label>
                    <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                      {t("pages.presells.nicheHint")}
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {PRESELL_NICHE_OPTIONS.map((opt) => {
                      const active = formData.generationNiche === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setFormData((prev) => ({
                              ...prev,
                              generationNiche: opt.id,
                              presellType: presellTypeForNichePresentation(
                                prev.presellType,
                                opt.id,
                                prev.importPresentation,
                              ),
                            }))
                          }
                          className={cn(
                            "rounded-lg border px-3 py-3 text-left transition-colors",
                            active
                              ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                              : "border-border/70 bg-card hover:border-primary/40",
                          )}
                        >
                          <p className="text-sm font-semibold text-foreground">{opt.name}</p>
                          <p className="mt-1 text-xs text-muted-foreground leading-relaxed">{opt.description}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {formData.generationNiche === "white" ? (
                  <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3 sm:p-4">
                    <div>
                      <Label className="text-foreground">{t("pages.presells.importPresentationLabel")}</Label>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        {t("pages.presells.importPresentationHint")}
                      </p>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-1 md:grid-cols-3">
                      {IMPORT_PRESENTATION_OPTIONS.map((opt) => {
                        const active = formData.importPresentation === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setFormData((prev) => ({
                                ...prev,
                                importPresentation: opt.id,
                                presellType: presellTypeForNichePresentation(prev.presellType, "white", opt.id),
                              }));
                              if (opt.id === "essentials") setMirrorHtmlDraft("");
                              if (opt.id === "mirror") {
                                setConfigSettings((s) =>
                                  getPresellPageStyle(resolvePresellPageStyleId(s)).mirrorClip === "firstFold"
                                    ? { ...s, pageStyle: DEFAULT_PRESELL_PAGE_STYLE }
                                    : s,
                                );
                              }
                              if (opt.id === "firstFold") {
                                setConfigSettings((s) =>
                                  getPresellPageStyle(resolvePresellPageStyleId(s)).mirrorClip === "firstFold"
                                    ? s
                                    : { ...s, pageStyle: "foldTall" },
                                );
                              }
                            }}
                            className={cn(
                              "rounded-lg border px-3 py-3 text-left transition-colors",
                              active
                                ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                                : "border-border/70 bg-card hover:border-primary/40",
                            )}
                          >
                            <p className="text-sm font-semibold text-foreground">{t(opt.nameKey)}</p>
                            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                              {t(opt.descriptionKey)}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="space-y-2">
                  <Label htmlFor="productLink">{t("pages.presells.productPageLabel")}</Label>
                  <Input
                    id="productLink"
                    type="url"
                    placeholder={t("pages.presells.productPagePlaceholder")}
                    value={formData.productLink}
                    onChange={(e) => updateField("productLink", e.target.value)}
                    className={formErrors.productLink ? "border-destructive focus-visible:ring-destructive" : ""}
                  />
                  <FieldError message={formErrors.productLink} />
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t("pages.presells.productHintBefore")}{" "}
                    <span className="font-medium text-foreground/90">{t("pages.presells.productHintPublic")}</span>
                    {t("pages.presells.productHintAfter")}
                  </p>
                </div>

                <div className="space-y-2 rounded-lg border border-primary/25 bg-primary/[0.04] p-3 sm:p-4">
                  {savedOffers.length > 0 ? (
                    <div className="space-y-1.5 pb-2 border-b border-primary/15">
                      <Label htmlFor="presell-offer-select" className="text-xs text-foreground">
                        {presellOfferMsg.label}
                      </Label>
                      <Select
                        value={formData.offerId || "__manual__"}
                        onValueChange={(v) => {
                          setOfferDetached(false);
                          if (v === "__manual__") {
                            updateField("offerId", "");
                            return;
                          }
                          updateField("offerId", v);
                          const chosen = savedOffers.find((o) => o.id === v);
                          if (chosen?.hoplink_url) {
                            updateField("affiliateLink", chosen.hoplink_url);
                          }
                        }}
                      >
                        <SelectTrigger id="presell-offer-select" className="h-9 text-xs bg-background">
                          <SelectValue placeholder={presellOfferMsg.manual} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__manual__">{presellOfferMsg.manual}</SelectItem>
                          {savedOffers.map((o) => (
                            <SelectItem key={o.id} value={o.id}>
                              {o.name}
                              {o.network ? ` (${o.network})` : ""}
                              {!o.is_active ? presellOfferMsg.pausedSuffix : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}
                  <Label htmlFor="affiliateLinkOpt" className="text-foreground">
                    {t("pages.presells.offerLinkLabel")}{" "}
                    <span className="text-destructive font-normal">{t("pages.presells.requiredParen")}</span>
                  </Label>
                  <Input
                    id="affiliateLinkOpt"
                    type="url"
                    placeholder={t("pages.presells.offerLinkPlaceholder")}
                    value={formData.affiliateLink}
                    onChange={(e) => {
                      const next = e.target.value;
                      updateField("affiliateLink", next);
                      if (formData.offerId) {
                        const linked = savedOffers.find((o) => o.id === formData.offerId);
                        if (linked && next.trim() !== linked.hoplink_url.trim()) {
                          updateField("offerId", "");
                          setOfferDetached(true);
                        }
                      }
                    }}
                    className={formErrors.affiliateLink ? "border-destructive focus-visible:ring-destructive" : ""}
                    required
                  />
                  <FieldError message={formErrors.affiliateLink} />
                  {offerDetached ? (
                    <p className="text-xs text-amber-700 dark:text-amber-400">{presellOfferMsg.detachedHint}</p>
                  ) : null}
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t("pages.presells.offerLinkHint")}
                  </p>
                </div>

                <div className="space-y-2 max-w-md">
                  <Label>{t("pages.presells.generatedLanguage")}</Label>
                  <Select value={formData.language} onValueChange={(v) => updateField("language", v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRESELL_CREATION_LANGUAGES.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2 max-w-md">
                  <Label htmlFor="presell-dashboard-offer-market">
                    {t("pages.presells.offerMarketLabel")}
                  </Label>
                  <p className="text-[10px] leading-snug text-muted-foreground">
                    {t("pages.presells.offerMarketHint")}
                  </p>
                  <Select
                    value={formData.offerMarket || "auto"}
                    onValueChange={(v) => updateField("offerMarket", v === "auto" ? "" : v)}
                  >
                    <SelectTrigger id="presell-dashboard-offer-market">
                      <SelectValue placeholder={t("pages.presells.offerMarketAuto")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="auto">{t("pages.presells.offerMarketAuto")}</SelectItem>
                      {OFFER_MARKET_OPTIONS.map((opt) => (
                        <SelectItem key={opt.code} value={opt.code}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2 max-w-md">
                  <Label htmlFor="presell-dashboard-market-country">
                    {t("pages.presells.advanced.marketCountry")}
                  </Label>
                  <p className="text-[10px] leading-snug text-muted-foreground">
                    {t("pages.presells.advanced.marketCountryHint")}
                  </p>
                  <Select
                    value={
                      String(configSettings.marketCountry ?? "")
                        .trim()
                        .toUpperCase() || "inherit"
                    }
                    onValueChange={(v) =>
                      setConfigSettings((p) => ({
                        ...p,
                        marketCountry: v === "inherit" ? "" : v,
                      }))
                    }
                  >
                    <SelectTrigger id="presell-dashboard-market-country">
                      <SelectValue placeholder={t("pages.presells.advanced.marketCountryInherit")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="inherit">
                        {t("pages.presells.advanced.marketCountryInherit")}
                      </SelectItem>
                      {CONSENT_MARKET_COUNTRY_OPTIONS.map((opt) => (
                        <SelectItem key={opt.code} value={opt.code}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {needsExplicitMarketCountry(
                    formData.language,
                    typeof configSettings.marketCountry === "string"
                      ? configSettings.marketCountry
                      : "",
                  ) ? (
                    <p
                      className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-snug text-amber-950 dark:text-amber-100"
                      data-testid="presell-market-country-en-warn"
                    >
                      {t("pages.presells.advanced.marketCountryEnWarn")}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {stepVisible(2) ? (
              <div className="space-y-6 border-border/50 pb-6 sm:border-b sm:pb-8">
                <div className="space-y-2 max-w-xl">
                  <Label htmlFor="presell-type-select">{t("pages.presells.presellTypeLabel")}</Label>
                  <PresellTypeCombobox
                    id="presell-type-select"
                    value={formData.presellType}
                    onValueChange={(v) => updateField("presellType", v)}
                    generationNiche={formData.generationNiche}
                  />
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    {t("pages.presells.typeSearchBefore")}{" "}
                    <span className="font-medium text-foreground/80">{t("pages.presells.typeSearchWord")}</span>
                    {t("pages.presells.typeSearchAfter")}
                  </p>
                  {selectedPresellTypeDetail ? (
                    <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                      <p className="font-medium text-foreground/90">{selectedPresellTypeDetail.name}</p>
                      <p className="mt-1">{selectedPresellTypeDetail.description}</p>
                    </div>
                  ) : null}
                </div>

            <div className="rounded-lg border border-dashed border-border/60 bg-muted/15 p-4 sm:p-5 space-y-4 text-left w-full min-w-0">
              <p className="text-sm font-medium text-card-foreground">{t("pages.presells.typeOptionsTitle")}</p>
              <p className="text-xs text-muted-foreground">{t("pages.presells.typeOptionsHint")}</p>
              <PresellPageStylePicker
                value={String(configSettings.pageStyle ?? "")}
                onChange={(id: PresellPageStyleId) => {
                  setConfigSettings((s) => ({ ...s, pageStyle: id }));
                  if (formData.generationNiche === "white" && getPresellPageStyle(id).mirrorClip === "firstFold") {
                    setFormData((prev) => ({
                      ...prev,
                      importPresentation: "firstFold",
                      presellType: presellTypeForNichePresentation(prev.presellType, "white", "firstFold"),
                    }));
                  }
                }}
                idPrefix="dashboard-page-style"
              />
              <PresellTier1CtaPicker
                value={formData.ctaText}
                language={formData.language}
                onChange={(next) => updateField("ctaText", next)}
                idPrefix="dashboard-cta"
              />
              {isEditing ? (
                <PresellMarketPackCloneBar
                  activeCountry={String(configSettings.marketCountry ?? "")}
                  onApply={(pack) => {
                    updateField("language", pack.language);
                    updateField("offerMarket", pack.offerMarket);
                    if (formData.generationNiche === "white") {
                      updateField("importPresentation", pack.importPresentation);
                      updateField(
                        "presellType",
                        presellTypeForNichePresentation(
                          formData.presellType,
                          "white",
                          pack.importPresentation,
                        ),
                      );
                    }
                    setConfigSettings((s) => ({
                      ...s,
                      marketCountry: pack.marketCountry,
                      pageStyle: pack.pageStyle,
                      affiliateDisclosure: pack.disclosure,
                    }));
                  }}
                />
              ) : null}
              {formData.presellType === "cookies" ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium text-card-foreground">{t("pages.presells.cookieDirectTitle")}</p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        {t("pages.presells.cookieDirectHint")}
                      </p>
                    </div>
                    <Switch
                      checked={typeOptions.cookieRedirectToOffer}
                      onCheckedChange={(v) =>
                        setTypeOptions((o) => ({ ...o, cookieRedirectToOffer: Boolean(v) }))
                      }
                      aria-label={t("pages.presells.cookieDirectAria")}
                    />
                  </div>
                  <CookieBannerStylePicker
                    value={typeOptions.cookieBannerStyle}
                    onChange={(id) => setTypeOptions((o) => ({ ...o, cookieBannerStyle: id }))}
                    idPrefix="dashboard-cookie-style"
                  />
                  <div className="space-y-2">
                    <Label htmlFor="cookiePolicyUrl">{t("pages.presells.cookiePolicyLabel")}</Label>
                    <Input
                      id="cookiePolicyUrl"
                      type="url"
                      placeholder="https://..."
                      value={typeOptions.cookiePolicyUrl}
                      onChange={(e) => setTypeOptions((o) => ({ ...o, cookiePolicyUrl: e.target.value }))}
                    />
                    <p className="text-xs text-muted-foreground">{t("pages.presells.cookiePolicyHint")}</p>
                  </div>
                </div>
              ) : null}
              {["idade", "idade_sexo", "idade_pais"].includes(formData.presellType) ? (
                <div className="space-y-2">
                  <Label htmlFor="minAge">{t("pages.presells.minAgeLabel")}</Label>
                  <Input
                    id="minAge"
                    type="number"
                    min={13}
                    max={120}
                    className="max-w-[120px]"
                    value={typeOptions.minAge}
                    onChange={(e) => setTypeOptions((o) => ({ ...o, minAge: e.target.value }))}
                  />
                  <p className="text-xs text-muted-foreground">{t("pages.presells.minAgeHint")}</p>
                </div>
              ) : null}
              {[
                "sexo",
                "grupo_homem",
                "grupo_mulher",
                "pais",
                "captcha",
                "modelos",
                "idade_sexo",
                "sexo_pais",
              ].includes(formData.presellType) ? (
                <p className="text-xs text-muted-foreground">{t("pages.presells.formUnlockHint")}</p>
              ) : null}
              {["vsl", "vsl_tsl"].includes(formData.presellType) ? (
                <div className="space-y-3">
                  {formData.presellType === "vsl_tsl" ? (
                    <p className="text-xs text-muted-foreground">{t("pages.presells.vslTslHint")}</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">{t("pages.presells.vslHint")}</p>
                  )}
                  <p className="text-xs text-muted-foreground">{t("pages.presells.vslImportHint")}</p>
                  <div className="space-y-2">
                    <Label htmlFor="manualYoutubeUrl">{t("pages.presells.youtubeOptionalLabel")}</Label>
                    <Input
                      id="manualYoutubeUrl"
                      type="url"
                      placeholder={t("pages.presells.youtubePlaceholder")}
                      value={typeOptions.manualYoutubeUrl}
                      onChange={(e) => setTypeOptions((o) => ({ ...o, manualYoutubeUrl: e.target.value }))}
                    />
                  </div>
                </div>
              ) : null}
              {formData.presellType === "desconto" ? (
                <p className="text-xs text-muted-foreground">{t("pages.presells.discountHint")}</p>
              ) : null}
              {["tsl", "dtc", "review"].includes(formData.presellType) ? (
                <p className="text-xs text-muted-foreground">{t("pages.presells.standardLayoutHint")}</p>
              ) : null}
              {formData.presellType === "fantasma" ? (
                <p className="text-xs text-muted-foreground">{t("pages.presells.ghostHint")}</p>
              ) : null}
              {formData.presellType === "segmentacao" ? (
                <p className="text-xs text-muted-foreground">{t("pages.createPresell.segHint")}</p>
              ) : null}
            </div>
              </div>
            ) : null}

            {stepVisible(3) ? (
              <div className="space-y-6">
                <div className="space-y-2 min-w-0">
                  <Label htmlFor="pageSlug">{t("pages.presells.slugLabel")}</Label>
                  <div className="flex min-w-0 rounded-md border border-input bg-background shadow-sm focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background">
                    <span
                      className="flex items-center shrink min-w-0 max-w-[min(100%,14rem)] sm:max-w-[16rem] px-2.5 py-2 text-xs sm:text-sm font-mono text-muted-foreground bg-muted/40 border-r border-border select-none truncate"
                      title={presellUrlPreview.fullUrl}
                      aria-hidden
                    >
                      {presellUrlPreview.prefix}
                    </span>
                    <Input
                      id="pageSlug"
                      placeholder={t("pages.presells.slugPlaceholder")}
                      value={formData.pageSlug}
                      onChange={(e) => {
                        setSlugTouchedByUser(true);
                        updateField("pageSlug", sanitizeSlug(e.target.value));
                      }}
                      className="min-w-0 border-0 rounded-none shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 font-mono text-xs sm:text-sm"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("pages.presells.previewLabel")}{" "}
                    <span className="font-mono text-foreground/90 break-all" title={presellUrlPreview.fullUrl}>
                      {presellUrlPreview.prefix}
                      {presellUrlPreview.pathLabel}
                    </span>
                    {!presellUrlPreview.origin ? (
                      <span className="block mt-1 text-[11px] leading-snug text-amber-600 dark:text-amber-400">
                        {PUBLIC_DOMAIN_REQUIRED_MESSAGE}
                      </span>
                    ) : !hasVerifiedCustomDomain ? (
                      <span className="block mt-1 text-[11px] leading-snug">
                        {t("pages.presells.verifiedDomainBefore")}{" "}
                        <code className="text-[10px] bg-muted px-1 rounded">{t("pages.presells.slugExamplePath")}</code>{" "}
                        {t("pages.presells.verifiedDomainMid")}{" "}
                        <code className="text-[10px] bg-muted px-1 rounded">/p/&lt;UUID&gt;</code>{" "}
                        {t("pages.presells.verifiedDomainAfter")}
                      </span>
                    ) : null}
                  </p>
                </div>

                {hasVerifiedCustomDomain ? (
                  <div className="space-y-4">
                    <div className="space-y-2 max-w-xl">
                      <Label>{t("pages.presells.publicDomainLabel")}</Label>
                      <Select
                        value={formData.customDomainId || "default"}
                        onValueChange={(v) => updateField("customDomainId", v === "default" ? "" : v)}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder={t("pages.presells.defaultDomain")} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="default">{t("pages.presells.defaultDomain")}</SelectItem>
                          {verifiedHostingDomains.map((d) => (
                              <SelectItem key={d.id} value={d.id}>
                                {adsHostname(d)}
                                {d.is_default ? t("pages.presells.defaultSuffix") : ""}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">{t("pages.presells.domainAdsHint")}</p>
                    </div>
                    {isEditing && editingId ? (
                      <PresellDomainBindingsControl
                        presellId={editingId}
                        onPrimaryChanged={(nextId) => {
                          // A troca já foi persistida pelo controlo de bindings — alinhar o baseline.
                          loadedCustomDomainIdRef.current = nextId ?? null;
                          updateField("customDomainId", nextId ?? "");
                        }}
                      />
                    ) : null}
                  </div>
                ) : null}

                <p className="text-xs text-muted-foreground leading-relaxed rounded-lg border border-border/50 bg-muted/20 px-3 py-2">
                  <span className="font-medium text-card-foreground">{t("pages.presells.faviconLead")}</span>
                  {t("pages.presells.faviconBefore")}
                  <span className="font-medium text-foreground/90">{t("pages.presells.faviconDomain")}</span>
                  {t("pages.presells.faviconMid")}{" "}
                  <span className="font-medium text-foreground/90">{t("pages.presells.faviconEditor")}</span>
                  {t("pages.presells.faviconAfter")}
                </p>
              </div>
            ) : null}

            {!isEditing ? (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/50">
                {creatorStep > 1 ? (
                  <Button type="button" variant="outline" onClick={goCreatorPrev} className="gap-1">
                    <ChevronLeft className="h-4 w-4" />
                    {t("common.previous")}
                  </Button>
                ) : null}
                {creatorStep < 3 ? (
                  <Button type="button" onClick={goCreatorNext} className="gap-1">
                    {t("common.next")}
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {(isEditing || creatorStep === 3) && (
          <>
            {trackingEmbedScript ? (
              <div className="rounded-lg border border-border/50 bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
                <span className="font-medium text-card-foreground">{t("pages.presells.trackingLead")} </span>
                {t("pages.presells.trackingBody")}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border/60 bg-muted/15 px-4 py-3 text-xs text-muted-foreground">
                {t("pages.presells.trackingSignIn")}
              </div>
            )}

            <PresellTrackingHealthPanel
              configSettings={configSettings}
              trackingEmbedScript={trackingEmbedScript}
              affiliateLink={effectiveAffiliateLink}
              publishedPageId={editingId}
              publicPageUrl={
                editingId
                  ? getPublicPresellFullUrl(
                      customDomains,
                      formData.customDomainId || null,
                      editingPage?.id === editingId ? editingPage : { id: editingId },
                    )
                  : null
              }
              campaignName={presellAdsCampaignName(formData.pageName, formData.pageSlug)}
            />

            {(isEditing || creatorStep === 3) && (
              <PresellAdsCompliancePanel
                presellId={editingId}
                configSettings={configSettings}
                setConfigSettings={setConfigSettings}
                lockIdentityFromSource={formData.generationNiche === "white"}
              />
            )}

            {isEditing ? <PresellSingleKpiStrip presellId={editingId} /> : null}

            {isEditing &&
            formData.generationNiche === "white" &&
            (formData.importPresentation === "mirror" ||
              formData.importPresentation === "firstFold") ? (
              <>
              <PresellMirrorHealthBanner
                mirrorHtmlLength={mirrorHtmlDraft.length}
                importPresentation={formData.importPresentation}
                mobilePreview={mirrorMobilePreview}
                onMobilePreviewChange={setMirrorMobilePreview}
              />
              <MirrorHtmlEditor
                value={mirrorHtmlDraft}
                onChange={setMirrorHtmlDraft}
                visualPreviewRef={mirrorVisualPreviewRef}
                mobilePreview={mirrorMobilePreview}
                reimportBusy={mirrorReimportBusy}
                onReimport={async () => {
                  const url = formData.productLink.trim() || formData.affiliateLink.trim();
                  if (!/^https?:\/\//i.test(url)) {
                    toast.error(t("pages.presells.toastReimportUrl"));
                    return;
                  }
                  setMirrorReimportBusy(true);
                  try {
                    const { data, error } = await presellService.importFromUrl({
                      product_url: url,
                      language: formData.language,
                      generation_niche: formData.generationNiche,
                      affiliate_link: formData.affiliateLink.trim() || undefined,
                    });
                    if (error || !data) {
                      toast.error(error || t("pages.presells.toastReimportFail"));
                      return;
                    }
                    const mirror =
                      typeof data.import_mirror_src_doc === "string" ? data.import_mirror_src_doc : "";
                    if (mirror.length < 200) {
                      toast.warning(t("pages.presells.toastReimportNoMirror"));
                      return;
                    }
                    const lang = presellLanguageFromImport(
                      normalizePresellLocale(formData.language),
                      data.detected_language,
                      data.detected_language_confidence,
                    );
                    if (lang !== formData.language) {
                      updateField("language", lang);
                      toast.message(`Idioma da página: ${lang}`, { duration: 4000 });
                    }
                    setMirrorHtmlDraft(mirror);
                    toast.success(t("pages.presells.toastMirrorUpdated"));
                  } catch (e) {
                    toastErrorFromCatch(e, t("pages.presells.toastReimportFail"));
                  } finally {
                    setMirrorReimportBusy(false);
                  }
                }}
              />
              </>
            ) : isEditing &&
              formData.generationNiche === "white" &&
              formData.importPresentation === "essentials" ? (
              <div className="rounded-lg border border-primary/20 bg-primary/[0.04] px-4 py-3 text-sm text-muted-foreground leading-relaxed">
                {t("pages.presells.essentialsEditorHint")}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  disabled={mirrorReimportBusy}
                  onClick={async () => {
                    const url = formData.productLink.trim() || formData.affiliateLink.trim();
                    if (!/^https?:\/\//i.test(url) || !editingId) {
                      toast.error(t("pages.presells.toastReimportUrl"));
                      return;
                    }
                    setMirrorReimportBusy(true);
                    try {
                      const { data, error } = await presellService.importFromUrl({
                        product_url: url,
                        language: formData.language,
                        generation_niche: formData.generationNiche,
                        affiliate_link: formData.affiliateLink.trim() || undefined,
                      });
                      if (error || !data) {
                        toast.error(error || t("pages.presells.toastReimportFail"));
                        return;
                      }
                      const isDiscount = formData.presellType === "desconto";
                      const patch = essentialsFieldsFromImport(data as Record<string, unknown>, {
                        isDiscount,
                      });
                      const { data: full, error: fullErr } = await presellService.getById(editingId);
                      if (fullErr) {
                        toast.error(fullErr);
                        return;
                      }
                      const prev = (full?.content || {}) as Record<string, unknown>;
                      const nextContent: Record<string, unknown> = {
                        ...prev,
                        ...patch,
                        importPresentation: "essentials",
                        importMode: "template",
                      };
                      delete nextContent.importMirrorSrcDoc;
                      delete nextContent.import_mirror_src_doc;
                      const lang = presellLanguageFromImport(
                        normalizePresellLocale(formData.language),
                        data.detected_language,
                        data.detected_language_confidence,
                      );
                      if (lang !== formData.language) updateField("language", lang);
                      await updateMutation.mutateAsync({
                        id: editingId,
                        data: {
                          title: patch.title || formData.pageName,
                          content: nextContent,
                          language: lang,
                        },
                      });
                      setMirrorHtmlDraft("");
                      if (patch.title) updateField("pageName", patch.title);
                      toast.success(t("pages.presells.toastEssentialsRefreshed"));
                    } catch (e) {
                      toastErrorFromCatch(e, t("pages.presells.toastReimportFail"));
                    } finally {
                      setMirrorReimportBusy(false);
                    }
                  }}
                >
                  {t("pages.presells.refreshEssentialsFromUrl")}
                </Button>
              </div>
            ) : null}

            <div className="space-y-2">
              <PresellAdvancedTrackingCollapsible
                open={advancedSettingsOpen}
                onOpenChange={setAdvancedSettingsOpen}
                configSettings={configSettings}
                setConfigSettings={setConfigSettings}
                trackingEmbedScript={trackingEmbedScript}
                surface="dashboard"
              />
            </div>

            <PresellPublishReadiness
              items={buildPublishReadinessFromPresell({
                status: editingPage?.status ?? "draft",
                affiliateLink: formData.affiliateLink,
                mirrorHtml: mirrorHtmlDraft || undefined,
                customDomainId: formData.customDomainId || editingPage?.custom_domain_id || null,
                publicUrl: editingPage
                  ? getPublicPresellFullUrl(customDomains, editingPage.custom_domain_id, editingPage)
                  : presellUrlPreview.fullUrl || null,
                customDomainHttpsPending: isCustomDomainHttpsPendingForPresell(
                  customDomains,
                  formData.customDomainId || editingPage?.custom_domain_id || null,
                ),
                importPresentation: formData.importPresentation,
                affiliateDisclosure: String(configSettings.affiliateDisclosure ?? ""),
                marketCountry: String(configSettings.marketCountry ?? ""),
              })}
            />

            {(() => {
              const kit = readBrandKitPro();
              const imgs = Array.isArray((editingPage?.content as { productImages?: unknown } | undefined)?.productImages)
                ? ((editingPage!.content as { productImages: unknown[] }).productImages.length)
                : 0;
              const elite = buildEliteQualityBar({
                niche: formData.generationNiche,
                affiliateLink: formData.affiliateLink,
                mirrorHtml: mirrorHtmlDraft || undefined,
                status: editingPage?.status ?? "draft",
                customDomainId: formData.customDomainId || editingPage?.custom_domain_id || null,
                publicUrl: editingPage
                  ? getPublicPresellFullUrl(customDomains, editingPage.custom_domain_id, editingPage)
                  : presellUrlPreview.fullUrl || null,
                businessName: String(configSettings.businessName ?? ""),
                contactEmail: String(configSettings.contactEmail ?? ""),
                brandKitName: kit.brandName,
                hasAffiliateDisclosure: Boolean(configSettings.affiliateDisclosure),
                showAffiliateTrustFooter: configSettings.showAffiliateTrustFooter === true,
                productImagesCount: imgs,
              });
              return (
                <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">{t("pages.presells.eliteQuality")}</p>
                    <span
                      className={`text-[11px] tabular-nums font-medium ${
                        elite.ready ? "text-emerald-600" : "text-muted-foreground"
                      }`}
                    >
                      {elite.score}%
                    </span>
                  </div>
                  <ul className="space-y-1">
                    {elite.items
                      .filter((i) => !["published", "domain"].includes(i.id))
                      .slice(0, 5)
                      .map((i) => (
                        <li key={i.id} className="flex justify-between gap-2 text-[11px]">
                          <span className={i.ok ? "text-muted-foreground" : "text-foreground"}>{i.label}</span>
                          <span className="tabular-nums shrink-0">{i.ok ? "OK" : "—"}</span>
                        </li>
                      ))}
                  </ul>
                </div>
              );
            })()}

            <Button
              onClick={handleSave}
              disabled={createMutation.isPending || updateMutation.isPending || isSavingPage}
              className="w-full sm:w-auto gradient-primary border-0 text-primary-foreground hover:opacity-90"
            >
              {createMutation.isPending || updateMutation.isPending || isSavingPage
                ? isEditing
                  ? t("pages.presells.saving")
                  : t("pages.presells.generatingPage")
                : isEditing
                  ? t("pages.presells.saveChanges")
                  : t("pages.presells.createFullPage")}
            </Button>
          </>
        )}
      </div>
    );
  }

  if (isLoading) return <LoadingState message={t("pages.presells.loading")} />;
  if (isError) return <ErrorState message={t("pages.presells.loadError")} onRetry={() => refetch()} />;

  if (pages.length === 0 && !isMetricsView) {
    return (
      <EmptyState
        title={t("pages.presells.empty")}
        description={t("pages.presells.emptyDesc")}
        actionLabel={canWritePresells ? t("pages.presells.create") : undefined}
        onAction={canWritePresells ? () => navigate("/presells/nova") : undefined}
        secondaryActionLabel={canWritePresells ? t("pages.presells.quickForm") : undefined}
        secondaryOnAction={
          canWritePresells
            ? () => {
                resetForm({ presetCustomDomain: true });
                setShowCreator(true);
              }
            : undefined
        }
        icon={<FileText className="h-8 w-8 text-muted-foreground" />}
      />
    );
  }

  if (abaInUrl) {
    return (
      <div className={cn(APP_PAGE_SHELL, "space-y-6")}>
        <PageHeader
          title={t("pages.presells.scriptMetrics")}
          description={t("pages.presells.scriptMetricsDesc")}
          actions={
            <Button variant="outline" asChild className="gap-1">
              <Link to="/presells">
                <ChevronLeft className="h-4 w-4" />
                {t("pages.presells.backToPresells")}
              </Link>
            </Button>
          }
        />

        <Tabs
          value={abaInUrl}
          onValueChange={(v) => onAnalyticsTabChange(v as PresellDashAnalyticsTab)}
          className="w-full"
        >
          <TabsList className="grid h-auto w-full grid-cols-1 gap-1.5 p-1 sm:inline-flex sm:h-auto sm:min-h-10 sm:w-auto sm:grid-cols-none">
            <TabsTrigger
              value="rastreamento"
              className="whitespace-normal px-3 py-2.5 text-left text-xs leading-snug sm:max-w-[20rem] sm:text-center sm:text-sm sm:py-2"
            >
              {t("pages.presells.tabTracking")}
            </TabsTrigger>
            <TabsTrigger
              value="pais"
              className="whitespace-normal px-3 py-2.5 text-left text-xs leading-snug sm:text-center sm:text-sm sm:py-2"
            >
              {t("pages.presells.tabCountry")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="rastreamento" className="mt-4 outline-none">
            <PresellRastreamentoScriptCard
              startDate={dashFrom}
              endDate={dashTo}
              onApply={({ from, to }) => {
                setDashFrom(from);
                setDashTo(to);
              }}
              query={presellAnalyticsQuery}
            />
          </TabsContent>
          <TabsContent value="pais" className="mt-4 outline-none">
            <PresellCliquesPorPaisCard
              startDate={dashFrom}
              endDate={dashTo}
              onApply={({ from, to }) => {
                setDashFrom(from);
                setDashTo(to);
              }}
              periodLabel={analyticsPeriodLabel}
              query={presellAnalyticsQuery}
            />
          </TabsContent>
        </Tabs>
      </div>
    );
  }

  return (
    <div className={cn(PRO_PAGE_SHELL, "space-y-5")}>
      <ProPageHeader
        title={t("pages.presells.title")}
        subtitle={t("pages.presells.subtitle")}
        actions={
          canWritePresells ? (
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              <Button onClick={() => navigate("/presells/nova")} className="gap-2 gradient-primary border-0 text-primary-foreground hover:opacity-90">
                <Plus className="h-4 w-4" /> {t("pages.presells.create")}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  resetForm({ presetCustomDomain: true });
                  setShowCreator(true);
                }}
                className="gap-2"
              >
                {t("pages.presells.quickForm")}
              </Button>
              <Button variant="outline" onClick={() => navigate("/presell/builder")} className="gap-2">
                {t("pages.presells.manualEditor")}
              </Button>
            </div>
          ) : null
        }
      />

      {isAdmin ? (
        <div className="rounded-xl border border-border/50 bg-muted/25 px-4 py-4 sm:px-5 text-sm text-muted-foreground space-y-2">
          <p className="font-medium text-card-foreground">{t("pages.presells.whyTitle")}</p>
          <p>{t("pages.presells.whyBody")}</p>
          <p className="text-xs border-t border-border/50 pt-3 mt-3">
            <span className="font-medium text-card-foreground">{t("pages.presells.whyNote")}</span>
            {t("pages.presells.whyNoteBody")}
          </p>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl border border-border/50 bg-card p-3 sm:p-4">
        <p className="text-sm text-muted-foreground shrink-0">{fill(t("pages.presells.pagesFound"), { n: filteredPages.length })}</p>
        <Input
          placeholder={t("pages.presells.searchPlaceholder")}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="w-full min-w-0 sm:max-w-xs md:max-w-sm sm:ml-auto"
        />
      </div>

      <p className="text-xs text-muted-foreground rounded-lg border border-border/50 bg-muted/20 px-3 py-2 leading-relaxed">
        <span className="font-medium text-card-foreground">{t("pages.presells.adsUrlHintLead")}</span>
        {fill(t("pages.presells.adsUrlHint"), {
          final: t("pages.createPresell.copyFinalUrl"),
          suffix: t("pages.createPresell.copyUrlSuffix"),
          more: t("pages.presells.moreActions"),
        })}
      </p>

      <div className="bg-card rounded-xl shadow-card border border-border/50 overflow-x-auto">
        <div className="hidden lg:grid grid-cols-[minmax(9rem,1.1fr)_minmax(8rem,0.8fr)_minmax(16rem,1.6fr)_7rem_auto] gap-3 border-b border-border bg-muted/30 px-4 py-3 text-sm font-medium text-muted-foreground">
          <span>{t("pages.presells.colName")}</span>
          <span>{t("pages.presells.colType")}</span>
          <span>{t("pages.presells.colPublicLink")}</span>
          <span>{t("pages.presells.colStatus")}</span>
          <span className="justify-self-end">
            <Settings className="h-4 w-4 inline" />
          </span>
        </div>
        <div className="divide-y divide-border/50">
              {filteredPages.map((page) => (
                <div
                  key={page.id}
                  className="grid gap-3 px-4 py-3 hover:bg-muted/20 transition-colors lg:grid-cols-[minmax(9rem,1.1fr)_minmax(8rem,0.8fr)_minmax(16rem,1.6fr)_7rem_auto] lg:items-start"
                >
                  <div className="min-w-0">
                    <span className="inline-flex max-w-full items-center px-3 py-1 rounded-md bg-primary text-primary-foreground text-xs font-medium break-words">
                      {page.title}
                    </span>
                  </div>
                  <div className="text-muted-foreground text-sm">
                    {canWritePresells ? (
                      <button
                        type="button"
                        onClick={() => startEditPresell(page)}
                        className="text-left hover:text-foreground hover:underline underline-offset-2 transition-colors"
                        title={t("pages.presells.changeType")}
                      >
                        {getPresellTypeLabel(page.type)}
                      </button>
                    ) : (
                      getPresellTypeLabel(page.type)
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-col gap-1">
                      {(() => {
                        const lander = getPublicPresellFullUrl(customDomains, page.custom_domain_id, page);
                        return lander ? (
                          <code className="text-[11px] sm:text-xs text-primary break-words leading-snug">{lander}</code>
                        ) : (
                          <span className="text-[11px] sm:text-xs text-amber-600 dark:text-amber-400 leading-snug">
                            {PUBLIC_DOMAIN_REQUIRED_MESSAGE}
                          </span>
                        );
                      })()}
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] text-muted-foreground">slug: /{page.slug}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyAdsPart(page, "final")}
                          className="text-xs px-2 py-0.5 rounded bg-success/10 text-success font-medium hover:bg-success/20 transition-colors inline-flex items-center gap-1"
                          title={t("pages.createPresell.finalUrlFieldLabel")}
                        >
                          {copiedKey === `${page.id}:final` ? (
                            <>
                              <Check className="h-3 w-3" /> {t("common.copied")}
                            </>
                          ) : (
                            t("pages.createPresell.copyFinalUrl")
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyAdsPart(page, "suffix")}
                          className="text-xs px-2 py-0.5 rounded bg-primary/10 text-primary font-medium hover:bg-primary/20 transition-colors inline-flex items-center gap-1"
                          title={t("pages.createPresell.finalUrlSuffixFieldLabel")}
                        >
                          {copiedKey === `${page.id}:suffix` ? (
                            <>
                              <Check className="h-3 w-3" /> {t("common.copied")}
                            </>
                          ) : (
                            t("pages.createPresell.copyUrlSuffix")
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                  <div>
                    {canWritePresells ? (
                      <button
                        type="button"
                        onClick={() => toggleStatus(page)}
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium cursor-pointer ${page.status === "published" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}
                      >
                        {page.status === "published" ? t("pages.presells.statusPublished") : page.status === "draft" ? t("pages.presells.statusDraft") : t("pages.presells.statusPaused")}
                      </button>
                    ) : (
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${page.status === "published" ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"}`}
                      >
                        {page.status === "published" ? t("pages.presells.statusPublished") : page.status === "draft" ? t("pages.presells.statusDraft") : t("pages.presells.statusPaused")}
                      </span>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center justify-start lg:justify-end gap-1 flex-wrap">
                      {canWritePresells ? (
                        <button
                          type="button"
                          onClick={() => startEditPresell(page)}
                          className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                          title={t("pages.presells.changeType")}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      ) : null}
                      {canWritePresells ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/presell/builder/${page.id}`)}
                          className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                          title={t("pages.presells.editLayout")}
                        >
                          <LayoutGrid className="h-4 w-4" />
                        </button>
                      ) : null}
                      <a
                        href={
                          getPublicPresellFullUrl(customDomains, page.custom_domain_id, page) ||
                          /** Sem domínio público: abre o preview privado do dono (exige sessão). */
                          ownerPresellPreviewPath(page.id)
                        }
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                        title={
                          page.status === "published"
                            ? t("pages.presells.openPublic")
                            : t("pages.presells.publishToOpen")
                        }
                      >
                        <Eye className="h-4 w-4" />
                      </a>
                      {page.status === "published" && canAdvertiseDpilot ? (
                        <button
                          type="button"
                          onClick={() => navigate(dpilotAdsHandoffHref(adsFinalUrlForPage(page)))}
                          className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                          title={t("pages.presells.advertise")}
                        >
                          <Megaphone className="h-4 w-4" />
                        </button>
                      ) : null}
                      {canWritePresells ? (
                        <button
                          type="button"
                          onClick={() => {
                            void (async () => {
                              try {
                                const res = await duplicateMutation.mutateAsync(page.id);
                                if (res.data) await startEditPresell(res.data);
                              } catch {
                                /* toast no onError */
                              }
                            })();
                          }}
                          className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                          title={t("pages.presells.duplicate")}
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                      ) : null}
                      {canWritePresells ? (
                        <button
                          type="button"
                          onClick={() => handleDelete(page.id)}
                          className="p-1.5 rounded-lg hover:bg-destructive/10 transition-colors text-muted-foreground hover:text-destructive"
                          title={t("common.delete")}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="p-1.5 rounded-lg hover:bg-muted transition-colors text-muted-foreground hover:text-foreground"
                            title={t("pages.presells.moreActions")}
                            aria-label={t("pages.presells.moreActions")}
                          >
                            <MoreHorizontal className="h-4 w-4" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          {canWritePresells ? (
                            <DropdownMenuItem onClick={() => startEditPresell(page)}>
                              <Pencil className="mr-2 h-4 w-4" />
                              {t("pages.presells.changeType")}
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuItem
                            disabled={htmlExportBusyId === page.id}
                            onClick={() => void handleCopyHtml(page)}
                          >
                            <Code2 className="mr-2 h-4 w-4" />
                            {t("pages.presells.copyHtmlWidget")}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={htmlExportBusyId === page.id}
                            onClick={() => void handleDownloadFullHtml(page)}
                          >
                            <Download className="mr-2 h-4 w-4" />
                            {t("pages.presells.downloadHtml")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </div>
              ))}
              {filteredPages.length === 0 && (
                <p className="text-center text-muted-foreground py-8">
                  {fill(t("pages.presells.searchNone"), { q: searchTerm })}
                </p>
              )}
        </div>
      </div>

      <AlertDialog open={deleteConfirmId != null} onOpenChange={(o) => !o && setDeleteConfirmId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("pages.presells.deleteTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("pages.presells.deleteDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteConfirmId) deleteMutation.mutate(deleteConfirmId);
                setDeleteConfirmId(null);
              }}
            >
              {t("common.delete")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
