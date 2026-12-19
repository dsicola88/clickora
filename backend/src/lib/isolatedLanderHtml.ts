/**
 * HTML estático para hosting isolado (Cloudflare).
 * Preferência: lite elegível; senão essentials (título + texto + CTA /track/r/).
 * Mesmo documento para pessoa e AdsBot — sem cloaking.
 */
import { createHash } from "node:crypto";
import {
  buildPresellLiteHtml,
  isPresellLiteHtmlEligible,
  type PresellLiteHtmlInput,
} from "./presellLiteHtml";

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
  const direct =
    str(content.product_image_url, 2000) ||
    str(content.productImageUrl, 2000) ||
    str(content.image_url, 2000) ||
    str(content.hero_image, 2000);
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  const imgs = content.product_images ?? content.productImages ?? content.images;
  if (Array.isArray(imgs)) {
    for (const item of imgs) {
      if (typeof item === "string" && /^https?:\/\//i.test(item.trim())) return item.trim().slice(0, 2000);
      if (item && typeof item === "object") {
        const u = str((item as Record<string, unknown>).url, 2000);
        if (u && /^https?:\/\//i.test(u)) return u;
      }
    }
  }
  return "";
}

function articleBits(content: Record<string, unknown>, title: string): {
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
    title ||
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

export function hashIsolatedHtml(html: string): string {
  return createHash("sha256").update(html).digest("hex");
}

/**
 * Snapshots isolados são HTML estático (sem JS). A query da chegada Ads
 * (gclid/wbraid/gbraid/gad_source/UTMs) tem de ir no CTA `/track/r/` e no pixel.
 */
export function applyIsolatedLandingAttribution(html: string, attributionQuery?: string | null): string {
  const params = new URLSearchParams((attributionQuery || "").replace(/^\?/, "").trim());
  if ([...params.keys()].length === 0) return html;
  return html.replace(/\b(href|src)="([^"]+)"/gi, (full, attr: string, rawUrl: string) => {
    const decoded = rawUrl.replace(/&amp;/g, "&");
    if (!/\/track\/(?:r|pixel)\//i.test(decoded)) return full;
    try {
      const absolute = /^https?:\/\//i.test(decoded);
      const parsed = new URL(absolute ? decoded : `https://clickora.invalid${decoded.startsWith("/") ? decoded : `/${decoded}`}`);
      let changed = false;
      for (const [k, v] of params) {
        if (parsed.searchParams.has(k)) continue;
        parsed.searchParams.set(k, v);
        changed = true;
      }
      if (!changed) return full;
      const next = absolute ? parsed.toString() : `${parsed.pathname}${parsed.search}`;
      return `${attr}="${next.replace(/&/g, "&amp;")}"`;
    } catch {
      return full;
    }
  });
}

export function buildEssentialsIsolatedHtml(input: {
  title: string;
  content: unknown;
  trackHref: string;
  lang?: string | null;
  impressionPixelUrl?: string | null;
  landingAttributionQuery?: string | null;
}): string {
  const content = asRecord(input.content);
  const { headline, intro, cta } = articleBits(content, input.title);
  const img = firstImage(content);
  const lang = (input.lang || "pt-BR").slice(0, 16);
  const pixel = input.impressionPixelUrl
    ? `<img src="${escapeHtml(input.impressionPixelUrl)}" width="1" height="1" alt="" style="position:absolute;width:1px;height:1px;opacity:0" />`
    : "";
  const html = `<!doctype html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="robots" content="noindex,nofollow"/>
<title>${escapeHtml(input.title || headline)}</title>
<style>
body{margin:0;font-family:Georgia,serif;background:#f8fafc;color:#0f172a}
main{max-width:42rem;margin:0 auto;padding:2rem 1.25rem 4rem}
h1{font-size:1.75rem;line-height:1.25;margin:0 0 1rem}
p{font-size:1.05rem;line-height:1.55;color:#334155}
img.hero{width:100%;max-height:22rem;object-fit:cover;border-radius:0.75rem;margin:1.25rem 0}
a.cta{display:inline-block;margin-top:1.5rem;padding:0.85rem 1.4rem;background:#0f766e;color:#fff;text-decoration:none;border-radius:0.5rem;font-weight:600;font-family:system-ui,sans-serif}
</style>
</head>
<body>
<main>
<h1>${escapeHtml(headline)}</h1>
${intro ? `<p>${escapeHtml(intro)}</p>` : ""}
${img ? `<img class="hero" src="${escapeHtml(img)}" alt=""/>` : ""}
<p><a class="cta" href="${escapeHtml(input.trackHref)}">${escapeHtml(cta)}</a></p>
</main>
${pixel}
</body>
</html>`;
  return applyIsolatedLandingAttribution(html, input.landingAttributionQuery);
}

export function buildIsolatedLanderHtml(input: PresellLiteHtmlInput & { trackHref: string }): {
  html: string;
  source: "lite" | "essentials";
} {
  if (isPresellLiteHtmlEligible(input.type)) {
    const lite = buildPresellLiteHtml(input);
    if (lite.ok) {
      return {
        html: applyIsolatedLandingAttribution(lite.html, input.landingAttributionQuery),
        source: "lite",
      };
    }
  }
  return {
    html: buildEssentialsIsolatedHtml({
      title: input.title,
      content: input.content,
      trackHref: input.trackHref,
      lang: input.language,
      impressionPixelUrl: input.impressionPixelUrl,
      landingAttributionQuery: input.landingAttributionQuery,
    }),
    source: "essentials",
  };
}
