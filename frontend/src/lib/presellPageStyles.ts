/**
 * Estilos de composição da presell (pele visual), ortogonal ao `type`.
 * Objectivo: muitas formas profissionais distintas para US/UK/AU/CA/DE/CH/NL —
 * assinantes não devem convergir todos no mesmo look.
 * Não altera hop `/track/r/` nem HTML da Final URL; `mirrorClip` só corta a altura do iframe.
 */

export type PresellPageStyleGroup = "clarity" | "editorial" | "authority" | "fold";

export type PresellPageStyleId =
  | "classicLight"
  | "swissClean"
  | "softTrust"
  | "nordicMist"
  | "editorialIvory"
  | "newsDesk"
  | "reviewScorecard"
  | "commerceClean"
  | "legalMinimal"
  | "darkCta"
  | "inkAuthority"
  | "shortCompact"
  | "foldHero"
  | "foldTight"
  | "foldTall"
  | "foldLight";

export type PresellPageStyleTokens = {
  id: PresellPageStyleId;
  group: PresellPageStyleGroup;
  /** null = manter `presellTypeTheme.heroBg`. */
  heroBgOverride: string | null;
  /** null = manter superfície do tipo / layout VSL. */
  ctaSurface: "light" | "dark" | null;
  heroPaddingClass: string;
  compact: boolean;
  hideSecondaryBlocks: boolean;
  heroTextTone: "inherit" | "onDark";
  mirrorClip: "none" | "firstFold";
  foldMaxVh: number;
  preview: {
    bgFrom: string;
    bgTo: string;
    cta: string;
    text: string;
  };
};

export const DEFAULT_PRESELL_PAGE_STYLE: PresellPageStyleId = "classicLight";

export const PRESELL_PAGE_STYLE_GROUPS: readonly {
  id: PresellPageStyleGroup;
  labelKey: `pages.presellPageStyle.group${Capitalize<PresellPageStyleGroup>}`;
}[] = [
  { id: "clarity", labelKey: "pages.presellPageStyle.groupClarity" },
  { id: "editorial", labelKey: "pages.presellPageStyle.groupEditorial" },
  { id: "authority", labelKey: "pages.presellPageStyle.groupAuthority" },
  { id: "fold", labelKey: "pages.presellPageStyle.groupFold" },
];

/** Ordem no picker (agrupada na UI). */
export const PRESELL_PAGE_STYLE_ORDER: PresellPageStyleId[] = [
  "classicLight",
  "swissClean",
  "softTrust",
  "nordicMist",
  "editorialIvory",
  "newsDesk",
  "reviewScorecard",
  "commerceClean",
  "legalMinimal",
  "darkCta",
  "inkAuthority",
  "shortCompact",
  "foldHero",
  "foldTight",
  "foldTall",
  "foldLight",
];

const STYLES: Record<PresellPageStyleId, PresellPageStyleTokens> = {
  classicLight: {
    id: "classicLight",
    group: "clarity",
    heroBgOverride: null,
    ctaSurface: null,
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 100,
    preview: { bgFrom: "#f8fafc", bgTo: "#ffffff", cta: "#0f172a", text: "#334155" },
  },
  swissClean: {
    id: "swissClean",
    group: "clarity",
    heroBgOverride: "bg-gradient-to-b from-white via-slate-50 to-white text-slate-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-10 sm:pt-12 md:pt-14 pb-12 md:pb-16",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 92,
    preview: { bgFrom: "#ffffff", bgTo: "#f1f5f9", cta: "#0f172a", text: "#64748b" },
  },
  softTrust: {
    id: "softTrust",
    group: "clarity",
    heroBgOverride: "bg-gradient-to-b from-sky-50 via-slate-50 to-white text-slate-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 88,
    preview: { bgFrom: "#f0f9ff", bgTo: "#f8fafc", cta: "#0369a1", text: "#475569" },
  },
  nordicMist: {
    id: "nordicMist",
    group: "clarity",
    heroBgOverride: "bg-gradient-to-b from-stone-100 via-emerald-50/40 to-slate-50 text-slate-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 90,
    preview: { bgFrom: "#f5f5f4", bgTo: "#ecfdf5", cta: "#134e4a", text: "#57534e" },
  },
  editorialIvory: {
    id: "editorialIvory",
    group: "editorial",
    heroBgOverride: "bg-gradient-to-b from-[#f6f3ec] via-[#faf8f3] to-[#f3efe6] text-stone-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 100,
    preview: { bgFrom: "#f6f3ec", bgTo: "#ebe6da", cta: "#1c1917", text: "#57534e" },
  },
  newsDesk: {
    id: "newsDesk",
    group: "editorial",
    heroBgOverride: "bg-gradient-to-b from-neutral-100 via-white to-neutral-50 text-neutral-950",
    ctaSurface: "light",
    heroPaddingClass: "pt-7 sm:pt-9 md:pt-10 pb-9 md:pb-12",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 96,
    preview: { bgFrom: "#f5f5f5", bgTo: "#ffffff", cta: "#171717", text: "#404040" },
  },
  reviewScorecard: {
    id: "reviewScorecard",
    group: "editorial",
    heroBgOverride: "bg-gradient-to-b from-slate-100 via-white to-amber-50/50 text-slate-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 90,
    preview: { bgFrom: "#f1f5f9", bgTo: "#fffbeb", cta: "#b45309", text: "#475569" },
  },
  commerceClean: {
    id: "commerceClean",
    group: "editorial",
    heroBgOverride: "bg-gradient-to-b from-white via-orange-50/30 to-white text-slate-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-6 sm:pt-8 md:pt-10 pb-8 md:pb-12",
    compact: true,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 85,
    preview: { bgFrom: "#ffffff", bgTo: "#fff7ed", cta: "#ea580c", text: "#57534e" },
  },
  legalMinimal: {
    id: "legalMinimal",
    group: "editorial",
    heroBgOverride: "bg-gradient-to-b from-stone-50 via-stone-100/80 to-white text-stone-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-9 sm:pt-11 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "inherit",
    mirrorClip: "none",
    foldMaxVh: 94,
    preview: { bgFrom: "#fafaf9", bgTo: "#e7e5e4", cta: "#1c1917", text: "#78716c" },
  },
  darkCta: {
    id: "darkCta",
    group: "authority",
    heroBgOverride: "bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-slate-50",
    ctaSurface: "dark",
    heroPaddingClass: "pt-8 sm:pt-10 md:pt-12 pb-10 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "onDark",
    mirrorClip: "none",
    foldMaxVh: 95,
    preview: { bgFrom: "#0f172a", bgTo: "#1e293b", cta: "#38bdf8", text: "#e2e8f0" },
  },
  inkAuthority: {
    id: "inkAuthority",
    group: "authority",
    heroBgOverride: "bg-gradient-to-b from-[#0b1220] via-[#111827] to-[#0c1524] text-slate-50",
    ctaSurface: "dark",
    heroPaddingClass: "pt-9 sm:pt-11 md:pt-12 pb-11 md:pb-14",
    compact: false,
    hideSecondaryBlocks: false,
    heroTextTone: "onDark",
    mirrorClip: "none",
    foldMaxVh: 100,
    preview: { bgFrom: "#0b1220", bgTo: "#1e293b", cta: "#f8fafc", text: "#cbd5e1" },
  },
  shortCompact: {
    id: "shortCompact",
    group: "fold",
    heroBgOverride: "bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950 text-slate-50",
    ctaSurface: "dark",
    heroPaddingClass: "pt-6 sm:pt-7 md:pt-8 pb-6 md:pb-8",
    compact: true,
    hideSecondaryBlocks: true,
    heroTextTone: "onDark",
    mirrorClip: "firstFold",
    foldMaxVh: 72,
    preview: { bgFrom: "#111827", bgTo: "#0f172a", cta: "#fbbf24", text: "#f1f5f9" },
  },
  foldHero: {
    id: "foldHero",
    group: "fold",
    heroBgOverride: "bg-gradient-to-b from-slate-950 via-zinc-900 to-black text-slate-50",
    ctaSurface: "dark",
    heroPaddingClass: "pt-6 sm:pt-8 pb-6 md:pb-8",
    compact: true,
    hideSecondaryBlocks: true,
    heroTextTone: "onDark",
    mirrorClip: "firstFold",
    foldMaxVh: 88,
    preview: { bgFrom: "#09090b", bgTo: "#18181b", cta: "#f97316", text: "#fafafa" },
  },
  foldTight: {
    id: "foldTight",
    group: "fold",
    heroBgOverride: "bg-gradient-to-b from-black via-neutral-950 to-neutral-900 text-white",
    ctaSurface: "dark",
    heroPaddingClass: "pt-5 sm:pt-6 pb-5",
    compact: true,
    hideSecondaryBlocks: true,
    heroTextTone: "onDark",
    mirrorClip: "firstFold",
    foldMaxVh: 62,
    preview: { bgFrom: "#000000", bgTo: "#171717", cta: "#ea580c", text: "#e5e5e5" },
  },
  foldTall: {
    id: "foldTall",
    group: "fold",
    heroBgOverride: "bg-gradient-to-b from-stone-50 via-white to-orange-50/40 text-stone-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-8 sm:pt-10 pb-10",
    compact: false,
    hideSecondaryBlocks: true,
    heroTextTone: "inherit",
    mirrorClip: "firstFold",
    foldMaxVh: 100,
    preview: { bgFrom: "#fafaf9", bgTo: "#fff7ed", cta: "#c2410c", text: "#44403c" },
  },
  foldLight: {
    id: "foldLight",
    group: "fold",
    heroBgOverride: "bg-gradient-to-b from-slate-50 via-white to-sky-50/40 text-slate-900",
    ctaSurface: "light",
    heroPaddingClass: "pt-6 sm:pt-8 pb-8",
    compact: true,
    hideSecondaryBlocks: true,
    heroTextTone: "inherit",
    mirrorClip: "firstFold",
    foldMaxVh: 80,
    preview: { bgFrom: "#f8fafc", bgTo: "#e0f2fe", cta: "#0369a1", text: "#475569" },
  },
};

export function isPresellPageStyleId(raw: unknown): raw is PresellPageStyleId {
  return typeof raw === "string" && (PRESELL_PAGE_STYLE_ORDER as readonly string[]).includes(raw);
}

export function getPresellPageStyle(id: PresellPageStyleId): PresellPageStyleTokens {
  return STYLES[id] ?? STYLES[DEFAULT_PRESELL_PAGE_STYLE];
}

export function resolvePresellPageStyleId(settings?: Record<string, unknown> | null): PresellPageStyleId {
  const raw = settings?.pageStyle ?? settings?.page_style ?? settings?.presellPageStyle;
  return isPresellPageStyleId(raw) ? raw : DEFAULT_PRESELL_PAGE_STYLE;
}

export function resolvePresellPageStyle(settings?: Record<string, unknown> | null): PresellPageStyleTokens {
  return getPresellPageStyle(resolvePresellPageStyleId(settings));
}

export function pageStylesInGroup(group: PresellPageStyleGroup): PresellPageStyleId[] {
  return PRESELL_PAGE_STYLE_ORDER.filter((id) => getPresellPageStyle(id).group === group);
}

export type PresellTypeThemeCtaSurface = "light" | "dark" | "warm" | "ink";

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
