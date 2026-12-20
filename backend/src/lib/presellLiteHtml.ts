/**
 * HTML estático mínimo para landers Ads (LCP).
 * Tipos com gate interativo ficam na SPA `/p/:id`.
 */
import {
  isEssentialsImportPresentation,
  isFirstFoldImportPresentation,
} from "./presellImportPresentation";
import { resolveEffectiveOfferForPresell, type LinkedOfferSnapshot } from "./offerValidation";
import { pickPresellHeroImage } from "./presellHeroImage";
import { sanitizeMirrorEmbedForLiteHtml } from "./sanitizeMirrorEmbedForLiteHtml";
import { resolveIsolatedPageStyle } from "./isolatedPresellChrome";

/** Gates / builder / overlays — não servem como HTML lite por defeito. */
const LITE_BLOCKED_TYPES = new Set([
  "cookies",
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
  "builder",
  "desconto",
  "modelos",
  // Precisam da SPA (vídeo / redirect no 1.º gesto)
  "vsl",
  "vsl_tsl",
  "fantasma",
]);

const MIRROR_TRACK_MARKER = "https://clickora.invalid/__TRACK_OFFER__";

function isWhiteNiche(content: Record<string, unknown>): boolean {
  return content.generationNiche === "white" || content.generation_niche === "white";
}

/** URL de track (absoluto, `//host`, `/api/…` ou só `/track/r/…`) + query até ao fim do atributo. */
const MIRROR_TRACK_URL_RE =
  /(?:https?:)?(?:\/\/[^"'<>\s()/]+)?(?:\/[\w.~%-]+)*?\/track\/r\/[0-9a-f-]{36}(?:\?[^"'<>\s#]*)?/gi;

function mergeMissingParams(url: string, params: URLSearchParams): string {
  if ([...params.keys()].length === 0) return url;
  try {
    const u = new URL(url);
    let changed = false;
    for (const [k, v] of params) {
      if (u.searchParams.has(k)) continue;
      u.searchParams.set(k, v);
      changed = true;
    }
    return changed ? u.toString() : url;
  } catch {
    return url;
  }
}

function buildTrackCtaHref(trackHref: string, attribution: URLSearchParams, to?: string | null): string {
  const params = new URLSearchParams();
  if (to) params.set("to", to);
  for (const [k, v] of attribution) params.set(k, v);
  const qs = params.toString();
  return qs ? `${trackHref}?${qs}` : trackHref;
}

function escapeAttrAmp(s: string): string {
  return s.replace(/&/g, "&amp;");
}

/**
 * Substitui marcador / track antigo pelo track desta página (evita IDs da irmã no pacote).
 * Cada `/track/r/…` mantém o seu `to=` e recebe a mesma atribuição da chegada que o CTA principal.
 */
function rewriteMirrorTrackHrefs(
  html: string,
  trackHref: string,
  attribution: URLSearchParams,
  offerForward: URLSearchParams,
  markerHref: string,
): string {
  const out = html.replace(MIRROR_TRACK_URL_RE, (match) => {
    let to: string | null = null;
    const qIdx = match.indexOf("?");
    if (qIdx >= 0) {
      const query = match.slice(qIdx + 1).replace(/&amp;|&#0*38;|&#x0*26;/gi, "&");
      const raw = new URLSearchParams(query).get("to")?.trim();
      if (raw && /^https?:\/\//i.test(raw)) to = mergeMissingParams(raw, offerForward);
    }
    return escapeAttrAmp(buildTrackCtaHref(trackHref, attribution, to));
  });
  return out.split(MIRROR_TRACK_MARKER).join(escapeAttrAmp(markerHref));
}

export function isPresellLiteHtmlEligible(type: string | null | undefined): boolean {
  const t = (type || "").trim().toLowerCase();
  if (!t) return false;
  return !LITE_BLOCKED_TYPES.has(t);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function str(v: unknown, max = 400): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function firstImage(content: Record<string, unknown>): string {
  return pickPresellHeroImage(content);
}

function publicDocumentTitle(pageTitle: string, content: Record<string, unknown>, headline: string): string {
  const product =
    str(content.title, 160) ||
    str(content.product_name, 120) ||
    str(content.productName, 120) ||
    headline;
  const raw = (pageTitle || "").trim();
  if (!raw) return product || "Oferta";
  if (product && /google ads|meta ads|tiktok ads|\badwords\b/i.test(raw)) return product;
  return raw.slice(0, 160);
}

function stripLeadingCopy(text: string, prefix: string): string {
  const body = text.trim();
  const head = prefix.trim();
  if (!head) return body;
  if (body.toLowerCase().startsWith(head.toLowerCase())) return body.slice(head.length).trim();
  return body;
}

function extraArticleCopy(content: Record<string, unknown>, intro: string): string {
  const sales = str(content.salesText, 1600) || str(content.sales_text, 1600) || str(content.description, 800);
  if (!sales || sales === intro) return "";
  const headline = articleBits(content).headline;
  let extra = sales;
  extra = stripLeadingCopy(extra, headline);
  if (intro) extra = stripLeadingCopy(extra, intro);
  if (!extra || extra === intro || extra === headline) return "";
  if (intro && extra.startsWith(intro.slice(0, 80))) extra = extra.slice(intro.length).trim();
  return extra;
}

const MIRROR_MAX = 450_000;

/** Espelho white: importMirrorSrcDoc / widget html do pageDocument (não só mirror_html). */
function extractMirrorHtml(content: Record<string, unknown>): string {
  const direct =
    str(content.mirror_html, MIRROR_MAX) ||
    str(content.mirrorHtml, MIRROR_MAX) ||
    str(content.import_mirror_src_doc, MIRROR_MAX) ||
    str(content.importMirrorSrcDoc, MIRROR_MAX);
  if (direct.length > 200) return direct;

  const doc = asRecord(content.pageDocument ?? content.page_document);
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  for (const section of sections) {
    const cols = Array.isArray(asRecord(section).columns) ? (asRecord(section).columns as unknown[]) : [];
    for (const col of cols) {
      const widgets = Array.isArray(asRecord(col).widgets) ? (asRecord(col).widgets as unknown[]) : [];
      for (const widget of widgets) {
        const w = asRecord(widget);
        if (w.type !== "html") continue;
        const code = str(asRecord(w.content).code, MIRROR_MAX);
        if (code.length > 200) return code;
      }
    }
  }
  return "";
}

function articleBits(content: Record<string, unknown>): {
  headline: string;
  intro: string;
  cta: string;
} {
  const article = asRecord(content.article);
  const headline =
    str(article.headline, 160) ||
    str(content.articleHeadline, 160) ||
    str(content.title, 160) ||
    str(content.product_name, 120) ||
    str(content.productName, 120) ||
    "Oferta";
  const intro =
    str(article.intro, 800) ||
    str(content.articleIntro, 800) ||
    str(content.subtitle, 400) ||
    str(content.description, 400);
  const cta =
    str(article.cta_label, 80) ||
    str(article.ctaLabel, 80) ||
    str(content.cta_text, 80) ||
    str(content.ctaText, 80) ||
    "Ver oferta";
  return { headline, intro, cta };
}

export type PresellLiteHtmlInput = {
  id: string;
  title: string;
  type: string;
  language?: string | null;
  content: unknown;
  tracking: unknown;
  offer?: LinkedOfferSnapshot | null;
  /** Base absoluta da API de track, ex. https://go.exemplo.com/api ou https://api…/api */
  trackApiBase: string;
  /** Fallback SPA se o visitante precisar da experiência completa */
  spaPath?: string;
  /** Hosting isolado não tem SPA — omitir o link «Versão completa». */
  includeSpaFallback?: boolean;
  /** Pixel 1×1 (impressão) — sem JS; opcional se ausente. */
  impressionPixelUrl?: string | null;
  /** Click IDs / UTMs da URL de chegada: a página lite não tem JS para os passar ao hop. */
  landingAttributionQuery?: string | null;
  /** sub1/sub2 + `offerQueryForwardAllowlist` da chegada — fundidos no hoplink (`to=`), como na SPA. */
  offerForwardQuery?: string | null;
  /** settings.pageStyle / cookie* — a Final URL isolada tem de respeitar o modelo escolhido. */
  settings?: unknown;
};

export type PresellLiteHtmlResult =
  | { ok: true; html: string; eligible: true }
  | { ok: false; eligible: false; reason: string };

/**
 * Gera documento HTML autónomo (sem React) para Ads LCP.
 * CTA aponta para `/track/r/:presellId` na base de tracking.
 */
export function buildPresellLiteHtml(input: PresellLiteHtmlInput): PresellLiteHtmlResult {
  if (!isPresellLiteHtmlEligible(input.type)) {
    return { ok: false, eligible: false, reason: `type_not_lite:${input.type}` };
  }
  const content = asRecord(input.content);
  const resolvedOffer = resolveEffectiveOfferForPresell({
    offer: input.offer ?? null,
    content: input.content,
    tracking: input.tracking,
  });
  if (!resolvedOffer.ok) {
    return {
      ok: false,
      eligible: false,
      reason: resolvedOffer.reason === "missing_offer" ? "missing_offer" : resolvedOffer.reason,
    };
  }

  const trackBase = input.trackApiBase.replace(/\/+$/, "");
  const trackHref = `${trackBase}/track/r/${encodeURIComponent(input.id)}`;
  const attribution = new URLSearchParams((input.landingAttributionQuery || "").replace(/^\?/, "").trim());
  const offerForward = new URLSearchParams((input.offerForwardQuery || "").replace(/^\?/, "").trim());
  const forwardedTo = mergeMissingParams(resolvedOffer.destination, offerForward);
  const ctaHref = buildTrackCtaHref(
    trackHref,
    attribution,
    forwardedTo !== resolvedOffer.destination ? forwardedTo : null,
  );
  const { headline, intro, cta } = articleBits(content);
  const title = publicDocumentTitle(str(input.title, 160), content, headline);
  const img = firstImage(content);
  const extraCopy = extraArticleCopy(content, intro);
  const lang = (input.language || "pt").trim().slice(0, 8) || "pt";
  const spa = input.spaPath || `/p/${input.id}`;
  // Espelho só no nicho white — black fica no portal editorial (igual à SPA).
  const mirrorRaw =
    isWhiteNiche(content) && !isEssentialsImportPresentation(content) ? extractMirrorHtml(content) : "";
  const sourceUrl =
    str(content.sourceUrl, 2000) || str(content.source_url, 2000) || str(content.product_url, 2000);
  const mirrorSanitized =
    mirrorRaw.length > 200 && mirrorRaw.length < 450_000
      ? sanitizeMirrorEmbedForLiteHtml(
          rewriteMirrorTrackHrefs(mirrorRaw, trackHref, attribution, offerForward, ctaHref),
          { trackHref: ctaHref, sourceUrl },
        )
      : "";
  const useMirror = mirrorSanitized.length > 200;
  const pageStyle = resolveIsolatedPageStyle(input.settings);
  const firstFold =
    useMirror && (isFirstFoldImportPresentation(content) || pageStyle.mirrorClip === "firstFold");

  const hero = img
    ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(headline)}" width="1200" height="630" fetchpriority="high" decoding="async" style="width:100%;max-height:420px;object-fit:cover;border-radius:12px" />`
    : "";

  const body = useMirror
    ? firstFold
      ? `<div class="mirror fold">${mirrorSanitized}</div>
       <p class="fold-cta"><a class="cta" href="${escapeHtml(ctaHref)}">${escapeHtml(cta)}</a></p>`
      : `<div class="mirror">${mirrorSanitized}</div>`
    : `<article>
         ${hero}
         <h1>${escapeHtml(headline)}</h1>
         ${intro ? `<p class="intro">${escapeHtml(intro)}</p>` : ""}
         ${extraCopy ? `<p class="intro">${escapeHtml(extraCopy)}</p>` : ""}
         <p><a class="cta" href="${escapeHtml(ctaHref)}">${escapeHtml(cta)}</a></p>
       </article>`;

  const impressionPixel = str(input.impressionPixelUrl, 4000);
  const impressionImg =
    impressionPixel && /^https?:\/\//i.test(impressionPixel)
      ? `<img src="${escapeHtml(impressionPixel)}" width="1" height="1" alt="" decoding="async" fetchpriority="low" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none" aria-hidden="true" />`
      : "";

  const html = `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}" data-page-style="${escapeHtml(pageStyle.id)}" data-presell-type="${escapeHtml((input.type || "").trim().toLowerCase() || "review")}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="robots" content="noindex,nofollow"/>
<title>${escapeHtml(title)}</title>
${img ? `<link rel="preload" as="image" href="${escapeHtml(img)}"/>` : ""}
<style>
  :root{color-scheme:light}
  body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.55;color:${pageStyle.text};background:${pageStyle.bg}}
  main{max-width:${useMirror ? "none" : "720px"};margin:0 auto;padding:${useMirror ? "0" : "20px 16px 48px"}}
  h1{font-size:clamp(1.35rem,3vw,1.85rem);line-height:1.25;margin:16px 0 12px}
  .intro{color:${pageStyle.text};font-size:1.05rem}
  .cta{display:inline-block;background:${pageStyle.cta};color:${pageStyle.ctaText}!important;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:10px}
  .cta:hover{filter:brightness(1.05)}
  .mirror{width:100%;overflow-x:auto}
  .mirror.fold{max-height:${pageStyle.foldMaxVh}vh;overflow:hidden;position:relative}
  .fold-cta{position:sticky;bottom:0;margin:0;padding:14px 16px;text-align:center;background:rgba(250,250,250,.96);border-top:1px solid #e5e7eb}
  .mirror img{max-width:100%;height:auto}
  .spa{margin-top:28px;font-size:12px;color:#666}
  .spa a{color:#555}
</style>
</head>
<body>
<main>
${body}
${input.includeSpaFallback === false ? "" : `<p class="spa"><a href="${escapeHtml(spa)}">Versão completa</a></p>`}
${impressionImg}
</main>
</body>
</html>`;

  return { ok: true, eligible: true, html };
}
