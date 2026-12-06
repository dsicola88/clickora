import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { Check } from "lucide-react";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { cn } from "@/lib/utils";
import {
  DEFAULT_PRESELL_PAGE_STYLE,
  PRESELL_PAGE_STYLE_GROUPS,
  getPresellPageStyle,
  isPresellPageStyleId,
  pageStylesInGroup,
  type PresellPageStyleId,
  type PresellPageStyleTokens,
} from "@/lib/presellPageStyles";

type NameKey = `pages.presellPageStyle.${PresellPageStyleId}Name`;
type DescKey = `pages.presellPageStyle.${PresellPageStyleId}Desc`;

function StylePreview({ tokens }: { tokens: PresellPageStyleTokens }) {
  const short = tokens.compact;
  const fold = tokens.mirrorClip === "firstFold";
  return (
    <span
      className="relative block h-16 w-full overflow-hidden rounded-md border border-border"
      style={{
        background: `linear-gradient(180deg, ${tokens.preview.bgFrom}, ${tokens.preview.bgTo})`,
      }}
      aria-hidden
    >
      <span
        className={cn(
          "absolute left-1/2 -translate-x-1/2 rounded-full",
          short ? "top-2 h-1 w-10" : "top-2.5 h-1.5 w-14",
        )}
        style={{ background: tokens.preview.text, opacity: 0.85 }}
      />
      {!short ? (
        <span
          className="absolute left-1/2 top-5 h-1 w-20 -translate-x-1/2 rounded-full opacity-50"
          style={{ background: tokens.preview.text }}
        />
      ) : null}
      <span
        className={cn(
          "absolute left-1/2 -translate-x-1/2 rounded-md",
          short ? "bottom-2 h-3.5 w-16" : "bottom-2.5 h-4 w-[4.5rem]",
        )}
        style={{ background: tokens.preview.cta }}
      />
      {fold ? (
        <span className="absolute right-1.5 top-1.5 rounded bg-black/45 px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wide text-white">
          fold
        </span>
      ) : null}
    </span>
  );
}

/**
 * Seletor da pele visual — agrupado (clareza / editorial / autoridade / 1ª dobra)
 * para os media buyers divergirem em vez de convergirem todos no classicLight.
 */
export function PresellPageStylePicker({
  value,
  onChange,
  idPrefix = "page-style",
  className,
  suggestedId,
}: {
  value: string | null | undefined;
  onChange: (id: PresellPageStyleId) => void;
  idPrefix?: string;
  className?: string;
  /** Pack de mercado sugere esta pele (badge “para o teu mercado”). */
  suggestedId?: PresellPageStyleId | null;
}) {
  const { t } = useAppLocale();
  const current: PresellPageStyleId = isPresellPageStyleId(value) ? value : DEFAULT_PRESELL_PAGE_STYLE;
  return (
    <div className={cn("space-y-3", className)} data-testid="presell-page-style-picker">
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground" id={`${idPrefix}-label`}>
          {t("pages.presellPageStyle.title")}
        </p>
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t("pages.presellPageStyle.hint")}</p>
      </div>
      <RadioGroupPrimitive.Root
        value={current}
        onValueChange={(v) => {
          if (isPresellPageStyleId(v)) onChange(v);
        }}
        aria-labelledby={`${idPrefix}-label`}
        className="space-y-4"
      >
        {PRESELL_PAGE_STYLE_GROUPS.map((group) => {
          const ids = pageStylesInGroup(group.id);
          if (ids.length === 0) return null;
          return (
            <div key={group.id} className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {t(group.labelKey)}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {ids.map((id) => {
                  const tokens = getPresellPageStyle(id);
                  const selected = current === id;
                  const marketSuggested = suggestedId === id;
                  return (
                    <RadioGroupPrimitive.Item
                      key={id}
                      value={id}
                      id={`${idPrefix}-${id}`}
                      data-testid={`presell-page-style-option-${id}`}
                      className={cn(
                        "group flex cursor-pointer flex-col gap-2 rounded-lg border bg-card p-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                        selected
                          ? "border-primary ring-1 ring-primary"
                          : "border-border hover:border-muted-foreground/50",
                      )}
                    >
                      <StylePreview tokens={tokens} />
                      <span className="flex items-start justify-between gap-2 px-0.5">
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-foreground">
                            {t(`pages.presellPageStyle.${id}Name` as NameKey)}
                            {id === DEFAULT_PRESELL_PAGE_STYLE ? (
                              <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                                {t("pages.presellPageStyle.recommended")}
                              </span>
                            ) : null}
                            {marketSuggested ? (
                              <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-200">
                                {t("pages.presellPageStyle.forMarket")}
                              </span>
                            ) : null}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
                            {t(`pages.presellPageStyle.${id}Desc` as DescKey)}
                          </span>
                        </span>
                        {selected ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden /> : null}
                      </span>
                    </RadioGroupPrimitive.Item>
                  );
                })}
              </div>
            </div>
          );
        })}
      </RadioGroupPrimitive.Root>
    </div>
  );
}
