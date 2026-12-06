import { toast } from "sonner";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { fill } from "@/i18n";
import { cn } from "@/lib/utils";
import {
  PRESELL_EN_MARKET_PACKS,
  enMarketPackNameKey,
  type PresellEnMarketPackId,
} from "@/lib/presellEnMarketPacks";
import type { PresellPageStyleId } from "@/lib/presellPageStyles";
import type { PresellImportPresentation } from "@/lib/presellImportPresentation";
import type { OfferMarketCode } from "@/lib/offerMarket";
import type { PresellLocaleKey } from "@/lib/presellUiStrings.types";

export type PresellMarketPackApplyPayload = {
  language: PresellLocaleKey;
  marketCountry: string;
  offerMarket: OfferMarketCode;
  pageStyle: PresellPageStyleId;
  importPresentation: PresellImportPresentation;
  disclosure: string;
};

type Props = {
  activeCountry?: string | null;
  onApply: (payload: PresellMarketPackApplyPayload) => void;
  className?: string;
};

/**
 * Aplica pack Tier-1 na ficha — sem reimportar HTML e sem mexer no hop.
 * Útil após «Duplicar» para clonar por mercado.
 */
export function PresellMarketPackCloneBar({ activeCountry, onApply, className }: Props) {
  const { t } = useAppLocale();
  const active = (activeCountry || "").trim().toUpperCase();

  return (
    <div
      className={cn("space-y-2 rounded-lg border border-border/60 bg-muted/15 p-3", className)}
      data-testid="presell-market-pack-clone"
    >
      <div className="space-y-0.5">
        <p className="text-sm font-medium text-foreground">
          {t("pages.presells.mediaBuyer.packApplyLabel")}
        </p>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          {t("pages.presells.mediaBuyer.packApplyHint")}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {PRESELL_EN_MARKET_PACKS.map((pack) => {
          const isActive =
            active === pack.marketCountry ||
            (pack.id === "UK" && (active === "GB" || active === "UK"));
          return (
            <button
              key={pack.id}
              type="button"
              className={cn(
                "rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                isActive
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border/70 bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
              onClick={() => {
                onApply({
                  language: pack.language,
                  marketCountry: pack.marketCountry,
                  offerMarket: pack.offerMarket,
                  pageStyle: pack.suggestedPageStyle,
                  importPresentation: pack.suggestedImportPresentation,
                  disclosure: pack.disclosure,
                });
                toast.success(
                  fill(t("pages.presells.mediaBuyer.packApplied"), { pack: pack.id }),
                );
              }}
              data-testid={`presell-market-pack-${pack.id as PresellEnMarketPackId}`}
              title={t(enMarketPackNameKey(pack.id))}
            >
              {pack.id}
            </button>
          );
        })}
      </div>
    </div>
  );
}
