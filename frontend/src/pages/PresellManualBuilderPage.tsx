import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { fill } from "@/i18n";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Settings2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  OFFER_MARKET_OPTIONS,
  normalizeOfferMarket,
  readOfferMarketFromContent,
  type OfferMarketCode,
} from "@/lib/offerMarket";
import { PresellBuilderEmbedProvider } from "@/contexts/PresellBuilderEmbedContext";
import { useAuth } from "@/contexts/AuthContext";
import { resolveTrackApiBaseForPanelEmbed } from "@/lib/apiOrigin";
import { tenantQueryKey } from "@/lib/tenantQueryKey";
import { userCanEditPresellCustomHtml, userCanWritePresells } from "@/lib/workspaceCapabilities";
import { buildClickoraEmbedScriptHtml } from "@/lib/clickoraEmbedScript";
import { mergeClickoraTrackingIntoHeader } from "@/lib/presellTrackingMerge";
import { computePresellTrackingHealth } from "@/lib/presellTrackingHealth";
import { buildGoogleAdsPresellCopyUrl, presellAdsCampaignName } from "@/lib/googleAdsPresellUrl";
import {
  parsePresellBuilderPageDocument,
  parsePresellEditorWorkingDocument,
  pickPresellEditorDocument,
} from "@/lib/presellBuilderContent";
import {
  applyPresellPageLanguageToCookieWidgets,
  buildEditablePageDocument,
  pointOfferButtonsAt,
} from "@/lib/presellVisualEdit";
import { ensurePresellPageDocumentTitles } from "@/lib/presellPageDocumentTitles";
import {
  expandMonolithicHtmlDocument,
  isMonolithicHtmlFold,
} from "@/lib/mirrorHtmlToEditableWidgets";
import type { PageDocument } from "@/page-builder/types";
import {
  DEFAULT_PRESELL_CONFIG_SETTINGS,
  hydratePresellConfigSettings,
  type PresellConfigSettings,
} from "@/lib/presellConfigDefaults";
import { PresellAdvancedTrackingCollapsible } from "@/components/presell/PresellAdvancedTrackingCollapsible";
import { PresellTrackingHealthPanel } from "@/components/presell/PresellTrackingHealthPanel";
import {
  adsHostname,
  getPublicPresellFullUrl,
  hasPublicPresellOrigin,
  listVerifiedHostingDomains,
  PUBLIC_DOMAIN_REQUIRED_MESSAGE,
  resolveDefaultCustomDomainIdForAccount,
} from "@/lib/publicPresellOrigin";
import { setPageBuilderStorageKey, useBuilder } from "@/page-builder/store";
import { identityFromPresellContent } from "@/page-builder/pageIdentity";
import { PRESELL_CREATION_LANGUAGES, normalizePresellLocale, type PresellLocaleKey } from "@/lib/presellUiStrings";
import { PresellPublicLocaleProvider } from "@/lib/presellPublicLocale";
import { presellService } from "@/services/presellService";
import { customDomainService } from "@/services/customDomainService";
import type { Presell } from "@/types/api";
import "@/page-builder/page-builder-theme.css";
import {
  EditorChromeThemeProvider,
  useEditorChromeThemeContext,
} from "@/page-builder/EditorChromeThemeContext";

const PageEditor = lazy(() =>
  import("@/page-builder/components/PageEditor").then((m) => ({ default: m.PageEditor })),
);

function readVisualDraft(key: string): PageDocument | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const doc = JSON.parse(raw) as PageDocument;
    if (!doc || !Array.isArray(doc.sections) || doc.sections.length === 0) return null;
    return doc;
  } catch {
    return null;
  }
}

function sanitizeSlug(raw: string): string {
  const s = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_-]/g, "");
  return s || "pagina";
}

export default function PresellManualBuilderPage() {
  const { t } = useAppLocale();
  const { id: routeId } = useParams<{ id?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const tenantKey = tenantQueryKey(user);
  const canEditCustomHtml = userCanEditPresellCustomHtml(user);
  const canEditCustomHtmlRef = useRef(canEditCustomHtml);
  canEditCustomHtmlRef.current = canEditCustomHtml;

  useEffect(() => {
    useBuilder.setState({ canEditCustomHtml });
    return () => useBuilder.setState({ canEditCustomHtml: true });
  }, [canEditCustomHtml]);

  const [editorReady, setEditorReady] = useState(false);
  const [slugDraft, setSlugDraft] = useState("");
  const [language, setLanguage] = useState<PresellLocaleKey>("pt-BR");
  const [offerMarket, setOfferMarket] = useState<"" | OfferMarketCode>("");
  const [category, setCategory] = useState("sem");
  /** Live pública desactualizada: wizard ainda não publicado neste editor, ou canvas ≠ pageDocument. */
  const [awaitingVisualPublish, setAwaitingVisualPublish] = useState(false);
  const [affiliateDraft, setAffiliateDraft] = useState("");
  const loadedOfferRef = useRef("");
  const [customDomainId, setCustomDomainId] = useState("");
  const [configSettings, setConfigSettings] = useState<PresellConfigSettings>(() => ({
    ...DEFAULT_PRESELL_CONFIG_SETTINGS,
  }));
  const [advancedSettingsOpen, setAdvancedSettingsOpen] = useState(true);
  const [publishDrawer, setPublishDrawer] = useState(false);

  const contentRef = useRef<Record<string, unknown>>({});
  const pageTypeRef = useRef("builder");
  /** JSON do `pageDocument` live (após Publish) — autosave não o actualiza. */
  const publishedDocJsonRef = useRef("");
  const pageStatusRef = useRef<string>("draft");
  const lastCloudDocJsonRef = useRef("");
  const lastCloudSettingsJsonRef = useRef("");
  const lastSlugRef = useRef("");
  const lastCategoryRef = useRef("sem");
  const lastCustomDomainRef = useRef("");
  const lastOfferMarketRef = useRef<"" | OfferMarketCode>("");
  const [cloudAutosaveStatus, setCloudAutosaveStatus] = useState<
    "idle" | "pending" | "saving" | "saved" | "error"
  >("idle");
  const [lastCloudSavedAt, setLastCloudSavedAt] = useState<number | null>(null);
  const draftBootstrapRef = useRef(false);
  const cloudInflightRef = useRef(false);
  const prevLanguageRef = useRef<PresellLocaleKey | null>(null);

  const { data: customDomains = [] } = useQuery({
    queryKey: ["custom-domain", tenantKey],
    queryFn: async () => {
      const { data, error } = await customDomainService.list();
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: !!tenantKey,
    staleTime: 60_000,
  });

  const verifiedHostingDomains = listVerifiedHostingDomains(customDomains);
  const hasVerifiedCustomDomain = verifiedHostingDomains.length > 0;

  const builderPageName = useBuilder((s) => s.doc.name);

  const publicPresellTestUrl = useMemo(() => {
    if (!routeId) return null;
    return getPublicPresellFullUrl(customDomains, customDomainId || null, {
      id: routeId,
      slug: slugDraft,
      type: pageTypeRef.current || "builder",
    });
  }, [routeId, customDomains, customDomainId, slugDraft]);

  const adsCampaignName = useMemo(
    () => presellAdsCampaignName(builderPageName, slugDraft),
    [builderPageName, slugDraft],
  );

  const trackingEmbedScript = useMemo(() => {
    const uid = user?.id;
    if (!uid) return "";
    const apiBase = resolveTrackApiBaseForPanelEmbed(customDomains, publicPresellTestUrl);
    return buildClickoraEmbedScriptHtml({
      apiBase,
      userId: uid,
      ...(routeId ? { presellId: routeId } : {}),
    });
  }, [user?.id, customDomains, publicPresellTestUrl, routeId]);

  const trackingHealthScore = useMemo(
    () =>
      computePresellTrackingHealth({
        configSettings,
        hasTrackingEmbedScript: Boolean(trackingEmbedScript?.trim()),
        affiliateLinkTrimmed: affiliateDraft.trim(),
        hasPublishedPageId: Boolean(routeId),
      }).readyScore,
    [configSettings, trackingEmbedScript, affiliateDraft, routeId],
  );

  useEffect(() => {
    setConfigSettings((prev) => {
      const header = String(prev.headerCode ?? "");
      const next = mergeClickoraTrackingIntoHeader(header, trackingEmbedScript);
      if (next === header) return prev;
      return { ...prev, headerCode: next };
    });
  }, [trackingEmbedScript]);

  useEffect(() => {
    const uid = user?.id || "anon";
    setPageBuilderStorageKey(routeId ? `clickora:builder:${routeId}` : `clickora:builder:draft:${uid}`);
  }, [routeId, user?.id]);

  useEffect(() => {
    let cancelled = false;
    setEditorReady(false);

    const run = async () => {
      if (!routeId) {
        useBuilder.getState().reset();
        const doc = useBuilder.getState().doc;
        if (!cancelled) {
          setSlugDraft(sanitizeSlug(doc.name));
          setLanguage("pt-BR");
          setOfferMarket("");
          lastOfferMarketRef.current = "";
          setAffiliateDraft("");
          setConfigSettings({ ...DEFAULT_PRESELL_CONFIG_SETTINGS });
          lastCloudSettingsJsonRef.current = "";
          setEditorReady(true);
        }
        return;
      }

      const { data, error } = await presellService.getById(routeId);
      if (cancelled) return;
      if (error || !data) {
        toast.error(error || t("pages.manualBuilder.loadError"));
        navigate("/presells", { replace: true });
        return;
      }
      const c = (data.content || {}) as Record<string, unknown>;
      contentRef.current = { ...c };
      pageTypeRef.current = data.type || "builder";
      const storageKey = `clickora:builder:${routeId}`;
      setPageBuilderStorageKey(storageKey);
      const publishedDoc = parsePresellBuilderPageDocument(c);
      const workingDoc = parsePresellEditorWorkingDocument(c);
      const localDoc = readVisualDraft(storageKey);
      let doc = pickPresellEditorDocument({
        published: publishedDoc,
        working: workingDoc,
        local: localDoc,
      });
      if (!doc) {
        doc = buildEditablePageDocument({
          title: data.title,
          type: data.type,
          videoUrl: data.video_url,
          language: data.language,
          content: c,
        });
      }
      // HTML monolítico → expandir em blocos editáveis (títulos, imagens, botões, texto).
      // Sem permissão de HTML não converte: os fragmentos gerados seriam HTML novo e o servidor recusaria a gravação.
      if (
        doc &&
        canEditCustomHtmlRef.current &&
        isMonolithicHtmlFold(doc) &&
        doc.settings?.htmlFoldMode !== "faithful"
      ) {
        const expanded = expandMonolithicHtmlDocument(doc);
        if (expanded !== doc) {
          doc = { ...expanded, settings: { ...expanded.settings, htmlFoldMode: "blocks" } };
          toast.message(t("pages.manualBuilder.convertedBlocks"));
        } else if (typeof c.importMirrorSrcDoc === "string" && c.importMirrorSrcDoc.length > 800) {
          const rebuilt = buildEditablePageDocument({
            title: data.title,
            type: data.type,
            videoUrl: data.video_url,
            language: data.language,
            content: c,
          });
          if (rebuilt.settings?.htmlFoldMode === "blocks" || !isMonolithicHtmlFold(rebuilt)) {
            doc = rebuilt;
            toast.message(t("pages.manualBuilder.convertedBlocks"));
          }
        }
      }
      pageStatusRef.current = data.status || "draft";
      publishedDocJsonRef.current = publishedDoc ? JSON.stringify(publishedDoc) : "";
      const canvasJson = JSON.stringify(doc);
      // Wizard ainda sem Publish visual → live regenera/antigo. Depois do Publish, só se canvas ≠ pageDocument.
      const needsFirstVisualPublish =
        data.type !== "builder" &&
        c.manualVisualEdit !== true &&
        c.manual_visual_edit !== true;
      const publishedOutOfSync =
        pageStatusRef.current === "published" &&
        Boolean(publishedDocJsonRef.current) &&
        canvasJson !== publishedDocJsonRef.current;
      setAwaitingVisualPublish(needsFirstVisualPublish || publishedOutOfSync);
      if (!doc || !Array.isArray(doc.sections)) {
        toast.error(t("pages.manualBuilder.docInvalid"));
        navigate("/presells", { replace: true });
        return;
      }
      doc = ensurePresellPageDocumentTitles(doc, c, data.title);
      useBuilder.getState().hydrateDocument(doc, {
        identity: identityFromPresellContent(c, doc, data.title),
      });
      lastCloudDocJsonRef.current = JSON.stringify(useBuilder.getState().doc);
      const hydrated = hydratePresellConfigSettings(data.settings as Record<string, unknown>);
      setSlugDraft(data.slug);
      lastSlugRef.current = data.slug || "";
      setCategory(data.category || "sem");
      lastCategoryRef.current = data.category || "sem";
      setLanguage(normalizePresellLocale(data.language));
      const hydratedMarket = readOfferMarketFromContent(c) ?? "";
      setOfferMarket(hydratedMarket);
      lastOfferMarketRef.current = hydratedMarket;
      setAffiliateDraft(String(c.affiliateLink ?? ""));
      loadedOfferRef.current = String(c.affiliateLink ?? "");
      setCustomDomainId(data.custom_domain_id ?? "");
      lastCustomDomainRef.current = data.custom_domain_id ?? "";
      setConfigSettings(hydrated);
      lastCloudSettingsJsonRef.current = JSON.stringify(hydrated);
      setEditorReady(true);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [routeId, navigate]);

  useEffect(() => {
    if (routeId) return;
    if (!hasVerifiedCustomDomain) return;
    setCustomDomainId((prev) => prev || resolveDefaultCustomDomainIdForAccount(customDomains) || "");
  }, [routeId, hasVerifiedCustomDomain, customDomains]);

  /** Idioma da barra → widgets cookies com «seguir página» (pré-visualização + gravação). */
  useEffect(() => {
    if (!editorReady) return;
    if (prevLanguageRef.current === null) {
      prevLanguageRef.current = language;
      return;
    }
    if (prevLanguageRef.current === language) return;
    prevLanguageRef.current = language;
    const state = useBuilder.getState();
    const next = applyPresellPageLanguageToCookieWidgets(state.doc, language);
    if (JSON.stringify(next) !== JSON.stringify(state.doc)) {
      state.hydrateDocument(next, { identity: state.pageIdentity });
    }
  }, [language, editorReady]);

  const buildSettingsPayload = useCallback((): PresellConfigSettings => {
    return {
      ...configSettings,
      headerCode: mergeClickoraTrackingIntoHeader(
        String(configSettings.headerCode ?? ""),
        trackingEmbedScript,
      ),
    };
  }, [configSettings, trackingEmbedScript]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const slug = sanitizeSlug(slugDraft || useBuilder.getState().doc.name);
      const affiliate = affiliateDraft.trim();
      if (!slug) throw new Error(t("pages.manualBuilder.slugRequired"));
      if (!affiliate) {
        throw new Error(t("pages.manualBuilder.offerRequired"));
      }
      try {
        new URL(affiliate);
      } catch {
        throw new Error(t("pages.manualBuilder.offerInvalid"));
      }
      let doc = pointOfferButtonsAt(useBuilder.getState().doc, affiliate, loadedOfferRef.current);
      doc = ensurePresellPageDocumentTitles(doc, contentRef.current, useBuilder.getState().doc.name);
      const currentIdentity = useBuilder.getState().pageIdentity;
      useBuilder.getState().hydrateDocument(doc, {
        identity: {
          ...currentIdentity,
          ...identityFromPresellContent(contentRef.current, doc),
          offerHref: affiliate,
        },
      });
      loadedOfferRef.current = affiliate;

      const keepType = routeId ? pageTypeRef.current || "builder" : "builder";
      const content: Record<string, unknown> = {
        ...contentRef.current,
        pageDocument: doc,
        editorWorkingDocument: doc,
        affiliateLink: affiliate,
        /** Live pública deve preferir este documento (incl. black) em vez de regenerar o portal. */
        manualVisualEdit: true,
      };
      const normalizedOfferMarket = normalizeOfferMarket(offerMarketRef.current);
      if (normalizedOfferMarket) {
        content.offerMarket = normalizedOfferMarket;
      } else {
        delete content.offerMarket;
        delete content.offer_market;
      }
      lastOfferMarketRef.current = normalizedOfferMarket ?? "";
      contentRef.current = content;
      lastCloudDocJsonRef.current = JSON.stringify(doc);
      publishedDocJsonRef.current = JSON.stringify(doc);

      const payload: Partial<Presell> = {
        title: doc.name.trim() || t("pages.manualBuilder.defaultTitle"),
        slug,
        type: keepType,
        category,
        language,
        content,
        settings: buildSettingsPayload(),
        ...(hasVerifiedCustomDomain && customDomainId
          ? { custom_domain_id: customDomainId }
          : {}),
      };

      /** O domínio principal não serve presells públicas: sem domínio próprio não há onde publicar. */
      if (!hasPublicPresellOrigin(customDomains, customDomainId || null)) {
        throw new Error(PUBLIC_DOMAIN_REQUIRED_MESSAGE);
      }

      const complianceBlockedMessage = (row: {
        compliance_blocked?: boolean;
        compliance?: {
          error?: string;
          message?: string;
          critical_issues?: Array<{ name?: string; evidence?: string; remediation?: string }>;
        };
        message?: string;
      } | null) => {
        if (!row?.compliance_blocked) return null;
        const issues = (row.compliance?.critical_issues || [])
          .map((r) => (r.name || r.evidence || r.remediation || "").trim())
          .filter(Boolean)
          .slice(0, 4);
        const base =
          row.compliance?.error ||
          row.message ||
          t("pages.manualBuilder.publishBlocked");
        return issues.length ? `${base}: ${issues.join(" · ")}` : base;
      };

      if (routeId) {
        /**
         * Não forçar `draft` no PUT: páginas já no ar ficavam offline entre o update e o
         * toggleStatus (compliance pode demorar vários segundos) — inaceitável para media buyers.
         * Publicamos com status=published no mesmo PUT; só fazemos PATCH se ainda não estiver published.
         */
        const { data: updated, error } = await presellService.update(routeId, {
          ...payload,
          status: "published",
        });
        if (error) throw new Error(error);
        const blocked = complianceBlockedMessage(
          updated as Parameters<typeof complianceBlockedMessage>[0],
        );
        if (blocked) throw new Error(blocked);
        if (updated?.status === "published") return updated;
        const { data: published, error: pubErr } = await presellService.toggleStatus(routeId, "published");
        if (pubErr) throw new Error(pubErr);
        const patchBlocked = complianceBlockedMessage(
          published as Parameters<typeof complianceBlockedMessage>[0],
        );
        if (patchBlocked) throw new Error(patchBlocked);
        return published || updated;
      }
      const { data: created, error } = await presellService.create({
        ...payload,
        status: "published",
      });
      if (error) throw new Error(error);
      const createdRow = created as Parameters<typeof complianceBlockedMessage>[0] & Presell;
      const createBlocked = complianceBlockedMessage(createdRow);
      if (createBlocked) throw new Error(createBlocked);
      if (created?.id && created.status !== "published") {
        const { data: published, error: pubErr } = await presellService.toggleStatus(created.id, "published");
        if (pubErr) throw new Error(pubErr);
        const patchBlocked = complianceBlockedMessage(
          published as Parameters<typeof complianceBlockedMessage>[0],
        );
        if (patchBlocked) throw new Error(patchBlocked);
        return published || created;
      }
      return created;
    },
    onSuccess: async (saved) => {
      queryClient.invalidateQueries({ queryKey: ["presells"] });
      pageStatusRef.current = "published";
      setAwaitingVisualPublish(false);
      if (!saved?.id) {
        toast.success(t("pages.manualBuilder.published"));
        return;
      }
      if (saved.slug) {
        setSlugDraft(saved.slug);
        lastSlugRef.current = saved.slug;
      }
      /**
       * Texto de modelo ainda na página (instruções «Edit this…», testemunhos de exemplo): a página
       * já está no ar (publicação imediata), mas não dizemos «pronta a usar» nem copiamos o URL de
       * anúncios. Ficamos no editor para corrigir — com o id guardado, para o próximo Publicar atualizar
       * esta página em vez de criar outra.
       */
      const placeholders = (saved.placeholder_warnings ?? []).filter(Boolean);
      if (placeholders.length > 0) {
        toast.warning(t("pages.manualBuilder.placeholderTitle"), {
          description: `${t("pages.manualBuilder.placeholderBody")} ${placeholders.map((p) => `“${p}”`).join(", ")}`,
          duration: 20000,
        });
        if (!routeId) navigate(`/presell/builder/${saved.id}`, { replace: true });
        return;
      }
      const publicUrl = getPublicPresellFullUrl(
        customDomains,
        saved.custom_domain_id ?? customDomainId ?? null,
        saved,
      );
      const adsUrl = buildGoogleAdsPresellCopyUrl(
        publicUrl,
        presellAdsCampaignName(saved.title, saved.slug),
        "Google Ads",
      );
      toast.success(t("pages.manualBuilder.publishedReady"), {
        description: adsUrl,
        duration: 8000,
      });
      try {
        await navigator.clipboard.writeText(adsUrl);
      } catch {
        /* ignore */
      }
      navigate("/presells", { replace: true });
    },
    onError: (e) => {
      toast.error(e instanceof Error ? e.message : t("pages.manualBuilder.publishError"));
    },
  });

  const canSaveToAccount = userCanWritePresells(user);
  const affiliateDraftRef = useRef(affiliateDraft);
  affiliateDraftRef.current = affiliateDraft;
  const slugDraftRef = useRef(slugDraft);
  slugDraftRef.current = slugDraft;
  const languageRef = useRef(language);
  languageRef.current = language;
  const offerMarketRef = useRef(offerMarket);
  offerMarketRef.current = offerMarket;
  const categoryRef = useRef(category);
  categoryRef.current = category;
  const customDomainIdRef = useRef(customDomainId);
  customDomainIdRef.current = customDomainId;
  const buildSettingsPayloadRef = useRef(buildSettingsPayload);
  buildSettingsPayloadRef.current = buildSettingsPayload;

  const pushWorkingToCloud = useCallback(async (presellId: string, doc: PageDocument) => {
    const snapshot = JSON.stringify(doc);
    const settingsPayload = buildSettingsPayloadRef.current();
    const settingsSnap = JSON.stringify(settingsPayload);
    const slug = sanitizeSlug(slugDraftRef.current || useBuilder.getState().doc.name);
    const categorySnap = categoryRef.current;
    const domainSnap = customDomainIdRef.current;
    const offerMarketSnap = normalizeOfferMarket(offerMarketRef.current) ?? "";
    if (
      snapshot === lastCloudDocJsonRef.current &&
      settingsSnap === lastCloudSettingsJsonRef.current &&
      slug === lastSlugRef.current &&
      categorySnap === lastCategoryRef.current &&
      domainSnap === lastCustomDomainRef.current &&
      offerMarketSnap === lastOfferMarketRef.current
    ) {
      return true;
    }
    const affiliate =
      affiliateDraftRef.current.trim() || String(contentRef.current.affiliateLink ?? "");
    const content: Record<string, unknown> = {
      ...contentRef.current,
      editorWorkingDocument: doc,
      affiliateLink: affiliate || contentRef.current.affiliateLink,
    };
    if (offerMarketSnap) {
      content.offerMarket = offerMarketSnap;
    } else {
      delete content.offerMarket;
      delete content.offer_market;
    }
    setCloudAutosaveStatus("saving");
    const { data, error } = await presellService.update(presellId, {
      content,
      language: languageRef.current,
      settings: settingsPayload,
      slug,
      category: categorySnap,
      ...(hasVerifiedCustomDomain
        ? { custom_domain_id: domainSnap || null }
        : {}),
    });
    if (error) {
      setCloudAutosaveStatus("error");
      if (/slug/i.test(error)) toast.error(error);
      return false;
    }
    const slugLive = (data?.slug || slug).trim();
    if (slugLive && slugLive !== slugDraftRef.current) {
      setSlugDraft(slugLive);
    }
    queryClient.invalidateQueries({ queryKey: ["presells"] });
    lastCloudDocJsonRef.current = snapshot;
    lastCloudSettingsJsonRef.current = settingsSnap;
    lastSlugRef.current = slugLive || slug;
    lastCategoryRef.current = categorySnap;
    lastCustomDomainRef.current = domainSnap;
    lastOfferMarketRef.current = offerMarketSnap;
    contentRef.current = content;
    setLastCloudSavedAt(Date.now());
    setCloudAutosaveStatus("saved");
    if (
      pageStatusRef.current === "published" &&
      publishedDocJsonRef.current &&
      snapshot !== publishedDocJsonRef.current
    ) {
      setAwaitingVisualPublish(true);
    }
    return true;
  }, [hasVerifiedCustomDomain, queryClient]);

  const bootstrapDraftInCloud = useCallback(async (doc: PageDocument) => {
    if (draftBootstrapRef.current || cloudInflightRef.current) return;
    draftBootstrapRef.current = true;
    cloudInflightRef.current = true;
    setCloudAutosaveStatus("saving");
    const slug = sanitizeSlug(slugDraftRef.current || doc.name || "pagina");
    const affiliate = affiliateDraftRef.current.trim();
    const offerMarketSnap = normalizeOfferMarket(offerMarketRef.current) ?? "";
    const content: Record<string, unknown> = {
      ...contentRef.current,
      pageDocument: doc,
      editorWorkingDocument: doc,
      affiliateLink: affiliate || contentRef.current.affiliateLink || "",
    };
    if (offerMarketSnap) {
      content.offerMarket = offerMarketSnap;
    } else {
      delete content.offerMarket;
      delete content.offer_market;
    }
    const payload: Partial<Presell> = {
      title: doc.name.trim() || t("pages.manualBuilder.defaultTitle"),
      slug,
      type: "builder",
      category: categoryRef.current,
      language: languageRef.current,
      content,
      settings: buildSettingsPayloadRef.current(),
      status: "draft",
      ...(hasVerifiedCustomDomain && customDomainIdRef.current
        ? { custom_domain_id: customDomainIdRef.current }
        : {}),
    };
    const { data: created, error } = await presellService.create(payload);
    cloudInflightRef.current = false;
    if (error || !created?.id) {
      draftBootstrapRef.current = false;
      setCloudAutosaveStatus("error");
      return;
    }
    contentRef.current = content;
    lastCloudDocJsonRef.current = JSON.stringify(doc);
    lastCloudSettingsJsonRef.current = JSON.stringify(buildSettingsPayloadRef.current());
    pageTypeRef.current = "builder";
    setLastCloudSavedAt(Date.now());
    setCloudAutosaveStatus("saved");
    setPageBuilderStorageKey(`clickora:builder:${created.id}`);
    navigate(`/presell/builder/${created.id}`, { replace: true });
  }, [hasVerifiedCustomDomain, navigate]);

  useEffect(() => {
    if (!editorReady || !canSaveToAccount) return;
    let timer: number | undefined;
    const schedule = () => {
      const doc = useBuilder.getState().doc;
      const json = JSON.stringify(doc);
      const settingsSnap = JSON.stringify(buildSettingsPayloadRef.current());
      if (json === lastCloudDocJsonRef.current && settingsSnap === lastCloudSettingsJsonRef.current) {
        return;
      }
      setCloudAutosaveStatus("pending");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (cloudInflightRef.current) return;
        cloudInflightRef.current = true;
        void (async () => {
          try {
            if (!routeId) {
              await bootstrapDraftInCloud(doc);
              return;
            }
            await pushWorkingToCloud(routeId, doc);
          } finally {
            cloudInflightRef.current = false;
          }
        })();
      }, 1200);
    };
    const unsub = useBuilder.subscribe((state, prev) => {
      if (prev && state.doc === prev.doc) return;
      schedule();
    });
    const flush = () => {
      window.clearTimeout(timer);
      const doc = useBuilder.getState().doc;
      const json = JSON.stringify(doc);
      const settingsSnap = JSON.stringify(buildSettingsPayloadRef.current());
      if (
        (json === lastCloudDocJsonRef.current && settingsSnap === lastCloudSettingsJsonRef.current) ||
        cloudInflightRef.current
      ) {
        return;
      }
      if (routeId) {
        // best-effort sync on tab close
        void pushWorkingToCloud(routeId, doc);
      }
    };
    const onHidden = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("beforeunload", flush);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      unsub();
      window.clearTimeout(timer);
      window.removeEventListener("beforeunload", flush);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [editorReady, routeId, canSaveToAccount, pushWorkingToCloud, bootstrapDraftInCloud]);

  /** Slug / categoria / domínio / mercado comercial — autosave (antes só iam no Publicar). */
  useEffect(() => {
    if (!editorReady || !routeId || !canSaveToAccount) return;
    const slug = sanitizeSlug(slugDraft);
    const offerMarketNorm = normalizeOfferMarket(offerMarket) ?? "";
    if (
      slug === lastSlugRef.current &&
      category === lastCategoryRef.current &&
      customDomainId === lastCustomDomainRef.current &&
      offerMarketNorm === lastOfferMarketRef.current
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void pushWorkingToCloud(routeId, useBuilder.getState().doc);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    slugDraft,
    category,
    customDomainId,
    offerMarket,
    editorReady,
    routeId,
    canSaveToAccount,
    pushWorkingToCloud,
  ]);

  /** Autosave pixels/settings mesmo sem alterar o canvas. */
  useEffect(() => {
    if (!editorReady || !canSaveToAccount || !routeId) return;
    const settingsSnap = JSON.stringify(buildSettingsPayload());
    if (settingsSnap === lastCloudSettingsJsonRef.current) return;
    setCloudAutosaveStatus("pending");
    const timer = window.setTimeout(() => {
      if (cloudInflightRef.current) return;
      cloudInflightRef.current = true;
      void (async () => {
        try {
          await pushWorkingToCloud(routeId, useBuilder.getState().doc);
        } finally {
          cloudInflightRef.current = false;
        }
      })();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [configSettings, editorReady, canSaveToAccount, routeId, buildSettingsPayload, pushWorkingToCloud]);

  const embedValue = useMemo(
    () => ({
      onRequestSave: () => {
        if (!userCanWritePresells(user)) {
          toast.error(t("pages.manualBuilder.noPermission"));
          return;
        }
        saveMutation.mutate();
      },
      isSaving: saveMutation.isPending,
      canSave: canSaveToAccount,
      cloudAutosaveStatus,
      lastCloudSavedAt,
    }),
    [saveMutation, user, canSaveToAccount, cloudAutosaveStatus, lastCloudSavedAt],
  );

  if (!editorReady) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background text-muted-foreground gap-2">
        <Loader2 className="h-5 w-5 animate-spin" />
        {t("pages.manualBuilder.preparing")}
      </div>
    );
  }

  return (
    <PresellPublicLocaleProvider language={language}>
    <PresellBuilderEmbedProvider value={embedValue}>
    <EditorChromeThemeProvider>
      <ManualBuilderChromeShell>
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-editor-border bg-editor-panel px-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0 border-editor-border bg-editor-panel-2 text-editor-fg hover:bg-editor-border hover:text-editor-fg"
            onClick={() => navigate("/presells")}
          >
            <ArrowLeft className="mr-1 h-3.5 w-3.5" />
            {t("common.back")}
          </Button>
          <Input
            value={slugDraft}
            onChange={(e) => setSlugDraft(e.target.value)}
            onBlur={() => {
              const next = sanitizeSlug(slugDraft);
              if (next && next !== slugDraft) setSlugDraft(next);
            }}
            aria-label={t("pages.manualBuilder.slugAria")}
            className="h-8 w-36 shrink-0 border-editor-border bg-editor-bg text-xs text-editor-fg sm:w-44"
            placeholder={t("pages.manualBuilder.slugPlaceholder")}
          />
          {publicPresellTestUrl ? (
            <code
              className="hidden max-w-[min(28vw,14rem)] truncate rounded border border-editor-border bg-editor-bg px-2 py-1 text-[10px] text-editor-fg-muted lg:inline"
              title={publicPresellTestUrl}
            >
              {publicPresellTestUrl.replace(/^https?:\/\//, "")}
            </code>
          ) : null}
          <Input
            value={affiliateDraft}
            onChange={(e) => setAffiliateDraft(e.target.value)}
            aria-label={t("pages.manualBuilder.offerAria")}
            className="h-8 min-w-0 flex-1 border-editor-border bg-editor-bg text-xs text-editor-fg"
            placeholder={t("pages.manualBuilder.offerPlaceholder")}
          />
          {hasVerifiedCustomDomain ? (
            <Select
              value={customDomainId || "default"}
              onValueChange={(v) => setCustomDomainId(v === "default" ? "" : v)}
            >
              <SelectTrigger className="h-8 w-40 shrink-0 border-editor-border bg-editor-bg text-xs text-editor-fg sm:w-52">
                <SelectValue placeholder={t("pages.manualBuilder.domainPlaceholder")} />
              </SelectTrigger>
              <SelectContent className="z-[240] border-editor-border bg-editor-panel text-editor-fg shadow-lg [&_[role=option]]:text-editor-fg [&_[role=option]:focus]:bg-editor-panel-2">
                <SelectItem value="default">{t("pages.manualBuilder.defaultDomain")}</SelectItem>
                {verifiedHostingDomains.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {adsHostname(d)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          ) : null}
          <Select value={language} onValueChange={(v) => setLanguage(normalizePresellLocale(v) as PresellLocaleKey)}>
            <SelectTrigger
              className="h-8 w-36 shrink-0 border-editor-border bg-editor-bg text-xs text-editor-fg sm:w-44"
              aria-label={t("pages.manualBuilder.languageAria")}
            >
              <SelectValue placeholder={t("pages.manualBuilder.languagePlaceholder")} />
            </SelectTrigger>
            <SelectContent className="z-[240] border-editor-border bg-editor-panel text-editor-fg shadow-lg [&_[role=option]]:text-editor-fg [&_[role=option]:focus]:bg-editor-panel-2">
              {PRESELL_CREATION_LANGUAGES.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 shrink-0 border-editor-border bg-editor-panel-2 text-editor-fg hover:bg-editor-border"
            onClick={() => {
              setAdvancedSettingsOpen(true);
              setPublishDrawer(true);
            }}
          >
            <Settings2 className="mr-1 h-3.5 w-3.5" />
            {t("pages.manualBuilder.tracking")}
            <span className="ml-1.5 tabular-nums text-editor-fg-muted">{trackingHealthScore}</span>
          </Button>
        </div>
        {awaitingVisualPublish ? (
          <p className="shrink-0 border-b border-editor-border bg-editor-panel-2 px-3 py-2 text-xs leading-relaxed text-editor-fg">
            {t("pages.manualBuilder.publishHintBefore")}{" "}
            <strong className="font-medium">{t("pages.manualBuilder.publishStrong")}</strong>
            {t("pages.manualBuilder.publishHintAfter")}
          </p>
        ) : null}

        <div className="relative min-h-0 flex-1">
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center text-sm text-editor-fg-muted">
                <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                {t("pages.manualBuilder.loadingEditor")}
              </div>
            }
          >
            <PageEditor />
          </Suspense>

          {publishDrawer ? (
            <div className="absolute inset-0 z-30 flex justify-end bg-black/45">
              <button
                type="button"
                className="absolute inset-0 cursor-default"
                aria-label={t("pages.manualBuilder.closePanel")}
                onClick={() => setPublishDrawer(false)}
              />
              <div className="relative flex h-full w-full max-w-xl flex-col border-l border-editor-border bg-editor-panel shadow-2xl">
                <div className="flex items-start justify-between gap-3 border-b border-editor-border px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold text-editor-fg">{t("pages.manualBuilder.pixelsTitle")}</p>
                    <p className="mt-1 text-[11px] leading-relaxed text-editor-fg-muted">
                      {t("pages.manualBuilder.pixelsHint")}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPublishDrawer(false)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-editor-fg-muted hover:bg-editor-panel-2 hover:text-editor-fg"
                    aria-label={t("common.close")}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="editor-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
                  <div className="space-y-2 rounded-lg border border-editor-border bg-editor-bg/70 p-3">
                    <Label
                      htmlFor="manual-builder-offer-market"
                      className="text-xs font-medium text-editor-fg"
                    >
                      {t("pages.presells.offerMarketLabel")}
                    </Label>
                    <p className="text-[11px] leading-snug text-editor-fg-muted">
                      {t("pages.presells.offerMarketHint")}
                    </p>
                    <Select
                      value={offerMarket || "auto"}
                      onValueChange={(v) =>
                        setOfferMarket(v === "auto" ? "" : (v as OfferMarketCode))
                      }
                    >
                      <SelectTrigger
                        id="manual-builder-offer-market"
                        className="h-8 border-editor-border bg-editor-panel text-xs text-editor-fg"
                      >
                        <SelectValue placeholder={t("pages.presells.offerMarketAuto")} />
                      </SelectTrigger>
                      <SelectContent className="z-[240] border-editor-border bg-editor-panel text-editor-fg shadow-lg [&_[role=option]]:text-editor-fg [&_[role=option]:focus]:bg-editor-panel-2">
                        <SelectItem value="auto">{t("pages.presells.offerMarketAuto")}</SelectItem>
                        {OFFER_MARKET_OPTIONS.map((opt) => (
                          <SelectItem key={opt.code} value={opt.code}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <PresellTrackingHealthPanel
                    configSettings={configSettings}
                    trackingEmbedScript={trackingEmbedScript}
                    affiliateLink={affiliateDraft}
                    publishedPageId={routeId ?? null}
                    publicPageUrl={publicPresellTestUrl}
                    campaignName={adsCampaignName}
                    isEditor
                  />
                  <PresellAdvancedTrackingCollapsible
                    open={advancedSettingsOpen}
                    onOpenChange={setAdvancedSettingsOpen}
                    configSettings={configSettings}
                    setConfigSettings={setConfigSettings}
                    trackingEmbedScript={trackingEmbedScript}
                    surface="editor"
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </ManualBuilderChromeShell>
    </EditorChromeThemeProvider>
    </PresellBuilderEmbedProvider>
    </PresellPublicLocaleProvider>
  );
}

function ManualBuilderChromeShell({ children }: { children: ReactNode }) {
  const { themeId } = useEditorChromeThemeContext();
  return (
    <div
      className="page-builder-scope fixed inset-0 z-[100] flex min-h-0 flex-col overflow-hidden bg-editor-bg text-editor-fg"
      data-editor-theme={themeId}
    >
      {children}
    </div>
  );
}
