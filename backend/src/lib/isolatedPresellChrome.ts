/**
 * Pele isolada (Final URL Ads): estilos de cookies, modelos de página e gates.
 * Mesmo documento para pessoa e AdsBot — sem variação por UA/IP.
 */

export type IsolatedCookieStyleId =
  | "classicBar"
  | "minimalGreen"
  | "darkBar"
  | "glassBar"
  | "cornerCard"
  | "floatingCard";

export type IsolatedPageStyleId =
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

type CookieTokens = {
  id: IsolatedCookieStyleId;
  layout: "bar" | "corner" | "floating";
  surface: string;
  border: string;
  shadow: string;
  blurPx: number;
  title: string;
  body: string;
  link: string;
  allowBg: string;
  allowText: string;
  closeBg: string;
  closeText: string;
};

type PageTokens = {
  id: IsolatedPageStyleId;
  bg: string;
  text: string;
  cta: string;
  ctaText: string;
  mirrorClip: "none" | "firstFold";
  foldMaxVh: number;
};

const COOKIE_STYLES: Record<IsolatedCookieStyleId, CookieTokens> = {
  classicBar: {
    id: "classicBar",
    layout: "bar",
    surface: "#ffffff",
    border: "#e2e8f0",
    shadow: "0 -10px 36px -14px rgba(15,23,42,0.4)",
    blurPx: 0,
    title: "#0f172a",
    body: "#475569",
    link: "#1d4ed8",
    allowBg: "#0f172a",
    allowText: "#ffffff",
    closeBg: "#475569",
    closeText: "#ffffff",
  },
  minimalGreen: {
    id: "minimalGreen",
    layout: "bar",
    surface: "#ffffff",
    border: "#d1fae5",
    shadow: "0 -10px 36px -14px rgba(6,78,59,0.35)",
    blurPx: 0,
    title: "#064e3b",
    body: "#475569",
    link: "#047857",
    allowBg: "#047857",
    allowText: "#ffffff",
    closeBg: "#475569",
    closeText: "#ffffff",
  },
  darkBar: {
    id: "darkBar",
    layout: "bar",
    surface: "#0f172a",
    border: "#1e293b",
    shadow: "0 -10px 36px -14px rgba(0,0,0,0.6)",
    blurPx: 0,
    title: "#f8fafc",
    body: "#cbd5e1",
    link: "#93c5fd",
    allowBg: "#f8fafc",
    allowText: "#0f172a",
    closeBg: "#cbd5e1",
    closeText: "#0f172a",
  },
  glassBar: {
    id: "glassBar",
    layout: "bar",
    surface: "rgba(255,255,255,0.88)",
    border: "rgba(15,23,42,0.08)",
    shadow: "0 -8px 30px -12px rgba(15,23,42,0.35)",
    blurPx: 14,
    title: "#0f172a",
    body: "#334155",
    link: "#1d4ed8",
    allowBg: "#0f172a",
    allowText: "#ffffff",
    closeBg: "#475569",
    closeText: "#ffffff",
  },
  cornerCard: {
    id: "cornerCard",
    layout: "corner",
    surface: "#ffffff",
    border: "#e2e8f0",
    shadow: "0 18px 50px -12px rgba(15,23,42,0.35)",
    blurPx: 0,
    title: "#0f172a",
    body: "#475569",
    link: "#1d4ed8",
    allowBg: "#1d4ed8",
    allowText: "#ffffff",
    closeBg: "#475569",
    closeText: "#ffffff",
  },
  floatingCard: {
    id: "floatingCard",
    layout: "floating",
    surface: "#ffffff",
    border: "#e2e8f0",
    shadow: "0 12px 40px -12px rgba(15,23,42,0.35)",
    blurPx: 0,
    title: "#0f172a",
    body: "#475569",
    link: "#1d4ed8",
    allowBg: "#0f172a",
    allowText: "#ffffff",
    closeBg: "#475569",
    closeText: "#ffffff",
  },
};

const PAGE_STYLES: Record<IsolatedPageStyleId, PageTokens> = {
  classicLight: { id: "classicLight", bg: "#f8fafc", text: "#334155", cta: "#0f172a", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 100 },
  swissClean: { id: "swissClean", bg: "#ffffff", text: "#64748b", cta: "#0f172a", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 92 },
  softTrust: { id: "softTrust", bg: "#f0f9ff", text: "#475569", cta: "#0369a1", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 88 },
  nordicMist: { id: "nordicMist", bg: "#f5f5f4", text: "#57534e", cta: "#134e4a", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 90 },
  editorialIvory: { id: "editorialIvory", bg: "#f6f3ec", text: "#57534e", cta: "#1c1917", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 100 },
  newsDesk: { id: "newsDesk", bg: "#f5f5f5", text: "#404040", cta: "#171717", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 96 },
  reviewScorecard: { id: "reviewScorecard", bg: "#f1f5f9", text: "#475569", cta: "#b45309", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 90 },
  commerceClean: { id: "commerceClean", bg: "#ffffff", text: "#57534e", cta: "#ea580c", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 85 },
  legalMinimal: { id: "legalMinimal", bg: "#fafaf9", text: "#78716c", cta: "#1c1917", ctaText: "#ffffff", mirrorClip: "none", foldMaxVh: 94 },
  darkCta: { id: "darkCta", bg: "#0f172a", text: "#e2e8f0", cta: "#38bdf8", ctaText: "#0f172a", mirrorClip: "none", foldMaxVh: 95 },
  inkAuthority: { id: "inkAuthority", bg: "#0b1220", text: "#cbd5e1", cta: "#f8fafc", ctaText: "#0f172a", mirrorClip: "none", foldMaxVh: 100 },
  shortCompact: { id: "shortCompact", bg: "#111827", text: "#f1f5f9", cta: "#fbbf24", ctaText: "#111827", mirrorClip: "firstFold", foldMaxVh: 72 },
  foldHero: { id: "foldHero", bg: "#09090b", text: "#fafafa", cta: "#f97316", ctaText: "#ffffff", mirrorClip: "firstFold", foldMaxVh: 88 },
  foldTight: { id: "foldTight", bg: "#000000", text: "#e5e5e5", cta: "#ea580c", ctaText: "#ffffff", mirrorClip: "firstFold", foldMaxVh: 62 },
  foldTall: { id: "foldTall", bg: "#fafaf9", text: "#44403c", cta: "#c2410c", ctaText: "#ffffff", mirrorClip: "firstFold", foldMaxVh: 100 },
  foldLight: { id: "foldLight", bg: "#f8fafc", text: "#475569", cta: "#0369a1", ctaText: "#ffffff", mirrorClip: "firstFold", foldMaxVh: 80 },
};

export const ISOLATED_GATE_TYPES = new Set([
  "segmentacao",
  "idade",
  "sexo",
  "idade_sexo",
  "idade_pais",
  "sexo_pais",
  "pais",
  "captcha",
  "grupo_homem",
  "grupo_mulher",
  "modelos",
]);

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

export function resolveIsolatedCookieStyleId(settings: unknown): IsolatedCookieStyleId {
  const rec = asRecord(settings);
  const raw = rec.cookieBannerStyle ?? rec.cookie_banner_style;
  return typeof raw === "string" && raw in COOKIE_STYLES ? (raw as IsolatedCookieStyleId) : "classicBar";
}

export function resolveIsolatedPageStyle(settings: unknown): PageTokens {
  const rec = asRecord(settings);
  const raw = rec.pageStyle ?? rec.page_style ?? rec.presellPageStyle;
  return typeof raw === "string" && raw in PAGE_STYLES
    ? PAGE_STYLES[raw as IsolatedPageStyleId]
    : PAGE_STYLES.classicLight;
}

export function isIsolatedCookieRedirectEnabled(settings: unknown): boolean {
  const rec = asRecord(settings);
  const v = rec.cookieRedirectToOffer ?? rec.cookie_redirect_to_offer;
  return v === true || v === 1 || v === "true" || v === "1";
}

export function isolatedCookieStyle(settings: unknown): CookieTokens {
  return COOKIE_STYLES[resolveIsolatedCookieStyleId(settings)];
}

export function isolatedMinAge(settings: unknown): string {
  const rec = asRecord(settings);
  const raw = typeof rec.minAge === "string" ? rec.minAge : typeof rec.min_age === "string" ? rec.min_age : "18";
  const digits = raw.replace(/\D/g, "").slice(0, 2);
  return digits || "18";
}

export function youtubeEmbedSrc(url: unknown): string | null {
  if (typeof url !== "string") return null;
  const m = url.trim().match(/(?:youtu\.be\/|v=|embed\/)([A-Za-z0-9_-]{6,})/);
  return m ? `https://www.youtube-nocookie.com/embed/${m[1]}` : null;
}

function httpUrl(v: unknown): string {
  const u = typeof v === "string" ? v.trim() : "";
  if (!u || u === "#") return "";
  return /^https?:\/\//i.test(u) ? u : "";
}

export type IsolatedSegmentationCopy = {
  title: string;
  reviewLabel: string;
  officialLabel: string;
  closeLabel: string;
  allowClose: boolean;
  reviewUrl: string;
  officialUrl: string;
};

/** Segmentação na Final URL isolada: mesmos settings do wizard, destinos http(s) só. */
export function resolveIsolatedSegmentation(
  settings: unknown,
  language?: string | null,
): IsolatedSegmentationCopy {
  const rec = asRecord(settings);
  const pt = (language || "en").toLowerCase().startsWith("pt");
  const allowRaw = rec.segmentationAllowClose ?? rec.segmentation_allow_close;
  const title =
    (typeof rec.segmentationTitle === "string" && rec.segmentationTitle.trim()) ||
    (typeof rec.segmentation_title === "string" && rec.segmentation_title.trim()) ||
    (pt ? "O que gostaria de ver primeiro?" : "What would you like to see first?");
  const reviewLabel =
    (typeof rec.segmentationReviewLabel === "string" && rec.segmentationReviewLabel.trim()) ||
    (typeof rec.segmentation_review_label === "string" && rec.segmentation_review_label.trim()) ||
    (pt ? "Ver análise" : "View Review");
  const officialLabel =
    (typeof rec.segmentationOfficialLabel === "string" && rec.segmentationOfficialLabel.trim()) ||
    (typeof rec.segmentation_official_label === "string" && rec.segmentation_official_label.trim()) ||
    (pt ? "Página oficial" : "Official Page");
  return {
    title,
    reviewLabel,
    officialLabel,
    closeLabel: pt ? "Fechar" : "Close",
    allowClose: !(allowRaw === false || allowRaw === 0 || allowRaw === "false" || allowRaw === "0"),
    reviewUrl: httpUrl(rec.segmentationReviewUrl ?? rec.segmentation_review_url),
    officialUrl: httpUrl(
      rec.segmentationOfferUrl ?? rec.segmentation_offer_url ?? rec.segmentationOfficialUrl,
    ),
  };
}

export function isolatedAffiliateLink(content: unknown): string {
  const rec = asRecord(content);
  return httpUrl(rec.affiliateLink ?? rec.affiliate_link);
}

/** Hop `/track/r/` com `to=` do braço e `co_seg` no destino — igual à SPA. */
export function isolatedTrackHrefWithDest(trackHref: string, dest: string, segParam?: string): string {
  const href = (trackHref || "").trim();
  if (!href) return href;
  let target = dest.trim();
  if (target && segParam) {
    try {
      const u = new URL(target);
      if (!u.searchParams.has("co_seg")) u.searchParams.set("co_seg", segParam);
      target = u.toString();
    } catch {
      /* destino inválido: hop sem `to` */
      target = "";
    }
  }
  if (!target) return href;
  try {
    const absolute = /^https?:\/\//i.test(href);
    const parsed = new URL(absolute ? href : `https://clickora.invalid${href.startsWith("/") ? href : `/${href}`}`);
    parsed.searchParams.set("to", target);
    return absolute ? parsed.toString() : `${parsed.pathname}${parsed.search}`;
  } catch {
    return href;
  }
}

export function isolatedDiscountPercent(settings: unknown): number | null {
  const rec = asRecord(settings);
  const pct = Number(rec.discountPercent ?? rec.discount_percent);
  if (!Number.isFinite(pct) || pct <= 0 || pct >= 90) return null;
  return Math.round(pct);
}
