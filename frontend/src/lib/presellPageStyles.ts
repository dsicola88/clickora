/**
 * Estilos de composição da presell (pele visual), ortogonal ao `type`.
 * Mesmo padrão que `cookieBannerStyle`: id em `settings.pageStyle`, default seguro.
 * Não altera hop `/track/r/`, espelho 1:1 nem HTML da Final URL.
 */

export type PresellPageStyleId = "classicLight" | "darkCta" | "shortCompact";

export type PresellPageStyleTokens = {
  id: PresellPageStyleId;
  /** null = manter `presellTypeTheme.heroBg`. */
  heroBgOverride: string | null;
  /** null = manter superfície do tipo / layout VSL. */
  ctaSurface: "light" | "dark" | null;
  /** Padding vertical do hero. */
  heroPaddingClass: string;
  /** Ritmo mais curto (espaços). */
  compact: boolean;
  /** Esconder galeria e blocos editoriais secundários (página curta). */
  hideSecondaryBlocks: boolean;
  /** Classes extra no contentor do hero (texto). */
  heroTextTone: "inherit" | "onDark";
  /** Preview do picker. */
  preview: {
    bgFrom: string;
    bgTo: string;
    cta: string;
    text: string;
  };
};

export const DEFAULT_PRESELL_PAGE_STYLE: PresellPageStyleId = "classicLight";

export const PRESELL_PAGE_STYLE_ORDER: PresellPageStyleId[] = [
  "classicLight",
  "darkCta",
  "shortCompact",
];

const STYLES: Record<PresellPageStyleId, PresellPageStyleTokens> = {
  classicLight: {
    id: "classicLight",
    heroBgOverride: null,
    ctaSurface: null,
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    preview: {
      bgFrom: "#f8fafc",
      bgTo: "#ffffff",
      cta: "#0f172a",
      text: "#334155",
    },
  },
  darkCta: {
    id: "darkCta",
    heroBgOverride:
      "bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-50",
    ctaSurface: "dark",
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "onDark",
    preview: {
      bgFrom: "#0f172a",
      bgTo: "#1e293b",
      cta: "#38bdf8",
      text: "#e2e8f0",
    },
  },
  shortCompact: {
    id: "shortCompact",
    heroBgOverride:
      "bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950 text-slate-50",
    ctaSurface: "dark",
    heroPaddingClass: "pt-6 sm:pt-7 md:pt-8 pb-6 md:pb-8",
    compact: true,
    hideSecondaryBlocks: true,
    heroTextTone: "onDark",
    preview: {
      bgFrom: "#111827",
      bgTo: "#0f172a",
      cta: "#fbbf24",
      text: "#f1f5f9",
    },
  },
};

export function isPresellPageStyleId(raw: unknown): raw is PresellPageStyleId {
  return typeof raw === "string" && (PRESELL_PAGE_STYLE_ORDER as readonly string[]).includes(raw);
}

export function getPresellPageStyle(id: PresellPageStyleId): PresellPageStyleTokens {
  return STYLES[id] ?? STYLES[DEFAULT_PRESELL_PAGE_STYLE];
}

/** Valor inválido/ausente → classicLight (como o banner de cookies). */
export function resolvePresellPageStyleId(settings?: Record<string, unknown> | null): PresellPageStyleId {
  const raw = settings?.pageStyle ?? settings?.page_style ?? settings?.presellPageStyle;
  return isPresellPageStyleId(raw) ? raw : DEFAULT_PRESELL_PAGE_STYLE;
}

export function resolvePresellPageStyle(settings?: Record<string, unknown> | null): PresellPageStyleTokens {
  return getPresellPageStyle(resolvePresellPageStyleId(settings));
}

export type PresellTypeThemeCtaSurface = "light" | "dark" | "warm" | "ink";

/**
 * Junta tema do tipo + pele visual para o hero composto (não-espelho).
 * VSL continua a forçar CTA dark no ecrã; aqui só a pele e o fallback do tipo.
 */
export function composePresellPageChrome(
  typeTheme: { heroBg: string; ctaSurface: PresellTypeThemeCtaSurface },
  pageStyle: PresellPageStyleTokens,
): {
  heroBg: string;
  ctaSurface: "light" | "dark";
  onDark: boolean;
  heroImageFrameClass: string;
  heroWashClass: string;
} {
  const onDark = pageStyle.heroTextTone === "onDark";
  const ctaSurface =
    pageStyle.ctaSurface ??
    (typeTheme.ctaSurface === "dark" || typeTheme.ctaSurface === "ink" ? "dark" : "light");
  return {
    heroBg: pageStyle.heroBgOverride ?? typeTheme.heroBg,
    ctaSurface,
    onDark,
    heroImageFrameClass: onDark
      ? "rounded-2xl bg-white/10 p-2 sm:p-3 shadow-md border border-white/15 mx-auto w-full max-w-4xl ring-1 ring-white/10"
      : "rounded-2xl bg-white/70 dark:bg-card/50 p-2 sm:p-3 shadow-md border border-border/40 mx-auto w-full max-w-4xl ring-1 ring-black/5",
    heroWashClass: onDark
      ? "pointer-events-none absolute inset-0 opacity-[0.2] bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-white/10 via-transparent to-transparent"
      : "pointer-events-none absolute inset-0 opacity-[0.35] bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-white/40 via-transparent to-transparent dark:from-white/5",
  };
}
