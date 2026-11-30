import type { RichLocalePack } from "./presellLocalePack";
import {
  buildDiscountHeadline,
  localePack,
  localePackForNiche,
  normalizeImporterLang,
  officialBuyCta,
  referencePriceLineCompact,
  referencePriceLineRich,
} from "./presellLocalePack";
import { acceptLanguageForPresellImport, fetchRenderedPageBundle, type BrowserRenderStatus } from "./presellFoldBrowser";
import {
  classifyPresellImport,
  isGenericImportTitle,
  sourceHasCommercialCta,
  type PresellImportMode,
} from "./presellImportMode";
import { normalizePresellLocaleKey, resolveImportLanguage } from "./presellSourceLanguageDetect";
import {
  affiliateHopResolveFailedMessage,
  brandFromSalesHostname,
  looksLikeAffiliateHopOnlyUrl,
  looksLikeNonProductImportBody,
  peekAffiliateHopRedirectUrl,
  salesOriginFromHopDestination,
  stubHtmlForHopResolvedBrand,
} from "./presellAffiliateHop";
import { assertExternalProductUrl, IMPORT_MAX_HTML_BYTES, PresellImportBlockedError } from "./presellImportSsrf";
import { safeImportFetch } from "./presellSafeFetch";

export { assertExternalProductUrl, isBlockedPresellImportHost } from "./presellImportSsrf";
export {
  looksLikeAffiliateHopOnlyUrl,
  looksLikeNonProductImportBody,
  affiliateHopResolveFailedMessage,
} from "./presellAffiliateHop";
import {
  buildMirrorPartsFromStaticHtml,
  buildMirrorSrcDocFromParts,
  finalizeMirrorSrcDocForImport,
} from "./presellMirrorSnapshot";
import { rehostMirrorImagesToR2 } from "./presellMirrorRehost";
import {
  normalizePresellGenerationNiche,
  type PresellGenerationNiche,
} from "./presellGenerationNiche";
import { normalizeOfferMarket, type OfferMarketCode } from "./offerMarket";

type ImportPresellInput = {
  productUrl: string;
  language?: string;
  affiliateLink?: string;
  generationNiche?: PresellGenerationNiche | string;
  /** Mercado comercial da oferta (US, CA, AU, UK) — independente do consentimento/privacidade. */
  offerMarket?: OfferMarketCode | string;
  /** Para rehost de imagens do espelho no R2 (opcional). */
  userId?: string;
};

export type ImportedPolicyUrls = {
  privacy?: string;
  terms?: string;
  refund?: string;
  shipping?: string;
};

export type ImportStorefrontTheme = "dark_commerce" | "default";

export type ImportPresellResult = {
  product_name: string;
  title: string;
  subtitle: string;
  sales_text: string;
  cta_text: string;
  images: string[];
  source_url: string;
  affiliate_link: string;
  video_url?: string;
  /**
   * Heurística a partir do HTML da dobra: landings escuras (suplemento / funil) usam layout
   * espelhado na presell pública para reduzir fricção com o anúncio.
   */
  storefront_theme: ImportStorefrontTheme;
  /**
   * Hero com fundo pastel/colorido (lavanda, etc.) e texto claro — espelhar header escuro + faixa colorida.
   * Só aplicável com `storefront_theme === "default"`.
   */
  storefront_hero_tint: boolean;
  /** Campos para presell tipo desconto (extraídos da página quando possível). */
  discount_percent: number | null;
  discount_headline: string;
  social_proof: string;
  /** true só quando a página de origem tinha uma nota (JSON-LD ou texto). */
  rating_from_source: boolean;
  rating_value: string;
  rating_stars: number;
  /** 0 quando a página não declara um temporizador. Não usar um valor inventado. */
  urgency_timer_seconds: number;
  /** Avisos de importação incompleta. Não bloqueiam o resultado. */
  import_notes: string[];
  /** mirror = espelho sem JS no visitante; template = modelo editável; incomplete = rascunho. */
  import_mode: PresellImportMode;
  /** Só true quando o espelho passa as verificações de oferta. O modo mirror sozinho não publica. */
  publishable: boolean;
  /** Texto do botão principal em presell “desconto”. */
  official_buy_cta: string;
  /**
   * Documento HTML (iframe) espelhando a página importada — CSS do &lt;head&gt; + &lt;body&gt; sem scripts.
   * Links do mesmo host que o hoplink são trocados por marcador substituível no cliente pelo `/track/r/`.
   */
  import_mirror_src_doc?: string;
  generation_niche: PresellGenerationNiche;
  offer_market?: OfferMarketCode;
  policy_urls: ImportedPolicyUrls;
  /** Identidade lida na sales page (nicho black — sem preenchimento manual). */
  source_business_name?: string;
  source_contact_email?: string;
  /** `<title>` / `og:title` completo da origem (separador e Google). */
  source_page_title?: string;
  /** Favicon / apple-touch absoluto da origem. */
  favicon_url?: string;
  /** Idioma inferido da sales page (html lang, og:locale ou texto). */
  detected_language?: string;
  detected_language_confidence?: "high" | "medium" | "low";
  detected_language_source?: "html-lang" | "og-locale" | "text-heuristic" | "fallback";
};

const DEFAULT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const NOISE_P = /cookie|lgpd|privacidade|privacy policy|termos de uso|gdpr|consentimento/i;

/** Metadados do nosso app / builders genéricos — não usar como produto. */
const GARBAGE_META =
  /dclickora|clickora|lovable|presell pages.*tracking|your app will live|ask lovable|vite\.svg|localhost:\d+/i;

const ORDER_NOISE = /^order\s+\d|^claim your|^below while stocks|^get\s+\d|^every\s+\d|^bonus\s*#|^\*for international/i;

/** Texto de builders / modelos — não usar como título ou subtítulo. */
const PLACEHOLDER_HEADING =
  /add\s+heading|heading\s+text\s+here|your\s+(title|headline|text|subheading)\s+here|lorem\s+ipsum|placeholder|click\s+to\s+edit|subheading\s+here|type\s+your|coming\s+soon|untitled\s+section|double\s+click\s+to\s+edit/i;

function isPlaceholderHeading(text: string): boolean {
  const t = cleanText(text);
  if (!t) return true;
  return PLACEHOLDER_HEADING.test(t);
}

function decodeHtml(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function cleanText(value: string | undefined | null) {
  if (!value) return "";
  return decodeHtml(value).replace(/\s+/g, " ").trim();
}

function stripTags(html: string) {
  return cleanText(html.replace(/<[^>]+>/g, " ").replace(/\*{2,}/g, ""));
}

/** Domínios de vendas tipo tryvisivra.com / getsightcare.com / buyprostadine-official.com. */
const HOST_BRAND_PREFIX = /^(try|get|buy|order)(?=[a-z]{4,})/;
const HOST_BRAND_SUFFIX = /-?(official|store|shop|online)$/;

export function brandFromHostname(hostname: string): string {
  let base = (hostname.replace(/^www\./, "").split(".")[0] || "").toLowerCase();
  if (!base) return "Produto";
  const noSuffix = base.replace(HOST_BRAND_SUFFIX, "");
  if (noSuffix.length >= 4) base = noSuffix;
  base = base.replace(HOST_BRAND_PREFIX, "").replace(/^-+|-+$/g, "");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function splitBrandFromPageTitle(title: string): string {
  const t = cleanText(title);
  if (!t) return "";
  const parts = t.split(/\s*[-–|]\s*/);
  const first = parts[0]?.trim() || t;
  const genericSecond = /^(text presentation|official site|home|welcome)$/i;
  if (parts.length >= 2 && genericSecond.test(parts[1]?.trim() || "")) {
    return first;
  }
  return first;
}

function extractMeta(html: string, name: string) {
  const patterns = [
    new RegExp(`<meta[^>]*property=["']${name}["'][^>]*content=["']([^"']+)["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]*content=["']([^"']+)["'][^>]*property=["']${name}["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]*name=["']${name}["'][^>]*content=["']([^"']+)["'][^>]*>`, "i"),
    new RegExp(`<meta[^>]*content=["']([^"']+)["'][^>]*name=["']${name}["'][^>]*>`, "i"),
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) return stripTags(match[1]);
  }
  return "";
}

function extractTagText(html: string, tag: string) {
  const match = html.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return stripTags(match?.[1] || "");
}

function htmlTagAttr(tag: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = tag.match(re);
  return cleanText(m?.[1] || m?.[2] || m?.[3] || "");
}

function absolutizeImportUrl(href: string, pageUrl: string): string {
  const t = href.trim();
  if (!t || /^(javascript|vbscript|data):/i.test(t)) return "";
  try {
    return new URL(t, pageUrl).href;
  } catch {
    return "";
  }
}

/**
 * Favicon / apple-touch da sales page — para o separador e o Google não usarem o ícone da app.
 * Prefere PNG/apple-touch (legível a 32px) a um .ico minúsculo.
 */
export function extractFaviconUrlFromHtml(html: string, pageUrl: string): string {
  let base = pageUrl;
  const baseTag = html.match(/<base\b[^>]*>/i);
  if (baseTag) {
    const href = htmlTagAttr(baseTag[0], "href");
    const abs = href ? absolutizeImportUrl(href, pageUrl) : "";
    if (abs) base = abs;
  }
  const re = /<link\b[^>]*>/gi;
  let best = "";
  let bestScore = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const rel = htmlTagAttr(tag, "rel").toLowerCase();
    if (!rel || rel.includes("mask-icon")) continue;
    if (!/\bicon\b/.test(rel) && !rel.includes("apple-touch")) continue;
    const abs = absolutizeImportUrl(htmlTagAttr(tag, "href"), base);
    if (!abs || !/^https?:\/\//i.test(abs)) continue;
    if (GARBAGE_META.test(abs) || /\/favicon\.svg(\?|$)/i.test(abs)) continue;
    let score = 10;
    if (rel.includes("apple-touch")) score += 40;
    if (/\.png(\?|$)/i.test(abs)) score += 22;
    if (/\.webp(\?|$)/i.test(abs)) score += 16;
    if (/\.jpe?g(\?|$)/i.test(abs)) score += 12;
    if (/\.ico(\?|$)/i.test(abs)) score += 6;
    if (/\.svg(\?|$)/i.test(abs)) score += 4;
    const sizes = htmlTagAttr(tag, "sizes");
    const sizeN = Number.parseInt(sizes, 10);
    if (sizeN >= 180) score += 28;
    else if (sizeN >= 64) score += 16;
    else if (sizeN >= 32) score += 8;
    if (score > bestScore) {
      bestScore = score;
      best = abs;
    }
  }
  return best;
}

/**
 * Mantém o comprimento do HTML para índices alinhados ao original (útil para marcar fim da dobra).
 */
function maskScriptsAndStylesPreservingLength(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, (m) => " ".repeat(m.length))
    .replace(/<style[\s\S]*?<\/style>/gi, (m) => " ".repeat(m.length));
}

/**
 * Índice onde termina aproximadamente a "primeira dobra": antes do rodapé / secções típicas de fim de página.
 * Sem marcador confiável, limita aos primeiros ~55k após <body> (hero + galeria na maioria dos PDPs).
 */
function findFirstFoldCutIndex(html: string): number {
  const masked = maskScriptsAndStylesPreservingLength(html);
  const lower = masked.toLowerCase();
  const bodyMatch = html.match(/<body[^>]*>/i);
  const bodyStart = bodyMatch?.index != null ? bodyMatch.index + bodyMatch[0].length : 0;
  const minContent = bodyStart + 800;
  const softCap = Math.min(html.length, bodyStart + 55_000);

  const candidates: number[] = [];
  const add = (needle: string) => {
    const i = lower.indexOf(needle, minContent);
    if (i > 0) candidates.push(i);
  };

  add("<footer");
  add("shopify-section-footer");
  add("id=\"colophon\"");
  add("site-footer");
  add("<!-- wp:footer");

  if (candidates.length === 0) return softCap;
  return Math.min(...candidates, softCap);
}

function htmlFirstFold(html: string): string {
  const cut = findFirstFoldCutIndex(html);
  return html.slice(0, Math.min(cut, html.length));
}

function relativeLuminance255(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const x = c / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  const R = lin(r);
  const G = lin(g);
  const B = lin(b);
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function rgbFromHex6(hex: string): { r: number; g: number; b: number } | null {
  const h = hex.trim().toLowerCase();
  if (!/^#[0-9a-f]{6}$/.test(h)) return null;
  const n = parseInt(h.slice(1), 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function expandHex3(hex3: string): string {
  const s = hex3.slice(1);
  if (s.length !== 3) return hex3;
  return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`;
}

/** Deteta cor CSS simples (hex, rgb, keyword black). Ignora `url()` e a maior parte de gradients. */
function chunkLooksLikeDarkBackground(raw: string): boolean {
  const t = raw.trim().toLowerCase();
  if (t === "black" || t === "#000" || t === "#000000") return true;
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(t)) {
    const full = t.length === 4 ? expandHex3(t) : t;
    const rgb = rgbFromHex6(full);
    if (rgb && relativeLuminance255(rgb.r, rgb.g, rgb.b) < 0.2) return true;
  }
  const rgbM = t.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgbM) {
    const r = +rgbM[1];
    const g = +rgbM[2];
    const b = +rgbM[3];
    if ([r, g, b].every((n) => !Number.isNaN(n)) && relativeLuminance255(r, g, b) < 0.2) return true;
  }
  if (/\b(#0f172a|#020617|#111111|#1a1a1a|navy)\b/.test(t)) return true;
  return false;
}

function gradientHasDarkStop(val: string): boolean {
  let hits = 0;
  for (const m of val.matchAll(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi)) {
    const full = m[1].length === 3 ? expandHex3(`#${m[1]}`) : `#${m[1]}`;
    const rgb = rgbFromHex6(full.toLowerCase());
    if (rgb && relativeLuminance255(rgb.r, rgb.g, rgb.b) < 0.22) hits++;
  }
  const rgbStops = val.matchAll(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/gi);
  for (const m of rgbStops) {
    const r = +m[1];
    const g = +m[2];
    const b = +m[3];
    if ([r, g, b].every((n) => !Number.isNaN(n)) && relativeLuminance255(r, g, b) < 0.22) hits++;
  }
  return hits >= 1;
}

function rgbSaturation255(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  if (max === 0) return 0;
  const min = Math.min(r, g, b);
  return (max - min) / max;
}

/** Fundo pastel/colorido claro (ex.: hero lavanda) — não é “dark commerce”. */
function chunkLooksLikeTintedLightBackground(raw: string): boolean {
  if (chunkLooksLikeDarkBackground(raw)) return false;
  const t = raw.trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(t)) {
    const full = t.length === 4 ? expandHex3(t) : t;
    const rgb = rgbFromHex6(full);
    if (!rgb) return false;
    const lum = relativeLuminance255(rgb.r, rgb.g, rgb.b);
    const sat = rgbSaturation255(rgb.r, rgb.g, rgb.b);
    return lum > 0.36 && sat > 0.06;
  }
  const rgbM = t.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  if (rgbM) {
    const r = +rgbM[1];
    const g = +rgbM[2];
    const b = +rgbM[3];
    if (![r, g, b].every((n) => !Number.isNaN(n))) return false;
    const chunk = `rgb(${r},${g},${b})`;
    if (chunkLooksLikeDarkBackground(chunk)) return false;
    const lum = relativeLuminance255(r, g, b);
    const sat = rgbSaturation255(r, g, b);
    return lum > 0.36 && sat > 0.06;
  }
  if (/\b(lavender|thistle|plum|lightsteelblue|powderblue|lightcyan)\b/.test(t)) return true;
  return false;
}

function gradientHasLightTintedStop(val: string): boolean {
  for (const m of val.matchAll(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi)) {
    const full = m[1].length === 3 ? expandHex3(`#${m[1]}`) : `#${m[1]}`;
    const rgb = rgbFromHex6(full.toLowerCase());
    if (!rgb) continue;
    if (chunkLooksLikeDarkBackground(full)) continue;
    if (relativeLuminance255(rgb.r, rgb.g, rgb.b) > 0.36 && rgbSaturation255(rgb.r, rgb.g, rgb.b) > 0.06) {
      return true;
    }
  }
  for (const m of val.matchAll(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/gi)) {
    const r = +m[1];
    const g = +m[2];
    const b = +m[3];
    if (![r, g, b].every((n) => !Number.isNaN(n))) continue;
    if (chunkLooksLikeDarkBackground(`rgb(${r},${g},${b})`)) continue;
    if (relativeLuminance255(r, g, b) > 0.36 && rgbSaturation255(r, g, b) > 0.06) return true;
  }
  return false;
}

function countTintedLightBackgroundHits(sample: string): number {
  let hits = 0;
  for (const m of sample.matchAll(/background(?:-color)?\s*:\s*([^;}{<]+)/gi)) {
    let val = m[1].replace(/!important/gi, "").trim();
    if (/^url\(/i.test(val)) continue;
    if (/linear-gradient|radial-gradient/i.test(val)) {
      if (gradientHasLightTintedStop(val)) hits++;
      continue;
    }
    if (chunkLooksLikeTintedLightBackground(val)) hits++;
  }
  return hits;
}

function resolveImportStorefrontTheme(
  html: string,
  sample: string,
  tintedLightHits: number,
): ImportStorefrontTheme {
  const lower = sample.toLowerCase();
  /** Header preto + hero lavanda (ex.: Neotonics): não forçar dark só por existir `bg-black`. */
  const skipAggressiveDarkClassHints = tintedLightHits >= 1;

  if (!skipAggressiveDarkClassHints) {
    if (/\bbg-(black|zinc-950|zinc-900|gray-950|gray-900|slate-950|slate-900|neutral-950|neutral-900)\b/.test(lower)) {
      return "dark_commerce";
    }
    if (/\bfrom-(black|zinc-950|zinc-900|gray-950|gray-900|slate-950|slate-900)\b/.test(lower)) {
      return "dark_commerce";
    }
    if (/bg-\[#0[0-4][0-9a-f]{4}\]/i.test(sample)) return "dark_commerce";
    if (/bg-\[#1[0-2][0-9a-f]{4}\]/i.test(sample)) return "dark_commerce";
  }

  const themeColor = extractMeta(html, "theme-color");
  if (themeColor && !skipAggressiveDarkClassHints) {
    const normalized = themeColor.split(/\s+/)[0]?.trim() || themeColor;
    if (chunkLooksLikeDarkBackground(normalized)) return "dark_commerce";
  }

  let darkBgHits = 0;
  for (const m of sample.matchAll(/background(?:-color)?\s*:\s*([^;}{<]+)/gi)) {
    let val = m[1].replace(/!important/gi, "").trim();
    if (/^url\(/i.test(val)) continue;
    if (/linear-gradient|radial-gradient/i.test(val)) {
      if (gradientHasDarkStop(val)) darkBgHits++;
      continue;
    }
    if (chunkLooksLikeDarkBackground(val)) darkBgHits++;
  }

  if (skipAggressiveDarkClassHints && darkBgHits <= tintedLightHits + 2) {
    return "default";
  }

  if (darkBgHits >= 2) return "dark_commerce";
  if (darkBgHits === 1 && /\b(color\s*:\s*(#fff|#f8|#f9|white)|text-white)\b/i.test(sample)) {
    return "dark_commerce";
  }

  if (
    !skipAggressiveDarkClassHints &&
    /\btext-white\b/.test(lower) &&
    /\b(bg-black|background\s*:\s*#\s*0|bg-slate-9|bg-zinc-9|bg-gray-9)\b/.test(lower)
  ) {
    return "dark_commerce";
  }

  return "default";
}

/**
 * Landings escuras (hero preto/azul, texto claro) → presell com header + hero escuros e corpo claro.
 */
export function detectImportStorefrontTheme(html: string, foldHtml: string): ImportStorefrontTheme {
  const sample = foldHtml.slice(0, 48_000);
  const tinted = countTintedLightBackgroundHits(sample);
  return resolveImportStorefrontTheme(html, sample, tinted);
}

/** Reduz ruído de SVG (paths enormes) ao detetar se o HTML estático tem texto útil na dobra. */
function maskSvgBlocksForScan(html: string): string {
  return html.replace(/<svg[\s\S]*?<\/svg>/gi, (m) => " ".repeat(m.length));
}

/**
 * Landings SPA: shell sem <h1> nem corpo na primeira dobra — o import precisa de browser.
 */
export function staticHtmlLikelyMissingMainContent(html: string): boolean {
  const fold = maskSvgBlocksForScan(htmlFirstFold(html));
  if (/<h1\b/i.test(fold)) {
    const h1Text = extractTagText(fold, "h1");
    if (h1Text.length >= 12 && !isPlaceholderHeading(h1Text)) return false;
  }
  const headings = extractHeadings(fold).filter((h) => !isPlaceholderHeading(h) && h.length >= 12);
  const paragraphs = extractParagraphs(fold);
  const listItems = extractListItemsFromHtml(fold);
  if (headings.length >= 1 && paragraphs.length >= 1) return false;
  if (listItems.length >= 3) return false;
  if (!/<h1\b/i.test(fold)) return true;
  return headings.length === 0 && paragraphs.length < 2 && listItems.length < 2;
}

function bestSrcsetCandidate(srcset: string): { url: string; width: number } | null {
  const candidates: { url: string; width: number }[] = [];
  for (const part of srcset.split(",")) {
    const bit = part.trim();
    if (!bit) continue;
    const m = bit.match(/^(\S+)(?:\s+(\d+)w)?(?:\s+([\d.]+)x)?$/i);
    if (!m?.[1]) continue;
    const width = m[2] ? parseInt(m[2], 10) : m[3] ? Math.round(parseFloat(m[3]) * 400) : 0;
    candidates.push({ url: m[1], width });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.width - a.width);
  return candidates[0];
}

function bestUrlFromSrcset(srcset: string): string {
  return bestSrcsetCandidate(srcset)?.url || "";
}

function widthScoreForHero(width: number): number {
  if (!width) return 0;
  if (width <= 160) return -36;
  if (width >= 900) return 22;
  if (width >= 480) return 12;
  return 0;
}

/** Ordena fotos do produto. `width` vem do srcset ou do atributo, não de um palpite. */
export function orderImportedProductImages(items: { url: string; width: number }[]): string[] {
  if (items.length <= 1) return items.map((i) => i.url);
  return [...items]
    .map((item, index) => ({
      url: item.url,
      index,
      score: scoreProductImageUrlForHero(item.url) + widthScoreForHero(item.width),
    }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((e) => e.url);
}

function extractHeadings(html: string): string[] {
  const out: string[] = [];
  const re = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && out.length < 50) {
    const t = stripTags(m[1] || "");
    if (t.length >= 8 && t.length < 400) out.push(t);
  }
  return out;
}

function extractParagraphs(html: string): string[] {
  const results: string[] = [];
  const re = /<p[^>]*>([\s\S]*?)<\/p>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && results.length < 45) {
    const txt = stripTags(m[1] || "");
    if (
      txt.length >= 28 &&
      !NOISE_P.test(txt) &&
      !GARBAGE_META.test(txt) &&
      !isPlaceholderHeading(txt)
    ) {
      results.push(txt);
    }
  }
  return results;
}

/** Bullets reais da página (ex.: benefícios no PDP) — evita só texto genérico do template. */
function extractListItemsFromHtml(html: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /<li[^>]*>([\s\S]*?)<\/li>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && out.length < 28) {
    const txt = stripTags(m[1] || "");
    const t = txt.replace(/\s+/g, " ").trim();
    if (t.length < 14 || t.length > 280) continue;
    if (NOISE_P.test(t) || GARBAGE_META.test(t) || isPlaceholderHeading(t)) continue;
    if (/^(menu|home|shop|cart|login|search|help|close)$/i.test(t)) continue;
    const key = t.slice(0, 56).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

function extractImgCandidate(tag: string): { url: string; width: number } | null {
  const attrW = Number(tag.match(/\bwidth=["']?(\d{2,4})/i)?.[1] || 0);
  const srcsetM = tag.match(/\bsrcset=["']([^"']+)["']/i);
  if (srcsetM?.[1]) {
    const best = bestSrcsetCandidate(srcsetM[1]);
    if (best?.url) return { url: cleanText(best.url), width: best.width || attrW };
  }
  const dataLazy =
    tag.match(/\bdata-src=["']([^"']+)["']/i) ||
    tag.match(/\bdata-lazy-src=["']([^"']+)["']/i) ||
    tag.match(/\bdata-original=["']([^"']+)["']/i);
  if (dataLazy?.[1]) return { url: cleanText(dataLazy[1]), width: attrW };
  const src = tag.match(/\bsrc=["']([^"']+)["']/i);
  const url = cleanText(src?.[1] || "");
  return url ? { url, width: attrW } : null;
}

function isLikelyTrackingOrIcon(url: string) {
  const u = url.toLowerCase();
  return u.includes("facebook.com/tr") || u.includes("googleads") || u.includes("doubleclick") || u.includes("spacer.gif");
}

/** Ícones de pagamento, bandeiras, favicons — raramente são foto do produto. */
function isLikelyNonProductImageUrl(url: string): boolean {
  const u = decodeURI(url).toLowerCase();
  if (/favicon|\.ico(\?|$)|\/icon\.png|spacer|pixel\.|1x1|clear\.gif|blank\.gif|chrome-extension:/i.test(u)) {
    return true;
  }
  if (
    /\/flags?[-/]|country[_-]flag|payment[_-]?(method|icon)|\bvisa[_-]|mastercard|maestro|amex|discover|paypal[_-]logo|apple[_-]?pay|google[_-]?pay|klarna|gpay/i.test(
      u,
    )
  ) {
    return true;
  }
  if (/google-analytics|facebook\.com\/tr|doubleclick|googletagmanager|gstatic\.com\/recaptcha/i.test(u)) {
    return true;
  }
  return false;
}

/**
 * Manter alinhado com `frontend/src/lib/presellProductImagesRank.ts` (ordem da galeria / hero no import).
 */
function scoreProductImageUrlForHero(url: string): number {
  let score = 0;
  let u = url;
  try {
    u = decodeURIComponent(url);
  } catch {
    u = url;
  }
  u = u.toLowerCase();
  const boost = (re: RegExp, pts: number) => {
    if (re.test(u)) score += pts;
  };
  const penal = (re: RegExp, pts: number) => {
    if (re.test(u)) score -= pts;
  };
  boost(/\b(bottle|flacon|jar|supplement|packshot|package|prod(uct)?[_-]?image|hero|featured|main[_-]?image|primary|sku|label|render|mockup|bundle|offer|vitamin|capsule)\b/i, 28);
  boost(/\b(nitric|probiotic|collagen|keto|ketogenic|ashwagandha|metabolic|gummies)\b/i, 18);
  boost(/\b(prostate|bladder|urinary|ED\b|erectile|testo|testosterone|mens[_-]?health)\b/i, 16);
  boost(/\/products?\//, 12);
  boost(/\b(large|xlarge|full|retina|hi[_-]?res|original)\b/, 10);
  boost(/(?:[?&/_-])(?:w|width)=?(?:640|720|800|960|1024|1200|1280|1600|1920|2048)(?:[^0-9]|$)/, 14);
  boost(/(?:\b|_)(1024|1200|1600|2048)x\d{3,4}\b/, 16);
  boost(/shopify\.com\/s\/files\/1\//, 6);
  const dimPair = u.match(/\b(\d{2,4})x(\d{2,4})\b/);
  if (dimPair) {
    const w = Number(dimPair[1]);
    const h = Number(dimPair[2]);
    if (w > 0 && h > 0 && w <= 180 && h <= 180) score -= 42;
    if (w >= 400 || h >= 400) score += 10;
  }
  penal(/\b(avatar|testimonial|testimonials|reviewer|gravatar|userpic|headshot|customer[_-]?story|before[_-]?and[_-]?after)\b/i, 55);
  penal(/\/(testimonial|testimonials|reviews?|avatar|avatars|team|people|faces|customers)\//i, 45);
  penal(/\b(quote|verified[_-]?buyer|five[_-]?star|rating[_-]?star)\b/i, 25);
  penal(/\b(logo|logos|brandmark|favicon|sprite|payment[_-]?icon|trust[_-]?badge|badge[_-]?icon)\b/i, 50);
  penal(/\b(icon|ico|glyph|spacer|pixel\.gif|1x1)\b/i, 35);
  penal(/(32x32|40x40|48x48|56x56|64x64|96x96|100x100|128x128)/, 40);
  penal(/(?:[?&/_-])(?:w|width|h|height)=?(?:16|20|24|32|40|48|56|64|80|96|100|120)(?:[^0-9]|$)/, 30);
  penal(/([_-](xs|sm|thumb|thumbnail)\b|\/thumbs?\/)/i, 22);
  penal(/chart\.googleapis\.com|googleusercontent\.com\/.*(photo|a-)/i, 40);
  penal(/\b(cosmetics|parfum|perfume|makeup|skincare)\b/i, 14);
  penal(/\b(site[_-]?)?logo(?:\/|\.|$)|\/logos?\/|[-_]logo\.|\/brand\//i, 42);
  penal(/\b(wordmark|lettermark)\b/i, 30);
  return score;
}

function walkJsonLdForProductImages(obj: unknown, out: string[], depth: number): void {
  if (depth > 12 || out.length > 40) return;
  if (obj === null || obj === undefined) return;
  if (Array.isArray(obj)) {
    for (const x of obj) walkJsonLdForProductImages(x, out, depth + 1);
    return;
  }
  if (typeof obj !== "object") return;
  const o = obj as Record<string, unknown>;

  const pushImageVal = (v: unknown) => {
    if (typeof v === "string" && v.trim()) {
      out.push(v.trim());
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) pushImageVal(x);
      return;
    }
    if (v && typeof v === "object") {
      const img = v as Record<string, unknown>;
      if (typeof img.url === "string") out.push(img.url.trim());
      if (Array.isArray(img.url)) for (const x of img.url) if (typeof x === "string") out.push(x.trim());
    }
  };

  pushImageVal(o.image);
  pushImageVal(o.thumbnailUrl);

  for (const [k, v] of Object.entries(o)) {
    if (k === "image" || k === "thumbnailUrl") continue;
    if (typeof v === "object" || Array.isArray(v)) walkJsonLdForProductImages(v, out, depth + 1);
  }
}

function extractImageUrlsFromJsonLd(html: string): string[] {
  const raw: string[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      const j = JSON.parse(m[1]?.trim() || "null") as unknown;
      walkJsonLdForProductImages(j, raw, 0);
    } catch {
      /* ignore */
    }
  }
  return raw;
}

function extractPreloadImageHrefs(html: string): string[] {
  const out: string[] = [];
  const re = /<link\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && out.length < 16) {
    const tag = m[0];
    if (!/\bas\s*=\s*["']image["']/i.test(tag)) continue;
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1];
    if (href) out.push(decodeHtml(href));
  }
  return out;
}

function extractVideoPosterUrls(html: string): string[] {
  const out: string[] = [];
  const re = /<video\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null && out.length < 8) {
    const tag = m[0];
    const poster = tag.match(/\bposter=["']([^"']+)["']/i)?.[1];
    if (poster) out.push(decodeHtml(poster));
  }
  return out;
}

/**
 * Imagens do produto: meta, JSON-LD, preload, posters, depois &lt;img&gt;/srcset na dobra e no HTML completo.
 * Garante pelo menos uma URL quando existir qualquer imagem recuperável no documento.
 */
function extractProductImages(fullHtml: string, baseUrl: string, foldHtml: string): string[] {
  const ordered: string[] = [];
  const widthHint = new Map<string, number>();
  const seen = new Set<string>();
  const htmlScan = fullHtml.length > 450_000 ? fullHtml.slice(0, 450_000) : fullHtml;

  const tryPush = (raw: string, allowNoisy: boolean, width = 0) => {
    const s = cleanText(decodeHtml(raw));
    if (!s || s.startsWith("data:")) return;
    const abs = toAbsoluteUrl(s, baseUrl);
    if (!abs || isLikelyTrackingOrIcon(abs)) return;
    if (!allowNoisy && isLikelyNonProductImageUrl(abs)) return;
    const prev = widthHint.get(abs) ?? 0;
    if (width > prev) widthHint.set(abs, width);
    if (seen.has(abs)) return;
    seen.add(abs);
    ordered.push(abs);
  };

  for (const metaKey of ["og:image:secure_url", "og:image", "twitter:image:src", "twitter:image"]) {
    const v = extractMeta(fullHtml, metaKey);
    if (v) tryPush(v, false);
  }

  for (const u of extractImageUrlsFromJsonLd(fullHtml)) tryPush(u, false);
  for (const u of extractPreloadImageHrefs(fullHtml)) tryPush(u, false);
  for (const u of extractVideoPosterUrls(htmlScan)) tryPush(u, false);

  const scanImgAndSource = (chunk: string, allowNoisy: boolean) => {
    const imgTagRe = /<img[^>]*>/gi;
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = imgTagRe.exec(chunk)) !== null && ordered.length < 28) {
      const cand = extractImgCandidate(tagMatch[0]);
      if (cand) tryPush(cand.url, allowNoisy, cand.width);
    }
    const sourceTagRe = /<source\b[^>]*>/gi;
    while ((tagMatch = sourceTagRe.exec(chunk)) !== null && ordered.length < 28) {
      const tag = tagMatch[0];
      const srcsetRaw =
        tag.match(/\bsrcset=["']([^"']+)["']/i)?.[1] || tag.match(/\bsrcset=([^\s>]+)/i)?.[1];
      if (!srcsetRaw) continue;
      const pick = bestSrcsetCandidate(decodeHtml(srcsetRaw));
      if (pick?.url) tryPush(pick.url, allowNoisy, pick.width);
    }
  };

  scanImgAndSource(foldHtml, false);
  scanImgAndSource(htmlScan, false);

  if (ordered.length < 2) {
    for (const u of extractImageUrlsFromJsonLd(fullHtml)) tryPush(u, true);
    scanImgAndSource(htmlScan, true);
  }

  if (ordered.length === 0) {
    const imgTagRe = /<img[^>]*>/gi;
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = imgTagRe.exec(htmlScan)) !== null && ordered.length < 4) {
      const cand = extractImgCandidate(tagMatch[0]);
      if (cand) tryPush(cand.url, true, cand.width);
    }
  }

  return orderImportedProductImages(
    ordered.filter(Boolean).slice(0, 18).map((url) => ({ url, width: widthHint.get(url) ?? 0 })),
  );
}

function toAbsoluteUrl(url: string, baseUrl: string) {
  try {
    return new URL(url, baseUrl).toString();
  } catch {
    return "";
  }
}

function detectPrice(html: string) {
  const priceMeta = extractMeta(html, "product:price:amount");
  if (priceMeta) return priceMeta;
  const match = html.match(/(R\$\s?\d[\d.,]*)|(\$\s?\d[\d.,]*)|(€\s?\d[\d.,]*)/i);
  return cleanText(match?.[0] || "");
}

/** Texto plano limitado para regex de desconto / prova social. */
function htmlToSearchableText(html: string) {
  const noScript = html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ");
  return stripTags(noScript);
}

function extractDiscountPercentFromText(text: string): number | null {
  const patterns: RegExp[] = [
    /up\s+to\s+(\d{1,2})\s*%/i,
    /(?:save|economize|ahorra)\s+(\d{1,2})\s*%/i,
    /(\d{1,2})\s*%\s*(?:off|discount|descuento|desconto|dto\.?)/i,
    /(\d{1,2})\s*%\s*OFF\b/i,
    /(\d{1,2})\s*%\s*de\s+desconto/i,
    /desconto\s+de\s+(\d{1,2})\s*%/i,
    /(?:discount|desconto)\s*:?\s*(\d{1,2})\s*%/i,
    /(\d{1,2})\s*%\s*reduction/i,
  ];
  let best: number | null = null;
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const n = parseInt(m[1], 10);
      if (n >= 5 && n <= 95) best = best == null ? n : Math.max(best, n);
    }
  }
  return best;
}

function extractSocialProofLine(text: string): string | null {
  const patterns: RegExp[] = [
    /\d{1,2}\s+out\s+of\s+10[^.\n]{0,160}/i,
    /\d\s+de\s+10[^.\n]{0,160}/i,
    /(?:most|maioria|mayoría)[^.\n]{0,120}(?:prefer|prefieren|prefere)[^.\n]{0,80}/i,
    /\d+\s*%\s+of\s+customers[^.\n]{0,120}/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[0]) {
      const line = cleanText(m[0]);
      if (line.length >= 12 && line.length < 220) return line;
    }
  }
  return null;
}

function extractRatingFromHtml(html: string): string | null {
  const ld = html.match(/"aggregateRating"\s*:\s*\{[^}]*"ratingValue"\s*:\s*"?([\d.,]+)/i);
  if (ld?.[1]) return ld[1].replace(",", ".");
  const text = htmlToSearchableText(html);
  const m10 = text.match(/\b(\d(?:\.\d)?)\s*\/\s*10\b/);
  if (m10?.[1]) {
    const v = parseFloat(m10[1]);
    if (v >= 1 && v <= 10) return m10[1];
  }
  const m2 = html.match(/\b(\d(?:\.\d)?)\s*\/\s*5\b/);
  if (m2?.[1]) return m2[1];
  const m3 = text.match(/\b(?:rating|score|stars?)[:\s]+(\d(?:\.\d)?)\b/i);
  if (m3?.[1]) {
    const v = parseFloat(m3[1]);
    if (v >= 1 && v <= 10) return m3[1];
  }
  return null;
}

function extractDiscountSignals(html: string, language: string) {
  const text = htmlToSearchableText(html);
  const percent = extractDiscountPercentFromText(text);
  const headline = buildDiscountHeadline(percent, language);
  const social = extractSocialProofLine(text) || "";
  const rating = extractRatingFromHtml(html);
  return {
    discount_percent: percent,
    discount_headline: percent != null ? headline : "",
    social_proof: social,
    rating_from_source: Boolean(rating),
    rating_value: rating || "",
    rating_stars: rating ? 5 : 0,
    urgency_timer_seconds: 0,
  };
}

function normalizeYoutubeToEmbed(url: string): string {
  const u = url.trim();
  const embed = u.match(/youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]+)/i);
  if (embed) return `https://www.youtube.com/embed/${embed[1]}`;
  const watch = u.match(/[?&]v=([a-zA-Z0-9_-]{11})/);
  if (watch) return `https://www.youtube.com/embed/${watch[1]}`;
  const short = u.match(/youtu\.be\/([a-zA-Z0-9_-]+)/i);
  if (short) return `https://www.youtube.com/embed/${short[1]}`;
  return u;
}

function normalizeVideoCandidate(raw: string, pageUrl: string): string | undefined {
  let s = decodeHtml(raw).trim();
  if (!s || s.startsWith("javascript:") || s.startsWith("data:")) return undefined;
  if (s.startsWith("//")) s = `https:${s}`;
  const abs = /^https?:\/\//i.test(s) ? s : toAbsoluteUrl(s, pageUrl);
  if (!abs) return undefined;
  return abs;
}

/** Iframes de tracking, mapas, chat — não são VSL. */
function isJunkVideoContainerUrl(url: string): boolean {
  const u = url.toLowerCase();
  if (
    u.includes("facebook.com/plugins") ||
    u.includes("facebook.net") ||
    u.includes("googletagmanager.com") ||
    u.includes("google.com/maps") ||
    u.includes("maps.google") ||
    u.includes("doubleclick.net") ||
    u.includes("googlesyndication") ||
    u.includes("recaptcha") ||
    u.includes("gstatic.com/recaptcha") ||
    u.includes("sharethis") ||
    u.includes("addthis") ||
    u.includes("hotjar.com") ||
    u.includes("clarity.ms") ||
    u.includes("pixel") && u.includes("facebook")
  ) {
    return true;
  }
  return false;
}

function scoreVideoUrl(url: string): number {
  const u = url.toLowerCase();
  let score = 0;
  if (/youtube\.com\/embed|youtu\.be|youtube-nocookie/i.test(u)) score += 12;
  else if (/youtube\.com\/watch|[?&]v=[a-z0-9_-]{11}/i.test(u)) score += 10;
  if (/player\.vimeo\.com|vimeo\.com\/video|vimeo\.com\/embed/i.test(u)) score += 12;
  else if (/vimeo\.com\/\d+/i.test(u)) score += 8;
  // Bunny Stream: iframe.mediadelivery ou página play — prioridade alta (VSL combo)
  if (/iframe\.mediadelivery\.net\/embed\//i.test(u)) score += 13;
  else if (/video\.bunnycdn\.com\/play\/|bunnycdn\.com\/play\/|bunny\.net\/play\//i.test(u)) score += 12;
  else if (/mediadelivery\.net|bunnycdn\.com|bunny\.net|b-cdn\.net/i.test(u)) score += 9;
  if (/wistia\.com|wi\.st|fast\.wistia\.net/i.test(u)) score += 11;
  if (/loom\.com\/embed/i.test(u)) score += 11;
  if (/dailymotion\.com\/embed|dai\.ly\//i.test(u)) score += 9;
  if (/\.mp4(\?|#|$)/i.test(u) || /\.webm(\?|#|$)/i.test(u)) score += 7;
  if (/\.m3u8(\?|#|$)/i.test(u)) score += 6;
  if (/cloudflarestream\.com|videodelivery\.net|mux\.com/i.test(u)) score += 8;
  if (/jwplayer|jwplatform|brightcove|video\.js/i.test(u)) score += 6;
  if (/vturb|smartplayer|plyr|videojs/i.test(u)) score += 5;
  if (/\/embed\//i.test(u) && !isJunkVideoContainerUrl(u)) score += 3;
  return score;
}

function pickBestVideoUrl(candidates: string[], pageUrl: string): string | undefined {
  let best: { url: string; score: number } | undefined;
  for (const raw of candidates) {
    const n = normalizeVideoCandidate(raw, pageUrl);
    if (!n || isJunkVideoContainerUrl(n)) continue;
    const sc = scoreVideoUrl(n);
    if (sc < 3) continue;
    if (!best || sc > best.score) best = { url: n, score: sc };
  }
  return best?.url;
}

function extractAttrFromTag(tag: string, attr: string): string | undefined {
  const re = new RegExp(`\\b${attr}=["']([^"']*)["']`, "i");
  const m = tag.match(re);
  return m?.[1] !== undefined ? decodeHtml(m[1]) : undefined;
}

function collectIframeVideoCandidates(html: string): string[] {
  const out: string[] = [];
  const re = /<iframe\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const src =
      extractAttrFromTag(tag, "src") ||
      extractAttrFromTag(tag, "data-src") ||
      extractAttrFromTag(tag, "data-lazy-src") ||
      extractAttrFromTag(tag, "data-original") ||
      extractAttrFromTag(tag, "data-video-url") ||
      extractAttrFromTag(tag, "data-url");
    if (src?.trim()) out.push(src.trim());
  }
  return out;
}

/** <video src=…> e atributos lazy comuns em landings. */
function collectVideoTagCandidates(html: string): string[] {
  const out: string[] = [];
  const re = /<video\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    for (const attr of ["src", "data-src", "data-video", "data-video-url", "data-mp4", "data-lazy-src"]) {
      const v = extractAttrFromTag(tag, attr);
      if (v?.trim()) out.push(v.trim().split(/\s+/)[0]);
    }
  }
  return out;
}

/**
 * Muitas páginas de venda (ex.: VSL) só colocam o URL do vídeo dentro de <script> ou em strings JSON.
 * Procura padrões explícitos (não “qualquer URL” para evitar ruído).
 */
function extractVideoUrlsFromScriptsAndInline(html: string): string[] {
  const out: string[] = [];
  const scriptBodies: string[] = [];
  const scriptRe = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let sm: RegExpExecArray | null;
  while ((sm = scriptRe.exec(html)) !== null) {
    if (sm[1]) scriptBodies.push(sm[1]);
  }
  const blob = `${scriptBodies.join("\n")}\n${html}`;
  const patterns: RegExp[] = [
    /https?:\/\/(?:www\.)?youtube\.com\/watch\?[^\s"'<>]{5,400}/gi,
    /https?:\/\/(?:www\.)?youtube\.com\/embed\/[a-zA-Z0-9_-]{6,20}/gi,
    /https?:\/\/(?:www\.)?youtube-nocookie\.com\/embed\/[a-zA-Z0-9_-]{6,20}/gi,
    /https?:\/\/(?:www\.)?youtu\.be\/[a-zA-Z0-9_-]{6,20}/gi,
    /https?:\/\/player\.vimeo\.com\/video\/\d{5,12}/gi,
    /https?:\/\/(?:www\.)?vimeo\.com\/(?:video\/)?\d{5,12}/gi,
    /https?:\/\/iframe\.mediadelivery\.net\/embed\/[^\s"'<>]{5,400}/gi,
    /https?:\/\/video\.bunnycdn\.com\/play\/[^\s"'<>]{5,400}/gi,
    /https?:\/\/[^"'\s<>]*bunnycdn\.com\/play\/[^\s"'<>]{5,400}/gi,
    /https?:\/\/[^"'\s<>]*bunny\.net\/play\/[^\s"'<>]{5,400}/gi,
    /https?:\/\/(?:fast\.)?wistia\.(?:net|com)\/[^"'\s<>]{10,500}/gi,
    /https?:\/\/[^"'\s<>]+\.(?:mp4|webm|m3u8)(?:\?[^"'\s<>]{0,120})?/gi,
    /https?:\/\/[^"'\s<>]*(?:stream|video|player|embed|cdn)[^"'\s<>]*\.(?:mp4|m3u8)(?:\?[^"'\s<>]{0,80})?/gi,
  ];
  for (const re of patterns) {
    let mm: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((mm = re.exec(blob)) !== null) {
      let u = mm[0].replace(/[),.;}\]]+$/g, "").trim();
      if (u.length > 8 && u.length < 2500) out.push(u);
    }
  }
  return out;
}

function walkJsonLdForVideo(obj: unknown, out: string[]): void {
  if (obj === null || obj === undefined) return;
  if (Array.isArray(obj)) {
    for (const x of obj) walkJsonLdForVideo(x, out);
    return;
  }
  if (typeof obj !== "object") return;
  const o = obj as Record<string, unknown>;
  const types = o["@type"];
  const typeStr = Array.isArray(types) ? types.join(" ") : String(types ?? "");
  if (/VideoObject/i.test(typeStr)) {
    for (const k of ["embedUrl", "contentUrl", "url"]) {
      const v = o[k];
      if (typeof v === "string" && v.startsWith("http")) out.push(v);
    }
  }
  for (const v of Object.values(o)) walkJsonLdForVideo(v, out);
}

function extractVideoUrlsFromJsonLd(html: string): string[] {
  const out: string[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    try {
      const raw = m[1]?.trim();
      if (!raw) continue;
      const j = JSON.parse(raw) as unknown;
      walkJsonLdForVideo(j, out);
    } catch {
      /* ignore */
    }
  }
  return out;
}

/** Bunny play/embed → iframe.mediadelivery (mesmo contrato do frontend `resolvePageBuilderVideoUrl`). */
function normalizeBunnyPlayToEmbed(url: string): string | null {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split("/").filter(Boolean);
    const clean = (s: string) => s.split(/[?#]/)[0]?.replace(/\/+$/, "").trim() || "";

    if (host.includes("mediadelivery.net")) {
      const kind = parts[0];
      if ((kind === "embed" || kind === "play") && parts.length >= 3) {
        const libraryId = clean(parts[1] || "");
        const videoId = clean(parts[2] || "");
        if (!libraryId || !videoId) return null;
        return `https://iframe.mediadelivery.net/embed/${libraryId}/${videoId}`;
      }
      return null;
    }

    const isBunnyHost =
      host.includes("bunnycdn.com") ||
      host.includes("bunny.net") ||
      host.includes("b-cdn.net");
    if (!isBunnyHost) return null;
    const pi = parts.indexOf("play");
    if (pi < 0 || parts.length < pi + 3) return null;
    const libraryId = clean(parts[pi + 1] || "");
    const videoId = clean(parts[pi + 2] || "");
    if (!libraryId || !videoId) return null;
    return `https://iframe.mediadelivery.net/embed/${libraryId}/${videoId}`;
  } catch {
    return null;
  }
}

function finalizeVideoPlayableUrl(url: string): string {
  const u = url.trim();
  if (/youtube|youtu\.be/i.test(u) && !/\.(mp4|webm)/i.test(u)) return normalizeYoutubeToEmbed(u);
  const bunny = normalizeBunnyPlayToEmbed(u);
  if (bunny) return bunny;
  return u;
}

/**
 * Extrai o melhor URL de vídeo da página do produtor (vários iframes, meta, JSON-LD, <video>).
 * Não executa JavaScript — páginas que só injetam o vídeo via JS podem não expor URL no HTML.
 * Exportado para testes (import VSL Bunny/YouTube).
 */
export function extractVideoUrl(html: string, pageUrl: string): string | undefined {
  const candidates: string[] = [];

  const ogVideo = extractMeta(html, "og:video:url") || extractMeta(html, "og:video");
  if (ogVideo) candidates.push(ogVideo);

  const twPlayer = extractMeta(html, "twitter:player");
  if (twPlayer) candidates.push(twPlayer);

  candidates.push(...extractVideoUrlsFromJsonLd(html));

  const linkVideo = html.match(/<link[^>]+rel=["']video_src["'][^>]+href=["']([^"']+)["']/i);
  if (linkVideo?.[1]) candidates.push(linkVideo[1]);

  candidates.push(...collectIframeVideoCandidates(html));
  candidates.push(...collectVideoTagCandidates(html));

  const videoTag = html.match(/<video[^>]+src=["']([^"']+)["']/i);
  if (videoTag?.[1]) candidates.push(videoTag[1]);

  const sourceTag = html.match(/<source[^>]+src=["']([^"']+)["']/i);
  if (sourceTag?.[1]) candidates.push(sourceTag[1]);

  candidates.push(...extractVideoUrlsFromScriptsAndInline(html));

  const watchInPage = html.match(/https?:\/\/(?:www\.)?youtube\.com\/watch\?[^"'\s<>]+/i);
  if (watchInPage?.[0]) candidates.push(watchInPage[0]);

  const shortInPage = html.match(/https?:\/\/(?:www\.)?youtu\.be\/[a-zA-Z0-9_-]+/i);
  if (shortInPage?.[0]) candidates.push(shortInPage[0]);

  const vimeoInText = html.match(/https?:\/\/(?:www\.)?vimeo\.com\/(?:video\/)?\d+/i);
  if (vimeoInText?.[0]) {
    const id = vimeoInText[0].match(/(\d+)\s*$/);
    if (id?.[1]) candidates.push(`https://player.vimeo.com/video/${id[1]}`);
  }

  const bunnyPlayInPage = html.match(
    /https?:\/\/(?:video\.)?(?:[^"'\s<>]*\.)?bunnycdn\.com\/play\/[^\s"'<>]+|https?:\/\/iframe\.mediadelivery\.net\/embed\/[^\s"'<>]+/i,
  );
  if (bunnyPlayInPage?.[0]) candidates.push(bunnyPlayInPage[0].replace(/[),.;}\]]+$/g, ""));

  const best = pickBestVideoUrl(candidates, pageUrl);
  if (best) return finalizeVideoPlayableUrl(best);

  return undefined;
}

function firstSentences(text: string, maxChars: number): string {
  const t = cleanText(text);
  if (!t) return "";
  if (t.length <= maxChars) return t;
  const parts = t.split(/(?<=[.!?])\s+/);
  let out = "";
  for (const p of parts) {
    if ((out + " " + p).trim().length > maxChars) break;
    out = out ? `${out} ${p}` : p;
  }
  return out || `${t.slice(0, maxChars).trim()}…`;
}

function isGarbageDescription(text: string): boolean {
  return !text || GARBAGE_META.test(text);
}

function pickHeroTitle(headings: string[], brand: string, metaTitle: string): string {
  const meta = stripTags(metaTitle);
  const good = headings.find(
    (h) =>
      h.length >= 12 &&
      h.length < 280 &&
      !ORDER_NOISE.test(h) &&
      !GARBAGE_META.test(h) &&
      !isPlaceholderHeading(h),
  );
  if (good && good.length >= 28) return good;
  if (
    meta.length >= 20 &&
    meta.length < 320 &&
    !isPlaceholderHeading(meta) &&
    !GARBAGE_META.test(meta)
  ) {
    return meta;
  }
  if (good) return good;
  return brand;
}

function subtitleFromMetaTail(metaTitle: string, hero: string): string | null {
  const meta = stripTags(metaTitle);
  if (!meta || isPlaceholderHeading(meta)) return null;
  const parts = meta.split(/\s*[-–|]\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const tail = parts.slice(1).join(" — ");
  if (
    tail.length >= 18 &&
    tail.length < 280 &&
    !isPlaceholderHeading(tail) &&
    tail.toLowerCase() !== hero.toLowerCase() &&
    !hero.toLowerCase().includes(tail.toLowerCase())
  ) {
    return firstSentences(tail, 220);
  }
  return null;
}

function pickSubtitle(
  headings: string[],
  hero: string,
  description: string,
  locale: RichLocalePack,
  metaTitle: string,
): string {
  const next = headings.find(
    (h) =>
      h !== hero &&
      h.length > 18 &&
      h.length < 260 &&
      !ORDER_NOISE.test(h) &&
      !GARBAGE_META.test(h) &&
      !isPlaceholderHeading(h),
  );
  if (next) return next;
  const fromMeta = subtitleFromMetaTail(metaTitle, hero);
  if (fromMeta) return fromMeta;
  if (!isGarbageDescription(description) && description.length > 20) {
    return firstSentences(description, 220);
  }
  return locale.subtitleFallback;
}

/**
 * Presell própria. Não copia o texto do vendedor.
 * O corpo tem de ter texto original suficiente para a conformidade Ads (não é só nome + botão).
 */
function buildOriginalPresellCopy(args: { language: string; productName: string; price: string }): string {
  const locale = localePack(args.language);
  const name = args.productName.trim() || "Produto";
  const lang = normalizeImporterLang(args.language);
  // Sem preço solto ($780) — bridge pages são bloqueadas no Google Ads.
  void args.price;
  if (lang === "pt-BR" || lang === "pt") {
    return `Como avaliar a oferta de ${name} com transparência

Esta página é um conteúdo informativo independente sobre ${name}. Não somos o fabricante, não processamos pagamentos e não substituímos a ficha técnica, o rótulo nem o atendimento do vendedor.

${locale.sectionWhy}

${locale.bullet1}

${locale.bullet2}

${locale.bullet3}

${locale.sectionWhat}

${locale.richFooter}
${locale.urgency}`.trim();
  }
  return `${name}

${locale.subtitleFallback}

${locale.sectionWhy}
• ${locale.bullet1}
• ${locale.bullet2}
• ${locale.bullet3}

${locale.sectionWhat}
• ${locale.richFooter}
• ${locale.urgency}`.trim();
}

/** Página longa (ex.: Neotonics): texto denso parecido com a oferta. */
function buildRichSalesText(
  paragraphs: string[],
  locale: RichLocalePack,
  price: string,
  language: string,
): string {
  const chunks = paragraphs.slice(0, 22);
  let body = chunks.join("\n\n");
  const max = 5200;
  if (body.length > max) body = `${body.slice(0, max).trim()}…`;

  const priceLine = referencePriceLineRich(language, price);

  return `${body}${priceLine}\n\n—\n${locale.richFooter}\n${locale.urgency}`.trim();
}

function buildCompactSalesText(args: {
  language: string;
  generationNiche?: string;
  productName: string;
  description: string;
  price: string;
  paragraphs: string[];
  listItems: string[];
}): string {
  const locale = localePackForNiche(args.language, args.generationNiche);
  const primary = cleanText(args.description) || args.productName;
  const intro = firstSentences(primary, 420);
  const priceLine = args.price ? referencePriceLineCompact(args.language, args.price) : "";

  const pageBullets = args.listItems.filter((x) => {
    const s = cleanText(x);
    if (!s || isPlaceholderHeading(s)) return false;
    if (primary.length > 40 && primary.includes(s.slice(0, Math.min(40, s.length)))) return false;
    return true;
  });

  if (pageBullets.length >= 3) {
    const lines = pageBullets.slice(0, 10).map((b) => `• ${firstSentences(b, 200)}`);
    return `${intro}\n\n${lines.join("\n")}\n\n${priceLine}\n${locale.urgency}`.trim();
  }

  const extraBullets: string[] = [];
  for (const p of args.paragraphs) {
    if (p === primary || primary.includes(p.slice(0, 50))) continue;
    const snippet = firstSentences(p, 160);
    if (snippet && extraBullets.length < 3) extraBullets.push(snippet);
  }

  const template = `${intro}

${locale.sectionWhy}
• ${locale.bullet1}
• ${locale.bullet2}
• ${locale.bullet3}

${extraBullets.length ? `${locale.sectionFromPage}\n${extraBullets.map((b) => `• ${b}`).join("\n")}\n\n` : ""}${locale.sectionWhat}
• ${locale.richFooter}

${priceLine}
${locale.urgency}`.trim();

  return template;
}

function resolveImportHref(href: string, baseUrl: string): string | null {
  try {
    const u = new URL(href.trim(), baseUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.href;
  } catch {
    return null;
  }
}

const POLICY_LINK_HINTS: { key: keyof ImportedPolicyUrls; re: RegExp }[] = [
  {
    key: "privacy",
    re: /\b(privacy|privacidade|política de privacidade|privacy policy|datenschutz)\b/i,
  },
  {
    key: "terms",
    re: /\b(terms of (service|use)|termos de uso|termos e condi|terms & conditions|conditions générales)\b/i,
  },
  {
    key: "refund",
    re: /\b(refund|return policy|money.?back|devolu|reembolso|política de devolu)\b/i,
  },
  {
    key: "shipping",
    re: /\b(shipping|envio|entrega|delivery|frete)\b/i,
  },
];

/** Links de políticas visíveis na sales page (modo white). */
export function extractPolicyUrlsFromHtml(html: string, pageUrl: string): ImportedPolicyUrls {
  const out: ImportedPolicyUrls = {};
  const re = /<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const href = m[1]?.trim();
    if (!href || href.startsWith("#") || /^javascript:/i.test(href)) continue;
    const label = stripTags(m[2] || "").replace(/\s+/g, " ").trim();
    if (label.length < 4 || label.length > 120) continue;
    const abs = resolveImportHref(href, pageUrl);
    if (!abs) continue;
    for (const { key, re: hint } of POLICY_LINK_HINTS) {
      if (out[key]) continue;
      if (hint.test(label) || hint.test(href)) {
        out[key] = abs;
      }
    }
  }
  return out;
}

const SKIP_SOURCE_EMAIL =
  /noreply|no-reply|privacy@|cookie|sentry|wixpress|cloudflare|googlemail|clickora|dclickora|example\.com$/i;

/** Nome e e-mail visíveis na origem — para o nicho black não inventar contacto. */
export function extractSourceIdentityFromHtml(
  html: string,
  pageUrl: string,
): { businessName?: string; contactEmail?: string } {
  const siteName = extractMeta(html, "og:site_name").trim() || extractMeta(html, "application-name").trim();
  let host = "";
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    host = "";
  }
  const found: string[] = [];
  const re = /mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const email = (m[1] || "").toLowerCase();
    if (!email || SKIP_SOURCE_EMAIL.test(email)) continue;
    if (found.includes(email)) continue;
    found.push(email);
  }
  const plainRe = /\b([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g;
  while ((m = plainRe.exec(html)) !== null) {
    const email = (m[1] || "").toLowerCase();
    if (!email || SKIP_SOURCE_EMAIL.test(email)) continue;
    if (found.includes(email)) continue;
    found.push(email);
  }
  const sameHost = found.find((email) => host && email.endsWith(`@${host}`));
  const contactEmail = sameHost || found[0];
  const businessName =
    siteName && !/clickora|dclickora/i.test(siteName) ? siteName : undefined;
  return {
    ...(businessName ? { businessName } : {}),
    ...(contactEmail ? { contactEmail } : {}),
  };
}

function extractCommercialCtaLabel(html: string, language: string): string | null {
  const re = /<(?:a|button)\b[^>]*>([\s\S]{2,120}?)<\/(?:a|button)>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const label = stripTags(m[1] || "").replace(/\s+/g, " ").trim();
    if (label.length < 4 || label.length > 64) continue;
    if (NOISE_P.test(label) || isPlaceholderHeading(label)) continue;
    if (sourceHasCommercialCta(label)) return label;
  }
  void language;
  return null;
}

/**
 * Quando o hoplink cai em landing fina (text.php, query longa) ou o espelho falha,
 * sugere URLs canónicas / raiz do produto para enriquecer fotos e mirror white.
 */
export function suggestProductEnrichmentUrls(finalUrl: string, html: string): string[] {
  const out: string[] = [];
  /** Hoplink Knownwalk/Everflow não tem sales page no próprio host — não sugerir origin/. */
  if (looksLikeAffiliateHopOnlyUrl(finalUrl)) return out;

  const push = (raw: string) => {
    const t = raw.trim();
    if (!t) return;
    try {
      const abs = new URL(t, finalUrl).href;
      assertExternalProductUrl(abs);
      if (looksLikeAffiliateHopOnlyUrl(abs)) return;
      if (abs.replace(/\/$/, "") === finalUrl.replace(/\/$/, "")) return;
      if (!out.includes(abs)) out.push(abs);
    } catch {
      /* SSRF / inválido */
    }
  };

  const ogUrl = extractMeta(html, "og:url");
  if (ogUrl) push(ogUrl);

  const canonTag = html.match(/<link[^>]+rel=["']canonical["'][^>]*>/i)?.[0] || "";
  const canonHref = canonTag ? htmlTagAttr(canonTag, "href") : "";
  if (canonHref) push(canonHref);

  try {
    const u = new URL(finalUrl);
    const thinPath = /(?:^|\/)(?:text\.php|go|out|click|r|track)(?:\/|$|\.)/i.test(u.pathname);
    const longQuery = u.search.length > 48;
    if (thinPath || longQuery) {
      push(`${u.origin}/`);
    }
  } catch {
    /* ignore */
  }

  return out.slice(0, 2);
}

function htmlLooksLikeWrongProduct(html: string, pageUrl: string): boolean {
  let host: string;
  try {
    host = new URL(pageUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return false;
  }
  if (host.includes("clickora") || host.includes("dclickora")) return false;

  if (looksLikeNonProductImportBody(html)) return true;

  const titleLower = extractTagText(html, "title").toLowerCase();
  const ogTitle = extractMeta(html, "og:title").toLowerCase();

  if (titleLower.includes("clickora") || ogTitle.includes("clickora")) return true;
  if (titleLower.includes("dclickora") || ogTitle.includes("dclickora")) return true;
  if (GARBAGE_META.test(extractMeta(html, "og:description"))) return true;
  return false;
}

const IMPORT_FETCH_MS = 14_000;

/** URL pública Clickora (`/p/{uuid}` ou `/l/slug`) — não é página de produto de plataforma. */
export function looksLikeClickoraHostedPresellUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    if (/^\/p\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\/?$/i.test(u.pathname)) {
      return true;
    }
    if (/^\/l\/[a-z0-9_-]{2,80}\/?$/i.test(u.pathname) && /clickora|dclickora/i.test(u.hostname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function importPresellFromProductUrl(input: ImportPresellInput): Promise<ImportPresellResult> {
  assertExternalProductUrl(input.productUrl);
  if (looksLikeClickoraHostedPresellUrl(input.productUrl)) {
    throw new Error(
      "Esse link é uma presell Clickora (/p/…), não a página do produto. Cole a sales page pública do produto (ex.: https://melaramax.com/) e o hoplink da rede (Knownwalk, BuyGoods, Hotmart…) no campo «Hoplink».",
    );
  }

  const requestedLanguage = input.language || "pt-BR";
  const generationNiche = normalizePresellGenerationNiche(input.generationNiche);
  const offerMarket = normalizeOfferMarket(input.offerMarket);
  const acceptLang = acceptLanguageForPresellImport(requestedLanguage);
  /** Knownwalk/SmartAdv: igual BuyGoods — hop fica no affiliate; browser segue até à sales page. */
  const hopOnlyInput = looksLikeAffiliateHopOnlyUrl(input.productUrl);
  const preservedAffiliate =
    (typeof input.affiliateLink === "string" && input.affiliateLink.trim()) ||
    (hopOnlyInput ? input.productUrl.trim() : "");

  const MIN_HTML_CHARS = 800;
  let fetched: Awaited<ReturnType<typeof safeImportFetch>> | null = null;
  let finalUrl = input.productUrl;
  let html = "";
  let skipStatic = hopOnlyInput;

  if (!skipStatic) {
    try {
      fetched = await safeImportFetch({
        url: input.productUrl,
        timeoutMs: IMPORT_FETCH_MS,
        maxBytes: IMPORT_MAX_HTML_BYTES,
        headers: {
          "user-agent": DEFAULT_UA,
          accept: "text/html,application/xhtml+xml",
          "accept-language": acceptLang,
        },
      });
    } catch (e) {
      if (e instanceof PresellImportBlockedError) throw new Error(e.message);
      throw e;
    }

    if (fetched.status < 200 || fetched.status >= 300) {
      /** 520/CF no destino do hop — cai no browser (como BuyGoods com redirect). */
      skipStatic = true;
    } else {
      finalUrl = fetched.url;
      assertExternalProductUrl(finalUrl);
      html = fetched.body.toString("utf8");
      if (
        looksLikeAffiliateHopOnlyUrl(finalUrl) ||
        looksLikeNonProductImportBody(html, fetched.contentType)
      ) {
        skipStatic = true;
        html = "";
      }
    }
  }

  if (
    !skipStatic &&
    html &&
    htmlLooksLikeWrongProduct(html, finalUrl)
  ) {
    throw new Error(
      "O conteúdo obtido parece ser do painel dclickora, não do produto. Cole o link público da oferta (ex.: theneotonics.com/...), não localhost.",
    );
  }

  /**
   * Espelho de alta fidelidade (Playwright) — por defeito ativo (`PRESELL_IMPORT_MIRROR=0` desliga).
   * Também cobre respostas curtas / SPA sem conteúdo no HTML estático.
   * Hoplink Knownwalk: abre o hop no browser (segue 302 → sales page; retry sem proxy se CF).
   */
  const wantMirror = process.env.PRESELL_IMPORT_MIRROR !== "0";
  const needsBrowserRender =
    skipStatic ||
    html.length < MIN_HTML_CHARS ||
    staticHtmlLikelyMissingMainContent(html);

  let browserStatus: BrowserRenderStatus | "skipped" = "skipped";
  let browserDetail = "";
  let renderedHtml: string | null = null;
  let mirrorParts: { baseHref: string; headSnip: string; bodyInner: string } | null = null;
  if (wantMirror || needsBrowserRender) {
    /** Preferir URL original do hop — o Chromium resolve o redirect como BuyGoods/MaxWeb. */
    const browserStartUrl = hopOnlyInput || skipStatic ? input.productUrl : finalUrl;
    const bundle = await fetchRenderedPageBundle(browserStartUrl, acceptLang, {
      preferDirectNetwork: hopOnlyInput || skipStatic,
    });
    browserStatus = bundle.browser;
    browserDetail = bundle.browserDetail || "";
    renderedHtml = bundle.html || null;
    mirrorParts = bundle.mirrorParts;
    if (bundle.finalUrl && /^https?:\/\//i.test(bundle.finalUrl)) {
      try {
        assertExternalProductUrl(bundle.finalUrl);
        if (!looksLikeAffiliateHopOnlyUrl(bundle.finalUrl)) {
          finalUrl = bundle.finalUrl;
        }
      } catch {
        /* mantém finalUrl anterior */
      }
    }
  }

  if (skipStatic || html.length < MIN_HTML_CHARS) {
    if (
      renderedHtml &&
      renderedHtml.length >= MIN_HTML_CHARS &&
      !looksLikeNonProductImportBody(renderedHtml) &&
      !htmlLooksLikeWrongProduct(renderedHtml, finalUrl)
    ) {
      html = renderedHtml;
    } else if (hopOnlyInput || skipStatic) {
      /** CF 520 na sales page: ainda assim criar presell com brand do destino + hoplink intacto. */
      const peeked =
        (finalUrl && !looksLikeAffiliateHopOnlyUrl(finalUrl) ? finalUrl : null) ||
        (await peekAffiliateHopRedirectUrl(input.productUrl));
      const origin = peeked ? salesOriginFromHopDestination(peeked) : null;
      if (!peeked || !origin) {
        throw new Error(affiliateHopResolveFailedMessage());
      }
      assertExternalProductUrl(origin);
      finalUrl = origin;
      let host = "product";
      try {
        host = new URL(origin).hostname;
      } catch {
        /* ignore */
      }
      const brand = brandFromSalesHostname(host);
      html = stubHtmlForHopResolvedBrand(brand, origin);
      browserStatus = browserStatus === "skipped" ? "failed" : browserStatus;
      browserDetail = [
        browserDetail,
        "Hop Knownwalk/SmartAdv resolvido até à sales page, mas o HTML foi bloqueado (Cloudflare). Nome e CTA gerados a partir do destino; o hoplink de tracking mantém-se. Para espelho white fiel, cole a sales page no 2.º campo quando o Cloudflare permitir.",
      ]
        .filter(Boolean)
        .join(" ");
      mirrorParts = null;
    } else {
      throw new Error(
        [
          "O servidor recebeu pouco HTML (menos de ~800 caracteres).",
          "Causas frequentes: URL de redirecionamento ou incompleto; bloqueio a datacenters (ex.: Cloudflare); ou página que só preenche conteúdo com JavaScript.",
          "Confirma um link https:// completo da página de vendas pública. Se persistir, o site pode bloquear o import — usa o Editor manual ou outro URL da mesma oferta.",
        ].join(" "),
      );
    }
  } else if (
    renderedHtml &&
    renderedHtml.length >= 1200 &&
    !htmlLooksLikeWrongProduct(renderedHtml, finalUrl) &&
    !staticHtmlLikelyMissingMainContent(renderedHtml)
  ) {
    html = renderedHtml;
  }

  const affForMirror = (preservedAffiliate || input.affiliateLink || finalUrl).trim();
  let import_mirror_src_doc: string | undefined;
  let mirrorBaseUrl = finalUrl;

  async function finalizeMirrorFromParts(
    parts: { baseHref: string; headSnip: string; bodyInner: string },
    pageUrl: string,
  ): Promise<string | undefined> {
    const raw = buildMirrorSrcDocFromParts(parts.baseHref, parts.headSnip, parts.bodyInner);
    const finalized = finalizeMirrorSrcDocForImport(raw, pageUrl, affForMirror);
    if (!finalized) return undefined;
    if (!input.userId) return finalized;
    try {
      let pageHint = "mirror";
      try {
        pageHint =
          new URL(pageUrl).hostname.replace(/^www\./, "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) ||
          "mirror";
      } catch {
        /* keep mirror */
      }
      const rh = await rehostMirrorImagesToR2({
        srcDoc: finalized,
        userId: input.userId,
        pageHint,
      });
      return rh.html;
    } catch (err) {
      console.warn("[presellImporter] rehost mirror images skipped", err);
      return finalized;
    }
  }

  if (wantMirror && mirrorParts) {
    import_mirror_src_doc = await finalizeMirrorFromParts(mirrorParts, finalUrl);
  }

  // Sem Playwright (ou captura vazia): montar espelho a partir do HTML estático do fetch.
  if (wantMirror && (import_mirror_src_doc?.length ?? 0) < 800) {
    const staticParts = buildMirrorPartsFromStaticHtml(html, finalUrl);
    if (staticParts) {
      const fromStatic = await finalizeMirrorFromParts(staticParts, finalUrl);
      if (fromStatic && fromStatic.length >= 800) {
        import_mirror_src_doc = fromStatic;
        if (browserStatus === "unavailable" || browserStatus === "disabled" || browserStatus === "failed") {
          browserDetail =
            browserDetail ||
            "Espelho montado a partir do HTML estático (browser de captura indisponível).";
        }
      }
    }
  }

  /** White: se hop deixou landing fina sem espelho/fotos, tenta canónica / raiz do produto. */
  const needsEnrichment =
    generationNiche === "white" &&
    ((import_mirror_src_doc?.length ?? 0) < 800 ||
      extractProductImages(html, finalUrl, htmlFirstFold(html)).length === 0);
  if (needsEnrichment) {
    for (const enrichUrl of suggestProductEnrichmentUrls(finalUrl, html)) {
      try {
        const enrichFetched = await safeImportFetch({
          url: enrichUrl,
          timeoutMs: Math.min(IMPORT_FETCH_MS, 10_000),
          maxBytes: IMPORT_MAX_HTML_BYTES,
          headers: {
            "user-agent": DEFAULT_UA,
            accept: "text/html,application/xhtml+xml",
            "accept-language": acceptLang,
          },
        });
        if (enrichFetched.status < 200 || enrichFetched.status >= 300) continue;
        const enrichHtml = enrichFetched.body.toString("utf8");
        if (enrichHtml.length < MIN_HTML_CHARS || htmlLooksLikeWrongProduct(enrichHtml, enrichFetched.url)) {
          continue;
        }
        if (wantMirror && (import_mirror_src_doc?.length ?? 0) < 800) {
          const enrichBundle = await fetchRenderedPageBundle(enrichFetched.url, acceptLang);
          if (enrichBundle.mirrorParts) {
            const m = await finalizeMirrorFromParts(enrichBundle.mirrorParts, enrichFetched.url);
            if (m && m.length >= 800) {
              import_mirror_src_doc = m;
              mirrorBaseUrl = enrichFetched.url;
              browserStatus = enrichBundle.browser;
              if (enrichBundle.browserDetail) browserDetail = enrichBundle.browserDetail;
            }
          }
        }
        const enrichFold = htmlFirstFold(enrichHtml);
        const enrichImgs = extractProductImages(enrichHtml, enrichFetched.url, enrichFold);
        if (enrichHtml.length > html.length * 1.15 || enrichImgs.length > 0) {
          html = enrichHtml;
          mirrorBaseUrl = enrichFetched.url;
        }
        if ((import_mirror_src_doc?.length ?? 0) >= 800) break;
      } catch (err) {
        console.warn("[presellImporter] enrichment hop skipped", enrichUrl, err);
      }
    }
  }
  if (mirrorBaseUrl !== finalUrl) {
    finalUrl = mirrorBaseUrl;
  }

  const { language, detection: languageDetection } = resolveImportLanguage(requestedLanguage, html);

  const locale = localePackForNiche(language, generationNiche);

  const pageHost = new URL(finalUrl).hostname;
  const brandFromHost = brandFromHostname(pageHost.replace(/^www\./, ""));

  const titleTag = extractTagText(html, "title");
  const ogTitle = extractMeta(html, "og:title");
  const h1 = extractTagText(html, "h1");
  const sourcePageTitleRaw = cleanText(ogTitle || titleTag);
  const source_page_title =
    sourcePageTitleRaw &&
    !GARBAGE_META.test(sourcePageTitleRaw) &&
    !isGenericImportTitle(sourcePageTitleRaw)
      ? sourcePageTitleRaw.slice(0, 120)
      : "";
  const favicon_url = extractFaviconUrlFromHtml(html, finalUrl);

  let productName = splitBrandFromPageTitle(ogTitle || titleTag || "");
  if (!productName || GARBAGE_META.test(productName) || isGenericImportTitle(productName)) {
    const fromH1 = splitBrandFromPageTitle(h1);
    productName =
      (fromH1 && !isGenericImportTitle(fromH1) ? fromH1 : "") ||
      brandFromHost ||
      productName;
  }
  if (GARBAGE_META.test(productName) || isGenericImportTitle(productName)) {
    productName = brandFromHost || productName;
  }

  /** Conteúdo visível da primeira dobra — texto, listas, imagens inline e vídeo no hero. Metadados vêm do HTML completo. */
  const foldHtml = htmlFirstFold(html);

  const headings = extractHeadings(foldHtml).filter((h) => !isPlaceholderHeading(h));
  const paragraphs = extractParagraphs(foldHtml);

  const price = detectPrice(html);
  let images = extractProductImages(html, finalUrl, foldHtml);
  if (
    images.length === 0 &&
    import_mirror_src_doc &&
    import_mirror_src_doc.length > 800
  ) {
    const mirrorFold = import_mirror_src_doc.slice(
      0,
      Math.min(import_mirror_src_doc.length, 150_000),
    );
    const fromMirror = extractProductImages(import_mirror_src_doc, finalUrl, mirrorFold);
    const seen = new Set(images);
    for (const u of fromMirror) {
      if (!seen.has(u)) {
        seen.add(u);
        images.push(u);
      }
    }
    images = images.slice(0, 18);
  }
  // Página completa primeiro (VSL costuma estar abaixo da dobra); fold como fallback.
  const video_url = extractVideoUrl(html, finalUrl) || extractVideoUrl(foldHtml, finalUrl);

  const metaDescription =
    extractMeta(html, "description") || extractMeta(html, "og:description") || "";
  const listItems = extractListItemsFromHtml(foldHtml);
  const bodyParagraphs = extractParagraphs(html.slice(0, Math.min(html.length, 280_000)));
  const heroHeading = headings[0] || h1 || productName;

  let sales_text: string;
  let subtitle: string;
  let cta_text: string;

  const sourceChars = bodyParagraphs.join(" ").length;
  const fromPageCta = extractCommercialCtaLabel(foldHtml, language);
  subtitle = pickSubtitle(headings, heroHeading, metaDescription, locale, titleTag || ogTitle || "");
  cta_text = fromPageCta || locale.cta;

  if (generationNiche === "black") {
    sales_text = buildOriginalPresellCopy({ language, productName, price });
    if (subtitle === locale.subtitleFallback && metaDescription.length > 20) {
      subtitle = firstSentences(metaDescription, 220);
    }
  } else if (sourceChars >= 900 || bodyParagraphs.length >= 5) {
    sales_text = buildRichSalesText(bodyParagraphs, locale, price, language);
  } else if (sourceChars >= 120 || listItems.length >= 2 || paragraphs.length >= 2) {
    sales_text = buildCompactSalesText({
      language,
      generationNiche,
      productName,
      description: metaDescription,
      price,
      paragraphs: bodyParagraphs.length ? bodyParagraphs : paragraphs,
      listItems,
    });
  } else {
    sales_text = buildCompactSalesText({
      language,
      generationNiche,
      productName,
      description: metaDescription,
      price,
      paragraphs: bodyParagraphs.length ? bodyParagraphs : paragraphs,
      listItems,
    });
  }

  const policy_urls = extractPolicyUrlsFromHtml(html, finalUrl);
  const sourceIdentity = extractSourceIdentityFromHtml(html, finalUrl);

  const discount = extractDiscountSignals(html, language);

  const classified = classifyPresellImport({
    mirrorChars: import_mirror_src_doc?.length ?? 0,
    imageCount: images.length,
    salesChars: sales_text.length,
    sourceTextChars: bodyParagraphs.join(" ").length,
    headingCount: headings.length,
    hasPrice: price.trim().length > 0,
    hasSourceCta: sourceHasCommercialCta(htmlToSearchableText(html)),
    title: productName,
    browser: browserStatus,
    generationNiche,
    affiliateHopLink: preservedAffiliate || input.affiliateLink || finalUrl,
  });
  let import_notes = browserDetail ? [...classified.notes, browserDetail] : classified.notes;
  if (
    languageDetection.confidence !== "low" &&
    normalizePresellLocaleKey(requestedLanguage) !== language
  ) {
    import_notes = [
      ...import_notes,
      `Idioma da página detectado como «${languageDetection.locale}» (${languageDetection.source}, confiança ${languageDetection.confidence}); copy e CMP alinhados a esse idioma.`,
    ];
  }

  const foldSampleForTheme = foldHtml.slice(0, 48_000);
  const tintedLightBgHits = countTintedLightBackgroundHits(foldSampleForTheme);
  const storefront_theme = resolveImportStorefrontTheme(html, foldSampleForTheme, tintedLightBgHits);

  const import_mode: PresellImportMode =
    (import_mirror_src_doc?.length ?? 0) >= 800 && classified.publishable
      ? "mirror"
      : classified.mode;

  return {
    product_name: productName,
    title: productName,
    subtitle,
    sales_text,
    cta_text,
    images,
    source_url: finalUrl,
    affiliate_link: preservedAffiliate || input.affiliateLink || finalUrl,
    storefront_theme,
    storefront_hero_tint: tintedLightBgHits >= 1 && storefront_theme === "default",
    official_buy_cta: officialBuyCta(language),
    ...discount,
    ...(video_url ? { video_url } : {}),
    import_notes,
    import_mode,
    publishable: classified.publishable,
    generation_niche: generationNiche,
    ...(offerMarket ? { offer_market: offerMarket } : {}),
    policy_urls,
    ...(sourceIdentity.businessName ? { source_business_name: sourceIdentity.businessName } : {}),
    ...(sourceIdentity.contactEmail ? { source_contact_email: sourceIdentity.contactEmail } : {}),
    ...(source_page_title ? { source_page_title } : {}),
    ...(favicon_url ? { favicon_url } : {}),
    ...(import_mirror_src_doc ? { import_mirror_src_doc } : {}),
    ...(languageDetection.confidence !== "low"
      ? {
          detected_language: languageDetection.locale,
          detected_language_confidence: languageDetection.confidence,
          detected_language_source: languageDetection.source,
        }
      : {}),
  };
}
