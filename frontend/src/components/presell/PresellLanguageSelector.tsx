import { Languages } from "lucide-react";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PRESELL_CREATION_LANGUAGES } from "@/lib/presellUiStrings.types";
import type { PresellUiMode } from "@/lib/presellUiLanguage";
import { overrideToMode } from "@/lib/presellUiLanguage";

/** Nomes nativos: o visitante reconhece a própria língua sem depender do idioma da página. */
const ENDONYMS: Record<string, string> = {
  pl: "Polski",
  tr: "Türkçe",
  hi: "हिन्दी",
  ar: "العربية",
  nl: "Nederlands",
  sv: "Svenska",
  no: "Norsk",
  da: "Dansk",
  fr: "Français",
  it: "Italiano",
  "pt-BR": "Português (BR)",
  en: "English",
  es: "Español",
  de: "Deutsch",
};

const LABELS: Record<string, { aria: string; placeholder: string; pageDefault: string; auto: string }> = {
  pt: { aria: "Idioma da interface", placeholder: "Idioma", pageDefault: "Idioma da página", auto: "Automático (navegador)" },
  es: { aria: "Idioma de la interfaz", placeholder: "Idioma", pageDefault: "Idioma de la página", auto: "Automático (navegador)" },
  fr: { aria: "Langue de l’interface", placeholder: "Langue", pageDefault: "Langue de la page", auto: "Automatique (navigateur)" },
  de: { aria: "Sprache der Oberfläche", placeholder: "Sprache", pageDefault: "Sprache der Seite", auto: "Automatisch (Browser)" },
  it: { aria: "Lingua dell’interfaccia", placeholder: "Lingua", pageDefault: "Lingua della pagina", auto: "Automatico (browser)" },
  en: { aria: "Interface language", placeholder: "Language", pageDefault: "Page language", auto: "Automatic (browser)" },
};

function labelsFor(language: string | undefined) {
  const base = (language || "en").toLowerCase().split(/[-_]/)[0];
  return LABELS[base] ?? LABELS.en;
}

type Props = {
  /** Idioma em uso na presell (ex.: `en`, `pt-BR`) — rótulos do controlo seguem-no. */
  language?: string;
  override: string | null;
  onModeChange: (mode: PresellUiMode) => void;
  className?: string;
};

/**
 * Controlo compacto: por defeito segue o idioma da presell; o visitante pode escolher
 * automático (navegador) ou um dos idiomas suportados pela interface.
 */
export function PresellLanguageSelector({ language, override, onModeChange, className }: Props) {
  const mode = overrideToMode(override);
  const l = labelsFor(language);

  return (
    <div
      className={
        className ??
        "fixed bottom-4 left-4 z-[80] flex max-w-[min(100%,240px)] flex-col gap-1 rounded-lg border border-border/80 bg-card/95 px-2 py-1.5 shadow-lg backdrop-blur-sm sm:bottom-5 sm:left-5"
      }
    >
      <Label htmlFor="presell-ui-lang" className="sr-only">
        {l.aria}
      </Label>
      <div className="flex items-center gap-1.5 text-muted-foreground">
        <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <Select value={mode} onValueChange={(v) => onModeChange(v as PresellUiMode)}>
          <SelectTrigger
            id="presell-ui-lang"
            className="h-8 border-0 bg-transparent px-1 text-xs font-medium shadow-none focus:ring-0"
          >
            <SelectValue placeholder={l.placeholder} />
          </SelectTrigger>
          <SelectContent position="popper" side="top" align="start" className="max-h-[min(70vh,360px)]">
            <SelectItem value="default" className="text-xs">
              {l.pageDefault}
            </SelectItem>
            <SelectItem value="auto" className="text-xs">
              {l.auto}
            </SelectItem>
            {PRESELL_CREATION_LANGUAGES.map(({ id, name }) => (
              <SelectItem key={id} value={id} className="text-xs">
                {ENDONYMS[id] ?? name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  );
}
