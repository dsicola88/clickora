import { AlertTriangle, CheckCircle2, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PresellImportPresentation } from "@/lib/presellImportPresentation";

type Props = {
  mirrorHtmlLength: number;
  importPresentation: PresellImportPresentation | string | null | undefined;
  className?: string;
  /** Alternar pré-visualização estreita (mobile) no editor do espelho. */
  mobilePreview?: boolean;
  onMobilePreviewChange?: (next: boolean) => void;
};

const SHORT_WARN = 800;
/** Espelho longo em modo full → media buyer costuma preferir firstFold nos Ads. */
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
  const presentation = String(importPresentation || "").trim();
  const isFirstFold = presentation === "firstFold";
  const isMirror = presentation === "mirror";
  const isEssentials = presentation === "essentials" || !presentation;
  const short = mirrorHtmlLength > 0 && mirrorHtmlLength < SHORT_WARN;
  const longFull = isMirror && mirrorHtmlLength >= LONG_MIRROR;
  const ok = mirrorHtmlLength === 0 || (!short && !longFull) || isFirstFold || isEssentials;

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
          <p className="font-medium text-foreground/90">Saúde do espelho</p>
          {mirrorHtmlLength === 0 ? (
            <p>Sem HTML espelhado — layout React / essentials.</p>
          ) : short ? (
            <p>
              Espelho curto ({mirrorHtmlLength.toLocaleString("pt-PT")} caracteres). Re-importe a
              URL do produto antes de anunciar.
            </p>
          ) : isFirstFold ? (
            <p>
              1ª dobra activa — mesma Final URL para todos (só corta altura).{" "}
              {mirrorHtmlLength.toLocaleString("pt-PT")} caracteres capturados.
            </p>
          ) : longFull ? (
            <p>
              Espelho completo longo ({mirrorHtmlLength.toLocaleString("pt-PT")} caracteres). Para
              Ads, considere «1ª dobra» (firstFold) — não cloaking: o HTML servido é o mesmo.
            </p>
          ) : (
            <p>
              Espelho OK ({mirrorHtmlLength.toLocaleString("pt-PT")} caracteres)
              {isMirror ? " · apresentação completa" : ""}.
            </p>
          )}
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
          {mobilePreview ? "Preview mobile (390px)" : "Ver como mobile (390px)"}
        </button>
      ) : null}
    </div>
  );
}
