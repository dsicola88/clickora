import { AlertTriangle, CheckCircle2, Smartphone } from "lucide-react";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { fill } from "@/i18n";
import { cn } from "@/lib/utils";
import type { PresellImportPresentation } from "@/lib/presellImportPresentation";

type Props = {
  mirrorHtmlLength: number;
  importPresentation: PresellImportPresentation | string | null | undefined;
  className?: string;
  mobilePreview?: boolean;
  onMobilePreviewChange?: (next: boolean) => void;
};

const SHORT_WARN = 800;
const LONG_MIRROR = 40_000;

/**
 * Saúde do espelho / firstFold no painel (não corre no visitante).
 * Não altera HTML da Final URL nem o hop.
 */
export function PresellMirrorHealthBanner({
  mirrorHtmlLength,
  importPresentation,
  className,
  mobilePreview,
  onMobilePreviewChange,
}: Props) {
  const { t } = useAppLocale();
  const presentation = String(importPresentation || "").trim();
  const isFirstFold = presentation === "firstFold";
  const isMirror = presentation === "mirror";
  const isEssentials = presentation === "essentials" || !presentation;
  const short = mirrorHtmlLength > 0 && mirrorHtmlLength < SHORT_WARN;
  const longFull = isMirror && mirrorHtmlLength >= LONG_MIRROR;
  const ok = mirrorHtmlLength === 0 || (!short && !longFull) || isFirstFold || isEssentials;
  const chars = mirrorHtmlLength.toLocaleString();

  let body: string;
  if (mirrorHtmlLength === 0) body = t("pages.presells.mediaBuyer.mirrorEmpty");
  else if (short) body = fill(t("pages.presells.mediaBuyer.mirrorShort"), { chars });
  else if (isFirstFold) body = fill(t("pages.presells.mediaBuyer.mirrorFirstFold"), { chars });
  else if (longFull) body = fill(t("pages.presells.mediaBuyer.mirrorLong"), { chars });
  else
    body = fill(t("pages.presells.mediaBuyer.mirrorOk"), {
      chars,
      mode: isMirror ? t("pages.presells.mediaBuyer.mirrorFullMode") : "",
    });

  return (
    <div
      className={cn(
        "rounded-lg border px-3 py-2.5 text-xs leading-relaxed space-y-2",
        short || longFull
          ? "border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100"
          : "border-border/60 bg-muted/20 text-muted-foreground",
        className,
      )}
      data-testid="presell-mirror-health"
    >
      <div className="flex items-start gap-2">
        {ok && !short && !longFull ? (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" aria-hidden />
        ) : (
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" aria-hidden />
        )}
        <div className="min-w-0 space-y-1">
          <p className="font-medium text-foreground/90">{t("pages.presells.mediaBuyer.mirrorTitle")}</p>
          <p>{body}</p>
        </div>
      </div>
      {typeof mobilePreview === "boolean" && onMobilePreviewChange ? (
        <button
          type="button"
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors",
            mobilePreview
              ? "border-primary bg-primary/10 text-foreground"
              : "border-border/70 bg-background text-muted-foreground hover:border-primary/40",
          )}
          onClick={() => onMobilePreviewChange(!mobilePreview)}
          data-testid="presell-mirror-mobile-toggle"
        >
          <Smartphone className="h-3.5 w-3.5" aria-hidden />
          {mobilePreview
            ? t("pages.presells.mediaBuyer.previewMobileOn")
            : t("pages.presells.mediaBuyer.previewMobileOff")}
        </button>
      ) : null}
    </div>
  );
}
