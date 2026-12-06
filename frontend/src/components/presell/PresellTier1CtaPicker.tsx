import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { listBridgeCtaLabelOptions } from "@/lib/presellCtaLabel";
import { isKnownTier1CatalogCta, listAllTier1CatalogCtaLabels } from "@/lib/presellTier1LocaleCopy";
import { cn } from "@/lib/utils";

const AUTO = "__auto__";
const CUSTOM = "__custom__";

type Props = {
  value: string;
  language: string | null | undefined;
  onChange: (next: string) => void;
  className?: string;
  idPrefix?: string;
};

/**
 * Biblioteca de CTAs bridge EN/DE (Tier-1). Grava só `content.ctaText` —
 * não altera hrefs nem o hop `/track/r/`.
 */
export function PresellTier1CtaPicker({
  value,
  language,
  onChange,
  className,
  idPrefix = "tier1-cta",
}: Props) {
  const bridge = listBridgeCtaLabelOptions(language);
  const catalog = listAllTier1CatalogCtaLabels();
  const options = Array.from(new Set([...bridge, ...catalog]));
  const trimmed = value.trim();
  const isAuto = !trimmed;
  const isKnown = options.includes(trimmed) || isKnownTier1CatalogCta(trimmed);
  const selectValue = isAuto ? AUTO : isKnown ? trimmed : CUSTOM;

  return (
    <div className={cn("space-y-2", className)} data-testid="presell-tier1-cta-picker">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-select`}>Texto do CTA (biblioteca)</Label>
        <p className="text-[11px] text-muted-foreground leading-relaxed">
          CTAs transparentes («site oficial»). Vazio = auto por idioma/estilo. Não muda o destino
          rastreado.
        </p>
      </div>
      <Select
        value={selectValue}
        onValueChange={(v) => {
          if (v === AUTO) onChange("");
          else if (v === CUSTOM) onChange(trimmed || bridge[0] || "");
          else onChange(v);
        }}
      >
        <SelectTrigger id={`${idPrefix}-select`}>
          <SelectValue placeholder="Auto (idioma / estilo)" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTO}>Auto (idioma / estilo)</SelectItem>
          {options.map((label) => (
            <SelectItem key={label} value={label}>
              {label}
            </SelectItem>
          ))}
          <SelectItem value={CUSTOM}>Personalizado…</SelectItem>
        </SelectContent>
      </Select>
      {selectValue === CUSTOM ? (
        <Input
          id={`${idPrefix}-custom`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Continue to Official Offer"
          maxLength={80}
        />
      ) : null}
    </div>
  );
}
