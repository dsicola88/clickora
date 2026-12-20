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
import { pickPresellHeroImage } from "./presellHeroImage";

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

function cookieCopy(lang?: string | null): {
  title: string;
  body: string;
  accept: string;
  close: string;
  policy: string;
} {
  const l = (lang || "en").toLowerCase();
  if (l.startsWith("pt")) {
    return {
      title: "A sua privacidade importa",
      body: "Usamos cookies para fazer esta página funcionar, medir visitas e, quando activo, apoiar publicidade. Aceitar autoriza esse uso. Fechar mantém só cookies essenciais. A medição essencial da visita não depende de Aceitar.",
      accept: "Aceitar",
      close: "Fechar",
      policy: "Política de cookies",
    };
  }
  if (l.startsWith("es")) {
    return {
      title: "Su privacidad importa",
      body: "Usamos cookies para que esta página funcione, medir visitas y, si está activo, apoyar publicidad. Aceptar autoriza ese uso. Cerrar mantiene solo cookies esenciales. La medición esencial de la visita no depende de Aceptar.",
      accept: "Aceptar",
      close: "Cerrar",
      policy: "Política de cookies",
    };
  }
  if (l.startsWith("de")) {
    return {
      title: "Ihre Privatsphäre ist uns wichtig",
      body: "Wir verwenden Cookies, damit diese Seite funktioniert, Besuche zu messen und, falls aktiviert, Werbung zu unterstützen. Akzeptieren erlaubt diese Nutzung. Schließen behält nur notwendige Cookies. Die notwendige Besuchsmessung hängt nicht von Akzeptieren ab.",
      accept: "Akzeptieren",
      close: "Schließen",
      policy: "Cookie-Richtlinie",
    };
  }
  return {
    title: "Your privacy matters",
    body: "We use cookies to run this page, measure visits and, where enabled, support advertising. Accept agrees to this use. Close keeps essential cookies only. Essential visit measurement does not depend on Accept.",
    accept: "Accept",
    close: "Close",
    policy: "Cookie Policy",
  };
}

export function injectIsolatedCookieBanner(html: string, lang?: string | null): string {
  if (/id="ck-banner"/i.test(html)) return html;
  const copy = cookieCopy(lang);
  const banner = `
<div id="ck-banner" role="dialog" aria-labelledby="ck-title" style="position:fixed;left:0;right:0;bottom:0;z-index:40;background:#fff;border-top:1px solid #e2e8f0;padding:16px 18px;font-family:system-ui,sans-serif;box-shadow:0 -8px 24px rgba(15,23,42,.08)">
  <p id="ck-title" style="margin:0 0 8px;font-weight:700;color:#0f172a">${escapeHtml(copy.title)}</p>
  <p style="margin:0 0 12px;font-size:14px;line-height:1.45;color:#334155">${escapeHtml(copy.body)} <a href="/aviso-cookies">${escapeHtml(copy.policy)}</a></p>
  <div style="display:flex;gap:8px;flex-wrap:wrap">
    <button type="button" id="ck-accept" style="flex:1;min-width:120px;padding:10px 14px;border:0;border-radius:8px;background:#0f766e;color:#fff;font-weight:600">${escapeHtml(copy.accept)}</button>
    <button type="button" id="ck-close" style="flex:1;min-width:120px;padding:10px 14px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;font-weight:600">${escapeHtml(copy.close)}</button>
  </div>
</div>
<script>
(function(){
  try {
    if (localStorage.getItem("ck_choice")) {
      var b=document.getElementById("ck-banner");
      if (b) b.remove();
      return;
    }
  } catch (e) {}
  function hide(v){
    try { localStorage.setItem("ck_choice", v); } catch (e) {}
    var b=document.getElementById("ck-banner");
    if (b) b.remove();
  }
  var a=document.getElementById("ck-accept");
  var c=document.getElementById("ck-close");
  if (a) a.addEventListener("click", function(){ hide("accept"); });
  if (c) c.addEventListener("click", function(){ hide("close"); });
})();
</script>`;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, `${banner}\n</body>`);
  return `${html}${banner}`;
}

export function isolatedLegalKind(pathname: string): "cookies" | "privacy" | "terms" | null {
  const p = (pathname.split("?")[0] || "/").replace(/\/+$/, "") || "/";
  if (p === "/aviso-cookies") return "cookies";
  if (p === "/privacidade") return "privacy";
  if (p === "/termos") return "terms";
  return null;
}

export function buildIsolatedLegalHtml(kind: "cookies" | "privacy" | "terms", lang?: string | null): string {
  const l = (lang || "en").toLowerCase();
  const pt = l.startsWith("pt");
  const title =
    kind === "cookies"
      ? pt
        ? "Aviso de cookies"
        : "Cookie notice"
      : kind === "privacy"
        ? pt
          ? "Privacidade"
          : "Privacy"
        : pt
          ? "Termos"
          : "Terms";
  const body =
    kind === "cookies"
      ? pt
        ? "Esta página pública pode usar armazenamento técnico para lembrar a escolha do aviso de cookies. A medição essencial de visitas e o salto /track/r/ não dependem de Aceitar. Ferramentas opcionais de anúncio, se existirem, só correm depois de Aceitar."
        : "This public page may use technical storage to remember the cookie notice choice. Essential visit measurement and the /track/r/ hop do not depend on Accept. Optional advertising tools, if enabled, run only after Accept."
      : pt
        ? "Esta página de oferta é operada pelo anunciante. O site do vendedor tem as suas próprias políticas depois do clique no botão da oferta."
        : "This offer page is operated by the advertiser. The seller site has its own policies after you click through to the offer.";
  return `<!doctype html>
<html lang="${escapeHtml((lang || "en").slice(0, 16))}">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="robots" content="noindex,nofollow"/>
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;font-family:Georgia,serif;background:#f8fafc;color:#0f172a">
<main style="max-width:42rem;margin:0 auto;padding:2rem 1.25rem 4rem">
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(body)}</p>
<p><a href="/">${pt ? "Voltar" : "Back"}</a></p>
</main>
</body>
</html>`;
}

export function buildIsolatedHostFallbackHtml(kind: "construction" | "missing"): string {
  const title = kind === "construction" ? "Em construção" : "Página não encontrada";
  const body =
    kind === "construction"
      ? "Este domínio está ligado. Publique uma presell e escolha-a como página inicial, ou abra o slug público da página."
      : "Não há uma presell publicada neste caminho.";
  return `<!doctype html>
<html lang="pt">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<meta name="robots" content="noindex,nofollow"/>
<title>${title}</title>
</head>
<body style="margin:0;font-family:Georgia,serif;background:#f8fafc;color:#0f172a">
<main style="max-width:42rem;margin:0 auto;padding:2rem 1.25rem 4rem">
<h1>${title}</h1>
<p>${body}</p>
</main>
</body>
</html>`;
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
  const bits = articleBits(content, input.title);
  const headline = bits.headline;
  const intro = bits.intro;
  const cta = bits.cta;
  const pageTitle =
    str(content.title, 160) ||
    str(content.productName, 120) ||
    str(content.product_name, 120) ||
    input.title ||
    headline;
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
<title>${escapeHtml(pageTitle)}</title>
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
  const liteType = isPresellLiteHtmlEligible(input.type) ? input.type : "review";
  const lite = buildPresellLiteHtml({
    ...input,
    type: liteType,
    includeSpaFallback: false,
  });
  if (lite.ok) {
    let html = applyIsolatedLandingAttribution(lite.html, input.landingAttributionQuery);
    if ((input.type || "").trim().toLowerCase() === "cookies") {
      html = injectIsolatedCookieBanner(html, input.language);
    }
    return { html, source: "lite" };
  }
  let html = buildEssentialsIsolatedHtml({
    title: input.title,
    content: input.content,
    trackHref: input.trackHref,
    lang: input.language,
    impressionPixelUrl: input.impressionPixelUrl,
    landingAttributionQuery: input.landingAttributionQuery,
  });
  if ((input.type || "").trim().toLowerCase() === "cookies") {
    html = injectIsolatedCookieBanner(html, input.language);
  }
  return { html, source: "essentials" };
}
