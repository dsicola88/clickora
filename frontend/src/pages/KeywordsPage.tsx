import { useEffect, useMemo, useRef, useState } from "react";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { type MessageKey } from "@/i18n";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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
import { LoadingState } from "@/components/LoadingState";
import { ErrorState } from "@/components/ErrorState";
import { PRO_PAGE_SHELL, ProPageHeader } from "@/components/enterprise/ProShell";
import { cn } from "@/lib/utils";
import {
  copyKeywordsText,
  downloadCsv,
  formatResearchDate,
  keywordsToCsv,
} from "@/lib/keywordResults";
import { magazineCopyText } from "@/lib/magazineCopyText";
import { CampaignMagazineStudio, type MagazineTab } from "@/components/adsGen/CampaignMagazineStudio";
import { LocalAdsCopyAssistant } from "@/components/adsGen/LocalAdsCopyAssistant";
import {
  ProductPageIdentityBanner,
  type PageIdentityPreview,
} from "@/components/adsGen/ProductPageIdentityBanner";
import { adsToCsv, finalExportBlockReason } from "@/lib/adText";
import {
  keywordResearchService,
  type AdBundle,
  type KeywordIntent,
  type KeywordItem,
  type KeywordResearch,
} from "@/services/keywordResearchService";
import { useAuth } from "@/contexts/AuthContext";
import { userCanAccessDpilotAds } from "@/lib/dpilotAccess";
import { dpilotAdsHandoffHref } from "@/lib/dpilotPresellHandoff";
import { buildGoogleAdsPresellUrlParts } from "@/lib/googleAdsPresellUrl";
import {
  defaultMarketForLanguage,
  GRINGA_AFFILIATE_PLATFORMS,
  marketsForLanguage,
} from "@/lib/keywordResearchMarkets";

const LAST_RESEARCH_STORAGE_KEY = "dclickora-keyword-research-last-id";

const FALLBACK_LANGUAGES: { code: string; labelKey: MessageKey }[] = [
  { code: "en", labelKey: "pages.keywords.langEn" },
  { code: "pt", labelKey: "pages.keywords.langPt" },
  { code: "es", labelKey: "pages.keywords.langEs" },
  { code: "fr", labelKey: "pages.keywords.langFr" },
  { code: "de", labelKey: "pages.keywords.langDe" },
  { code: "it", labelKey: "pages.keywords.langIt" },
];

const AFFILIATE_PLATFORMS = [
  ["digistore24", "Digistore24"],
  ["buygoods", "BuyGoods"],
  ["hotmart", "Hotmart"],
  ["clickbank", "ClickBank"],
  ["maxweb", "MaxWeb"],
  ["smartadv", "SmartAdv"],
  ["braip", "Braip"],
  ["monetizze", "Monetizze"],
  ["kiwify", "Kiwify"],
  ["other", "Outra"],
] as const;

const FUNNEL_OPTIONS = [
  { id: "BOTTOM" as const },
  { id: "MIDDLE" as const },
  { id: "TOP" as const },
];


function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

async function copyText(text: string, ok: string) {
  await navigator.clipboard.writeText(text);
  toast.success(ok);
}

export default function KeywordsPage() {
  const { t } = useAppLocale();
  const [searchParams] = useSearchParams();
  const { user, isSuperAdmin } = useAuth();
  const canAdvertiseDpilot = userCanAccessDpilotAds(user, isSuperAdmin);
  const qc = useQueryClient();
  const restoredOnce = useRef(false);
  const bootstrappedFromQuery = useRef(false);
  const [product, setProduct] = useState("");
  const [language, setLanguage] = useState("en");
  const [market, setMarket] = useState("US");
  const [affiliatePlatform, setAffiliatePlatform] = useState<(typeof AFFILIATE_PLATFORMS)[number][0]>("clickbank");
  const [productUrl, setProductUrl] = useState("");
  const [finalUrl, setFinalUrl] = useState("");
  const [funnel, setFunnel] = useState<(typeof FUNNEL_OPTIONS)[number]["id"]>("BOTTOM");
  const [pageText, setPageText] = useState("");
  const [needsPageText, setNeedsPageText] = useState(false);
  const [studioTab, setStudioTab] = useState<MagazineTab>("copy");
  const [draftDirty, setDraftDirty] = useState(false);
  const [research, setResearch] = useState<KeywordResearch | null>(null);
  const [query, setQuery] = useState("");
  const [intent, setIntent] = useState<"ALL" | KeywordIntent>("ALL");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [generateError, setGenerateError] = useState<{ message: string; noResults?: boolean } | null>(null);
  const [saveState, setSaveState] = useState<"idle" | "dirty" | "saving" | "saved">("idle");
  const [productNameSource, setProductNameSource] = useState<"auto" | "form" | "page">("auto");
  const [pagePreview, setPagePreview] = useState<PageIdentityPreview | null>(null);
  const [pagePreviewLoading, setPagePreviewLoading] = useState(false);
  const [setupOpen, setSetupOpen] = useState(true);

  const optionsQ = useQuery({
    queryKey: ["keyword-researches", "options"],
    queryFn: async () => {
      const { data, error } = await keywordResearchService.options();
      if (error) throw new Error(error);
      return data;
    },
  });

  const historyQ = useQuery({
    queryKey: ["keyword-researches", "list"],
    queryFn: async () => {
      const { data, error } = await keywordResearchService.list();
      if (error) throw new Error(error);
      return data ?? [];
    },
  });

  const languages = FALLBACK_LANGUAGES.map((fallback) => {
    const remote = optionsQ.data?.languages?.find((item) => item.code === fallback.code);
    const label = t(fallback.labelKey);
    return remote ? { ...remote, label } : { code: fallback.code, label };
  });

  const marketOptions = useMemo(
    () => marketsForLanguage(language, optionsQ.data?.markets ?? []),
    [language, optionsQ.data?.markets],
  );

  useEffect(() => {
    if (!marketOptions.some((m) => m.code === market)) {
      setMarket(defaultMarketForLanguage(language));
    }
  }, [language, market, marketOptions]);

  useEffect(() => {
    const url = productUrl.trim();
    if (!isHttpUrl(url)) {
      setPagePreview(null);
      return;
    }
    if (needsPageText && pageText.trim().length >= 40) {
      setPagePreviewLoading(true);
      const t = window.setTimeout(() => {
        void keywordResearchService
          .pagePreview({
            product: product.trim(),
            product_url: url,
            language,
            page_text: pageText.trim(),
            product_name_source: product.trim().length < 2 ? "page" : productNameSource,
          })
          .then(({ data, error }) => {
            setPagePreviewLoading(false);
            if (error || !data) {
              setPagePreview(null);
              return;
            }
            setPagePreview(data);
            if (
              data.effective_product_name &&
              data.effective_product_name.toLowerCase() !== product.trim().toLowerCase() &&
              (product.trim().length < 2 ||
                (productNameSource === "auto" && !data.aligned && data.suggested_product_name))
            ) {
              setProduct(data.effective_product_name);
            }
          });
      }, 700);
      return () => window.clearTimeout(t);
    }
    if (needsPageText) return;
    setPagePreviewLoading(true);
    const t = window.setTimeout(() => {
      void keywordResearchService
        .pagePreview({
          product: product.trim(),
          product_url: url,
          language,
          product_name_source: product.trim().length < 2 ? "page" : productNameSource,
        })
        .then(({ data, error }) => {
          setPagePreviewLoading(false);
          if (error || !data) {
            setPagePreview(null);
            return;
          }
          setPagePreview(data);
          if (
            data.effective_product_name &&
            data.effective_product_name.toLowerCase() !== product.trim().toLowerCase() &&
            (product.trim().length < 2 ||
              (productNameSource === "auto" && !data.aligned && data.suggested_product_name))
          ) {
            setProduct(data.effective_product_name);
          }
        });
    }, 700);
    return () => window.clearTimeout(t);
  }, [product, productUrl, language, productNameSource, needsPageText, pageText]);

  const generate = useMutation({
    mutationFn: async () => {
      const url = productUrl.trim();
      const pasted = pageText.trim();
      const landing = finalUrl.trim();
      const { data, error, errorCode } = await keywordResearchService.generate({
        product: product.trim(),
        language,
        market,
        affiliate_platform: affiliatePlatform,
        product_url: url,
        final_url: landing.length && isHttpUrl(landing) ? landing : undefined,
        funnel,
        product_name_source: product.trim().length < 2 ? "page" : productNameSource,
        ...(needsPageText && pasted.length >= 40 ? { page_text: pasted } : {}),
      });
      if (error || !data) {
        const err = new Error(error || t("pages.keywords.generateFail")) as Error & {
          noResults?: boolean;
          needsPageText?: boolean;
        };
        err.noResults = errorCode === "NO_RESULTS";
        err.needsPageText = errorCode === "PAGE_UNAVAILABLE";
        throw err;
      }
      return data;
    },
    onSuccess: (data) => {
      setResearch(data);
      setProduct(data.product);
      setMarket(data.market);
      setFinalUrl(data.final_url ?? finalUrl);
      try {
        localStorage.setItem(LAST_RESEARCH_STORAGE_KEY, data.id);
      } catch {
        /* ignore */
      }
      setQuery("");
      setIntent("ALL");
      setSelected(new Set());
      setGenerateError(null);
      setNeedsPageText(false);
      setStudioTab("copy");
      setDraftDirty(false);
      setSaveState("saved");
      setSetupOpen(false);
      toast.success(t("pages.keywords.generatedReady"));
      void qc.invalidateQueries({ queryKey: ["keyword-researches", "list"] });
    },
    onError: (e: Error & { noResults?: boolean; needsPageText?: boolean }) => {
      if (e.needsPageText) {
        setNeedsPageText(true);
        setResearch(null);
        setGenerateError({ message: e.message });
        return;
      }
      setResearch(null);
      setGenerateError({
        message: e.message || t("pages.keywords.generateFail"),
        noResults: e.noResults,
      });
    },
  });

  const openHistory = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await keywordResearchService.getById(id);
      if (error || !data) throw new Error(error || t("pages.keywords.notFound"));
      return data;
    },
    onSuccess: (data) => {
      setResearch(data);
      setProduct(data.product);
      setLanguage(data.language);
      setMarket(data.market);
      setProductUrl(data.product_url ?? "");
      setFinalUrl(data.final_url ?? "");
      try {
        localStorage.setItem(LAST_RESEARCH_STORAGE_KEY, data.id);
      } catch {
        /* ignore */
      }
      if (data.funnel) setFunnel(data.funnel as (typeof FUNNEL_OPTIONS)[number]["id"]);
      else if (data.bundle?.analysis?.funnel) setFunnel(data.bundle.analysis.funnel);
      if (data.bundle?.analysis?.affiliatePlatform) {
        const known = AFFILIATE_PLATFORMS.some(([id]) => id === data.bundle?.analysis?.affiliatePlatform);
        if (known) setAffiliatePlatform(data.bundle.analysis.affiliatePlatform as (typeof AFFILIATE_PLATFORMS)[number][0]);
      }
      setStudioTab("copy");
      setQuery("");
      setIntent("ALL");
      setSelected(new Set());
      setGenerateError(null);
      setDraftDirty(false);
      setSaveState("saved");
      setSetupOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function startNewCampaign() {
    setResearch(null);
    setProduct("");
    setProductUrl("");
    setFinalUrl("");
    setPageText("");
    setNeedsPageText(false);
    setGenerateError(null);
    setDraftDirty(false);
    setSaveState("idle");
    setSetupOpen(true);
    setQuery("");
    setIntent("ALL");
    setSelected(new Set());
    setStudioTab("copy");
    restoredOnce.current = true;
    try {
      localStorage.removeItem(LAST_RESEARCH_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  const deleteHistory = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await keywordResearchService.remove(id);
      if (error) throw new Error(error);
    },
    onSuccess: (_void, id) => {
      if (research?.id === id) {
        startNewCampaign();
      }
      void qc.invalidateQueries({ queryKey: ["keyword-researches", "list"] });
      toast.success(t("pages.keywords.deleted"));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const clearAllHistory = useMutation({
    mutationFn: async () => {
      const { error } = await keywordResearchService.removeAll();
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      startNewCampaign();
      void qc.invalidateQueries({ queryKey: ["keyword-researches", "list"] });
      toast.success(t("pages.keywords.historyCleared"));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /** Handoff do Radar de demanda: ?product=&market=&language= ou ?research= */
  useEffect(() => {
    if (bootstrappedFromQuery.current) return;
    const researchId = searchParams.get("research")?.trim() || "";
    const qProduct = searchParams.get("product")?.trim() || "";
    const qMarket = searchParams.get("market")?.trim().toUpperCase() || "";
    const qLanguage = searchParams.get("language")?.trim() || "";
    if (!researchId && !qProduct && !qMarket && !qLanguage) return;
    bootstrappedFromQuery.current = true;
    restoredOnce.current = true;
    if (qLanguage) setLanguage(qLanguage);
    if (qMarket) setMarket(qMarket);
    else if (qLanguage) setMarket(defaultMarketForLanguage(qLanguage));
    if (qProduct) {
      setProduct(qProduct);
      setSetupOpen(true);
    }
    if (researchId) openHistory.mutate(researchId);
  }, [searchParams, openHistory]);

  useEffect(() => {
    if (restoredOnce.current || research || generate.isPending || openHistory.isPending) return;
    if (!historyQ.data?.length) return;
    let lastId: string | null = null;
    try {
      lastId = localStorage.getItem(LAST_RESEARCH_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    if (!lastId || !historyQ.data.some((h) => h.id === lastId)) return;
    restoredOnce.current = true;
    openHistory.mutate(lastId);
  }, [historyQ.data, research, generate.isPending, openHistory]);

  useEffect(() => {
    if (!draftDirty || !research?.id || !research.bundle) return;
    if (research.id.startsWith("local-")) return;
    setSaveState("dirty");
    const timer = window.setTimeout(() => {
      setSaveState("saving");
      void keywordResearchService
        .update(research.id, {
          keywords: research.keywords,
          bundle: research.bundle,
          final_url: finalUrl.trim() || null,
        })
        .then(({ data, error }) => {
          if (error || !data) {
            setSaveState("dirty");
            toast.error(error || t("pages.keywords.autosaveFail"));
            return;
          }
          setResearch(data);
          setDraftDirty(false);
          setSaveState("saved");
          void qc.invalidateQueries({ queryKey: ["keyword-researches", "list"] });
        });
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [draftDirty, research?.id, research?.keywords, research?.bundle, finalUrl, qc, t]);

  const selectedItems = useMemo(
    () => (research?.keywords ?? []).filter((k) => selected.has(k.keyword)),
    [research, selected],
  );

  function editKeyword(from: string, to: string) {
    setResearch((current) => {
      if (!current) return current;
      return {
        ...current,
        keywords: current.keywords.map((k) => (k.keyword === from ? { ...k, keyword: to } : k)),
      };
    });
    setSelected((current) => {
      if (!current.has(from)) return current;
      const next = new Set(current);
      next.delete(from);
      if (to.trim()) next.add(to);
      return next;
    });
    setDraftDirty(true);
  }

  function submitGenerate() {
    const url = productUrl.trim();
    if (!isHttpUrl(url)) {
      toast.error(t("pages.keywords.needProductUrl"));
      return;
    }
    if (needsPageText && pageText.trim().length < 40) {
      toast.error(t("pages.keywords.needPageText"));
      return;
    }
    setGenerateError(null);
    generate.mutate();
  }

  const history = historyQ.data ?? [];
  const showEmptyHistory = !research && !generate.isPending && !generateError && history.length === 0 && !historyQ.isLoading;

  return (
    <div className={PRO_PAGE_SHELL}>
      <ProPageHeader
        title={t("pages.keywords.title")}
        subtitle={t("pages.keywords.subtitleMag")}
      />
      <div className="flex flex-wrap items-center justify-between gap-3 -mt-2">
        {research ? (
          <p className="text-xs text-muted-foreground">
            {saveState === "saving"
              ? t("pages.keywords.saving")
              : saveState === "dirty"
                ? t("pages.keywords.dirty")
                : saveState === "saved"
                  ? t("pages.keywords.savedState")
                  : t("pages.keywords.readyEdit")}
          </p>
        ) : (
          <span className="text-xs text-muted-foreground">{t("pages.keywords.fillForm")}</span>
        )}
        <div className="flex flex-wrap gap-2">
          {research ? (
            <>
              <Button type="button" size="sm" variant="outline" onClick={() => setSetupOpen((o) => !o)}>
                {setupOpen ? t("pages.keywords.hideForm") : t("pages.keywords.changeProduct")}
              </Button>
              <Button type="button" size="sm" onClick={startNewCampaign}>
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                {t("pages.keywords.newCampaign")}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="space-y-6 min-w-0">
          {setupOpen || !research ? (
          <form
            className="rounded-xl border border-border/70 bg-card p-4 sm:p-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submitGenerate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="kw-url">{t("pages.keywords.productLink")}</Label>
              <Input
                id="kw-url"
                value={productUrl}
                onChange={(e) => {
                  setProductUrl(e.target.value);
                  setNeedsPageText(false);
                }}
                placeholder={t("pages.keywords.productLinkPlaceholder")}
                inputMode="url"
                autoComplete="off"
              />
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {t("pages.keywords.productLinkHint")}
              </p>
              <ProductPageIdentityBanner
                preview={pagePreview}
                loading={pagePreviewLoading}
                productNameSource={productNameSource}
                onUsePageName={() => {
                  if (pagePreview?.suggested_product_name) {
                    setProduct(pagePreview.suggested_product_name);
                    setProductNameSource("page");
                  }
                }}
                onKeepFormName={() => setProductNameSource("form")}
                onUseAuto={() => setProductNameSource("auto")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="kw-product">{t("pages.keywords.productName")}</Label>
              <Input
                id="kw-product"
                value={product}
                onChange={(e) => setProduct(e.target.value)}
                placeholder={t("pages.keywords.productPlaceholder")}
                maxLength={200}
                autoComplete="off"
              />
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {t("pages.keywords.productNameOptionalHint")}
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("pages.keywords.adLanguage")}</Label>
                <Select value={language} onValueChange={setLanguage}>
                  <SelectTrigger aria-label={t("pages.keywords.adLanguage")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {languages.map((l) => (
                      <SelectItem key={l.code} value={l.code}>
                        {l.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>{t("pages.keywords.adMarket")}</Label>
                <Select value={market} onValueChange={setMarket}>
                  <SelectTrigger aria-label={t("pages.keywords.adMarket")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {marketOptions.map((m) => (
                      <SelectItem key={m.code} value={m.code}>
                        {m.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>{t("pages.keywords.affiliatePlatform")}</Label>
                <Select
                  value={affiliatePlatform}
                  onValueChange={(value) => {
                    const next = value as typeof affiliatePlatform;
                    setAffiliatePlatform(next);
                    if (GRINGA_AFFILIATE_PLATFORMS.has(next)) {
                      setLanguage("en");
                      setMarket("US");
                    }
                  }}
                >
                  <SelectTrigger aria-label={t("pages.keywords.affiliatePlatform")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {AFFILIATE_PLATFORMS.map(([id, label]) => (
                      <SelectItem key={id} value={id}>
                        {id === "other" ? t("pages.keywords.platformOther") : label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="kw-final-url">{t("pages.keywords.finalUrl")}</Label>
                <Input
                  id="kw-final-url"
                  value={finalUrl}
                  onChange={(e) => {
                    setFinalUrl(e.target.value);
                    if (research) setDraftDirty(true);
                  }}
                  placeholder={t("pages.keywords.finalUrlPlaceholder")}
                  inputMode="url"
                  autoComplete="off"
                />
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {t("pages.keywords.finalUrlHint")}
                </p>
              </div>
            </div>
            <div className="space-y-2">
              <Label>{t("pages.keywords.funnelType")}</Label>
              <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={t("pages.keywords.funnelType")}>
                {FUNNEL_OPTIONS.map((option) => {
                  const selectedFunnel = funnel === option.id;
                  const title =
                    option.id === "BOTTOM"
                      ? t("pages.keywords.funnelBottom")
                      : option.id === "MIDDLE"
                        ? t("pages.keywords.funnelMiddle")
                        : t("pages.keywords.funnelTop");
                  const hint =
                    option.id === "BOTTOM"
                      ? t("pages.keywords.funnelBottomHint")
                      : option.id === "MIDDLE"
                        ? t("pages.keywords.funnelMiddleHint")
                        : t("pages.keywords.funnelTopHint");
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={selectedFunnel}
                      onClick={() => setFunnel(option.id)}
                      className={cn(
                        "rounded-lg border px-3 py-3 text-left transition-colors",
                        selectedFunnel ? "border-primary bg-primary/10" : "border-border/70 hover:bg-muted/50",
                      )}
                    >
                      <span className="block text-sm font-semibold">{title}</span>
                      <span className="block text-xs text-muted-foreground">{hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {needsPageText ? (
              <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
                <Label htmlFor="kw-page-text">{t("pages.keywords.pageText")}</Label>
                <p className="text-xs text-muted-foreground">{t("pages.keywords.pageTextHint")}</p>
                <textarea
                  id="kw-page-text"
                  className="flex min-h-[120px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={pageText}
                  maxLength={8000}
                  onChange={(e) => setPageText(e.target.value)}
                />
              </div>
            ) : null}
            <Button type="submit" className="h-11 w-full text-sm font-semibold tracking-wide" disabled={generate.isPending}>
              {generate.isPending
                ? t("pages.keywords.generating")
                : research
                  ? t("pages.keywords.regenerate")
                  : t("pages.keywords.generate")}
            </Button>
          </form>
          ) : null}

          {generate.isPending || openHistory.isPending ? (
            <LoadingState
              message={
                generate.isPending
                  ? t("pages.keywords.loadingBuild")
                  : t("pages.keywords.loadingOpen")
              }
            />
          ) : generateError && !needsPageText ? (
            generateError.noResults ? (
              <ErrorState
                message={t("pages.keywords.noSuggestions")}
                onRetry={() => submitGenerate()}
              />
            ) : (
              <ErrorState message={generateError.message} onRetry={() => submitGenerate()} />
            )
          ) : research ? (
            <div className="space-y-4">
              {research.bundle ? (
                <CampaignMagazineStudio
                  research={research}
                  tab={studioTab}
                  onTabChange={setStudioTab}
                  bundle={research.bundle}
                  issues={research.validation ?? []}
                  onBundleChange={(bundle) => {
                    setDraftDirty(true);
                    setResearch({ ...research, bundle });
                  }}
                  query={query}
                  onQueryChange={setQuery}
                  intent={intent}
                  onIntentChange={setIntent}
                  selected={selected}
                  onSelectedChange={setSelected}
                  onEditKeyword={editKeyword}
                  onCopyKeywords={() => void copyText(copyKeywordsText(research.keywords), t("pages.keywords.copiedAll"))}
                  onCopySelected={() => void copyText(copyKeywordsText(selectedItems), t("pages.keywords.copiedSelected"))}
                  onExportKeywordsCsv={() => {
                    const csv = keywordsToCsv(research.keywords, research);
                    const slug = research.product.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40);
                    downloadCsv(`palavras-chave-${slug || "export"}.csv`, csv);
                    toast.success(t("pages.keywords.csvExported"));
                  }}
                />
              ) : (
                <p className="text-sm text-muted-foreground">{t("pages.keywords.oldResearch")}</p>
              )}
              {research.bundle ? (
                <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-2 border-t border-border/70 bg-background/95 px-1 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={draftDirty || Boolean(finalExportBlockReason(research.validation ?? []))}
                    onClick={() => {
                      const bundle = research.bundle as AdBundle;
                      const rows = [
                        ...bundle.headlines.map((h) => ({
                          kind: "headline",
                          text: h.text,
                          pin: h.pin ? String(h.pin) : "",
                          url: "",
                          platform: bundle.platform,
                        })),
                        ...bundle.descriptions.map((d) => ({
                          kind: "description",
                          text: d.text,
                          pin: d.pin ? String(d.pin) : "",
                          url: "",
                          platform: bundle.platform,
                        })),
                        ...bundle.sitelinks.map((s) => ({
                          kind: "sitelink",
                          text: s.text,
                          pin: "",
                          url: s.url,
                          platform: bundle.platform,
                        })),
                        ...bundle.callouts.map((c) => ({
                          kind: "callout",
                          text: c.text,
                          pin: "",
                          url: "",
                          platform: bundle.platform,
                        })),
                      ];
                      downloadCsv(`anuncios-${research.product.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 40) || "export"}.csv`, adsToCsv(rows));
                      toast.success(t("pages.keywords.csvReview"));
                    }}
                  >
                    {t("pages.keywords.exportReview")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={research.id.startsWith("local-")}
                    title={
                      research.id.startsWith("local-")
                        ? t("pages.keywords.assistantSaveAfterGenerate")
                        : undefined
                    }
                    onClick={() => {
                      if (!research.bundle) return;
                      if (research.id.startsWith("local-")) {
                        toast.message(t("pages.keywords.assistantSaveAfterGenerate"));
                        return;
                      }
                      setSaveState("saving");
                      void keywordResearchService
                        .update(research.id, {
                          keywords: research.keywords,
                          bundle: research.bundle,
                          final_url: finalUrl.trim() || null,
                        })
                        .then(({ data, error }) => {
                          if (error || !data) {
                            setSaveState("dirty");
                            toast.error(error || t("pages.keywords.saveFail"));
                            return;
                          }
                          setResearch(data);
                          setDraftDirty(false);
                          setSaveState("saved");
                          toast.success(t("pages.keywords.bundleSaved"));
                          void qc.invalidateQueries({ queryKey: ["keyword-researches", "list"] });
                        });
                    }}
                  >
                    {t("pages.keywords.saveNow")}
                  </Button>
                  {isHttpUrl(finalUrl.trim()) && canAdvertiseDpilot ? (
                    <Button type="button" size="sm" variant="outline" asChild>
                      <Link
                        to={dpilotAdsHandoffHref(
                          buildGoogleAdsPresellUrlParts(
                            finalUrl.trim(),
                            research?.product || "pesquisa",
                            "Google Ads",
                          ).finalUrl,
                        )}
                        className="gap-1.5"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {t("pages.keywords.dpilotAssistant")}
                      </Link>
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : showEmptyHistory ? (
            <p className="text-sm text-muted-foreground py-6">{t("pages.keywords.emptyHistory")}</p>
          ) : null}
        </div>

        <aside className="space-y-3 min-w-0 lg:sticky lg:top-4 self-start">
          <LocalAdsCopyAssistant
            product={product}
            language={language}
            market={market}
            funnel={funnel}
            finalUrl={finalUrl}
            currentBundle={research?.bundle ?? null}
            onApply={(bundle) => {
              if (research) {
                setResearch({ ...research, bundle });
                setDraftDirty(true);
                setSaveState("dirty");
                setStudioTab("copy");
                setSetupOpen(false);
                return;
              }
              /** Pré-visualização local sem pesquisa guardada — copy pronta; gerar campanha completa depois. */
              const now = new Date().toISOString();
              const langLabel = languages.find((l) => l.code === language)?.label || language;
              const marketLabel = marketOptions.find((m) => m.code === market)?.name || market;
              setResearch({
                id: `local-${Date.now()}`,
                product: product.trim() || bundle.businessName || "Offer",
                language,
                language_label: langLabel,
                market,
                market_name: marketLabel,
                product_url: productUrl.trim() || null,
                url_title: null,
                final_url: finalUrl.trim() || null,
                funnel,
                keywords: [],
                bundle,
                validation: [],
                created_at: now,
                updated_at: now,
              });
              setDraftDirty(true);
              setSaveState("dirty");
              setStudioTab("copy");
              setSetupOpen(false);
              setGenerateError(null);
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">{t("pages.keywords.recentTitle")}</h2>
            {history.length > 0 ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground">
                    {t("pages.keywords.clearAll")}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{t("pages.keywords.clearTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                      {t("pages.keywords.clearBody")}
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={() => {
                        if (!clearAllHistory.isPending) clearAllHistory.mutate();
                      }}
                    >
                      {t("pages.keywords.clearConfirm")}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : null}
          </div>
          {historyQ.isLoading ? (
            <p className="text-xs text-muted-foreground">{t("common.loading")}</p>
          ) : history.length === 0 ? (
            <p className="text-xs text-muted-foreground">{t("pages.keywords.emptyHistory")}</p>
          ) : (
            <ul className="space-y-1">
              {history.map((h) => (
                <li key={h.id} className="flex gap-0.5 items-stretch">
                  <button
                    type="button"
                    onClick={() => openHistory.mutate(h.id)}
                    className={cn(
                      "min-w-0 flex-1 text-left rounded-lg border border-transparent px-2.5 py-2 hover:bg-muted/60",
                      research?.id === h.id && "border-border bg-muted/40",
                    )}
                  >
                    <span className="block text-sm font-medium truncate">{h.product}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {h.language_label} · {h.market_name}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      {formatResearchDate(h.updated_at ?? h.created_at)}
                    </span>
                  </button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-auto shrink-0 w-9 text-muted-foreground hover:text-destructive"
                    aria-label={`Apagar pesquisa ${h.product}`}
                    disabled={deleteHistory.isPending}
                    onClick={() => deleteHistory.mutate(h.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
