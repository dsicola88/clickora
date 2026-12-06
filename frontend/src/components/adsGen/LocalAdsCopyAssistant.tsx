import { useEffect, useMemo, useState } from "react";
import { Sparkles, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { cn } from "@/lib/utils";
import {
  buildLocalAdsCopyBundle,
  loadLocalAdsAssistantPrefs,
  localAdsBundleCharReport,
  LOCAL_ADS_LIMITS,
  saveLocalAdsAssistantPrefs,
  type LocalAdsFunnel,
  type LocalAdsLang,
  type LocalAdsTone,
} from "@/lib/localAdsCopyAssistant";
import type { AdBundle } from "@/services/keywordResearchService";

type Props = {
  product: string;
  language: string;
  market?: string;
  funnel: LocalAdsFunnel;
  finalUrl: string;
  currentBundle: AdBundle | null;
  onApply: (bundle: AdBundle) => void;
  className?: string;
};

/**
 * Painel persistente: gera títulos / descrições / sitelinks / destaques / frases
 * no browser com limites Google Ads (sem depender de LLM).
 */
export function LocalAdsCopyAssistant({
  product,
  language,
  market = "US",
  funnel,
  finalUrl,
  currentBundle,
  onApply,
  className,
}: Props) {
  const { t } = useAppLocale();
  const [tone, setTone] = useState<LocalAdsTone>("professional");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const prefs = loadLocalAdsAssistantPrefs();
    setTone(prefs.tone);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const lang = (["en", "pt", "es", "fr", "de", "it"].includes(language) ? language : "en") as LocalAdsLang;
    saveLocalAdsAssistantPrefs({ tone, funnel, language: lang });
  }, [tone, funnel, language, ready]);

  const preview = useMemo(() => {
    if (!product.trim() || product.trim().length < 2) return null;
    const lang = (["en", "pt", "es", "fr", "de", "it"].includes(language) ? language : "en") as LocalAdsLang;
    return buildLocalAdsCopyBundle({
      product: product.trim(),
      language: lang,
      market,
      funnel,
      tone,
      finalUrl: finalUrl.trim() || undefined,
      base: currentBundle,
    });
  }, [product, language, market, funnel, tone, finalUrl, currentBundle]);

  const report = preview ? localAdsBundleCharReport(preview) : null;

  function apply() {
    if (!preview) {
      toast.error(t("pages.keywords.assistantNeedProduct"));
      return;
    }
    if (report && !report.ok) {
      toast.error(t("pages.keywords.assistantLimitsFail"));
      return;
    }
    onApply(preview);
    toast.success(t("pages.keywords.assistantApplied"));
  }

  return (
    <aside
      className={cn(
        "rounded-xl border border-border/70 bg-card p-4 space-y-3 shadow-sm",
        className,
      )}
      data-testid="local-ads-copy-assistant"
    >
      <div className="flex items-start gap-2">
        <div className="rounded-md bg-primary/10 p-2 shrink-0">
          <Sparkles className="h-4 w-4 text-primary" />
        </div>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{t("pages.keywords.assistantTitle")}</p>
          <p className="text-[11px] text-muted-foreground leading-relaxed mt-0.5">
            {t("pages.keywords.assistantDesc")}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-[10px] tabular-nums text-muted-foreground">
        <span>Títulos ≤{LOCAL_ADS_LIMITS.headline}</span>
        <span>Descrições ≤{LOCAL_ADS_LIMITS.description}</span>
        <span>Destaques ≤{LOCAL_ADS_LIMITS.callout}</span>
        <span>Sitelinks ≤{LOCAL_ADS_LIMITS.sitelinkText}/{LOCAL_ADS_LIMITS.sitelinkDesc}</span>
      </div>

      <div className="space-y-1.5">
        <Label className="text-xs">{t("pages.keywords.assistantTone")}</Label>
        <Select value={tone} onValueChange={(v) => setTone(v as LocalAdsTone)}>
          <SelectTrigger className="h-9" aria-label={t("pages.keywords.assistantTone")}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="professional">{t("pages.keywords.assistantTonePro")}</SelectItem>
            <SelectItem value="direct">{t("pages.keywords.assistantToneDirect")}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {preview ? (
        <ul className="space-y-1.5 text-[11px] text-muted-foreground rounded-md border border-border/60 px-3 py-2">
          <li>
            {preview.headlines.length} {t("pages.keywords.assistantHeadlines")} ·{" "}
            {preview.descriptions.length} {t("pages.keywords.assistantDescriptions")}
          </li>
          <li>
            {preview.sitelinks.length} sitelinks · {preview.callouts.length}{" "}
            {t("pages.keywords.assistantCallouts")}
            {preview.snippet ? ` · ${preview.snippet.values.length} frases` : ""}
          </li>
          {report?.ok ? (
            <li className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t("pages.keywords.assistantLimitsOk")}
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="text-[11px] text-muted-foreground">{t("pages.keywords.assistantNeedProduct")}</p>
      )}

      <Button type="button" className="w-full h-10" disabled={!preview} onClick={apply}>
        {currentBundle ? t("pages.keywords.assistantApply") : t("pages.keywords.assistantPreviewApply")}
      </Button>
      <p className="text-[10px] text-muted-foreground leading-relaxed">{t("pages.keywords.assistantHint")}</p>
    </aside>
  );
}
