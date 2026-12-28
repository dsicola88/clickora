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
import {
  ISOLATED_GATE_TYPES,
  isIsolatedCookieRedirectEnabled,
  isolatedAffiliateLink,
  isolatedCookieStyle,
  isolatedDiscountPercent,
  isolatedMinAge,
  isolatedTrackHrefWithDest,
  resolveIsolatedPageStyle,
  resolveIsolatedSegmentation,
  youtubeEmbedSrc,
} from "./isolatedPresellChrome";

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

/** Espelhos embutidos trazem `</body>` próprio — o chrome tem de ir no documento exterior. */
function insertBeforeLast(html: string, needle: RegExp, snippet: string): string {
  const re = new RegExp(needle.source, needle.flags.includes("g") ? needle.flags : `${needle.flags}g`);
  let last = -1;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) last = match.index;
  if (last < 0) return `${html}${snippet}`;
  return `${html.slice(0, last)}${snippet}${html.slice(last)}`;
}

const COOKIE_BANNER_SPACE =
  `<style id="ck-banner-space">body{padding-bottom:var(--ck-banner-h,12rem)!important}.fold-cta{bottom:var(--ck-banner-h,12rem)!important}@media (max-width:640px){body{padding-bottom:var(--ck-banner-h,16rem)!important}.fold-cta{bottom:var(--ck-banner-h,16rem)!important}#ck-banner[data-cookie-style="cornerCard"],#ck-banner[data-cookie-style="floatingCard"]{left:0!important;right:0!important;bottom:0!important;width:auto!important;max-width:none!important;transform:none!important;border-radius:16px 16px 0 0!important}}</style><script id="ck-banner-space-js">(function(){function s(){var b=document.getElementById("ck-banner");if(!b){if(document.readyState==="loading")return;document.documentElement.style.removeProperty("--ck-banner-h");return}document.documentElement.style.setProperty("--ck-banner-h",Math.ceil(b.getBoundingClientRect().height)+"px")}if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",s);else s();window.addEventListener("resize",s)})();</script>`;

function cookieNoticePath(lang?: string | null): string {
  const loc = (lang || "").trim();
  return loc ? `/aviso-cookies?lang=${encodeURIComponent(loc)}` : "/aviso-cookies";
}

function isClickoraAccountHost(hostname: string): boolean {
  const host = hostname.replace(/^www\./i, "").toLowerCase();
  return host === "dclickora.com" || host === "clickora.com";
}

/** Mesma regra da página pública: URL externa dedicada, senão o aviso da própria lander. */
export function isolatedCookiePolicyHref(settings: unknown, lang?: string | null): string {
  const fallback = cookieNoticePath(lang);
  const rec = asRecord(settings);
  const raw = str(rec.cookiePolicyUrl ?? rec.cookie_policy_url, 2000);
  if (!raw || raw === "/privacidade" || raw === "/privacy" || raw === "/privacy-policy") return fallback;
  if (raw === "/aviso-cookies" || raw.startsWith("/aviso-cookies?")) {
    return raw.includes("lang=") || !lang ? raw : `${raw}${raw.includes("?") ? "&" : "?"}lang=${encodeURIComponent(lang)}`;
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return fallback;
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (isClickoraAccountHost(url.hostname) || path === "/privacidade") return fallback;
    return url.toString();
  } catch {
    return fallback;
  }
}

function cookiePolicyAnchor(href: string, color: string, label: string): string {
  const external = /^https?:\/\//i.test(href);
  const extra = external ? ` target="_blank" rel="noopener noreferrer"` : "";
  return `<a href="${escapeHtml(href)}" data-ck-policy="1" style="color:${color}"${extra}>${escapeHtml(label)}</a>`;
}

function rewriteCookiePolicyAnchor(anchorAttrs: string, label: string, href: string): string {
  const style = /style="([^"]*)"/i.exec(anchorAttrs)?.[1] || "";
  const extra = /^https?:\/\//i.test(href) ? ` target="_blank" rel="noopener noreferrer"` : "";
  return `<a href="${escapeHtml(href)}" data-ck-policy="1"${style ? ` style="${style}"` : ""}${extra}>${label}</a>`;
}

/** Snapshots antigos e HTML já publicado passam a usar a política actual da presell. */
export function applyIsolatedCookiePolicyLink(html: string, settings: unknown, lang?: string | null): string {
  if (!/id="ck-banner"/i.test(html)) return html;
  const href = isolatedCookiePolicyHref(settings, lang);
  if (/data-ck-policy="1"/i.test(html)) {
    return html.replace(/<a\b([^>]*\bdata-ck-policy="1"[^>]*)>([^<]*)<\/a>/i, (_full, attrs: string, label: string) =>
      rewriteCookiePolicyAnchor(attrs, label, href),
    );
  }
  return html.replace(/<div id="ck-banner"[\s\S]*?<\/div>\s*<\/div>/i, (banner) =>
    banner.replace(/<a\b(?![^>]*\bid=["']ck-accept["'])([^>]*)>([^<]*)<\/a>/i, (_full, attrs: string, label: string) =>
      rewriteCookiePolicyAnchor(attrs, label, href),
    ),
  );
}

function cookieBannerBox(style: ReturnType<typeof isolatedCookieStyle>): string {
  const blur = style.blurPx > 0 ? `backdrop-filter:blur(${style.blurPx}px);-webkit-backdrop-filter:blur(${style.blurPx}px);` : "";
  if (style.layout === "corner") {
    return `position:fixed;right:16px;bottom:16px;left:auto;width:min(24rem,calc(100vw - 2rem));z-index:40;background:${style.surface};border:1px solid ${style.border};border-radius:16px;padding:16px 18px;font-family:system-ui,sans-serif;box-shadow:${style.shadow};${blur}`;
  }
  if (style.layout === "floating") {
    return `position:fixed;left:50%;bottom:16px;transform:translateX(-50%);width:min(32rem,calc(100vw - 2rem));z-index:40;background:${style.surface};border:1px solid ${style.border};border-radius:16px;padding:16px 18px;font-family:system-ui,sans-serif;box-shadow:${style.shadow};${blur}`;
  }
  return `position:fixed;left:0;right:0;bottom:0;z-index:40;background:${style.surface};border-top:1px solid ${style.border};padding:16px 18px;font-family:system-ui,sans-serif;box-shadow:${style.shadow};${blur}`;
}

function cookieChoiceStorageKey(pageId?: string | null): string {
  const id = (pageId || "").trim();
  return id ? `ck_choice:${id}` : "ck_choice";
}

/** A escolha de cookies fica nesta presell — outra página no mesmo host volta a mostrar o banner. */
export function upgradeIsolatedCookieChoiceKey(html: string, pageId: string): string {
  const id = pageId.trim();
  if (!id || !/id="ck-banner"/i.test(html)) return html;
  const key = cookieChoiceStorageKey(id);
  return html
    .replace(/localStorage\.getItem\("ck_choice"\)/g, `localStorage.getItem("${key}")`)
    .replace(/localStorage\.setItem\("ck_choice"/g, `localStorage.setItem("${key}"`);
}

export function injectIsolatedCookieBanner(
  html: string,
  lang?: string | null,
  settings?: unknown,
  trackHref?: string,
  pageId?: string | null,
): string {
  if (/id="ck-banner"/i.test(html)) return html;
  const copy = cookieCopy(lang);
  const style = isolatedCookieStyle(settings);
  const redirect = isIsolatedCookieRedirectEnabled(settings) && Boolean(trackHref);
  const choiceKey = cookieChoiceStorageKey(pageId);
  const btn =
    `flex:1;min-width:120px;min-height:44px;padding:10px 14px;border:0;border-radius:8px;font-weight:600;text-align:center;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box`;
  const accept = redirect
    ? `<a id="ck-accept" href="${escapeHtml(trackHref || "")}" style="${btn};background:${style.allowBg};color:${style.allowText}">${escapeHtml(copy.accept)}</a>`
    : `<button type="button" id="ck-accept" style="${btn};background:${style.allowBg};color:${style.allowText}">${escapeHtml(copy.accept)}</button>`;
  const banner = `
<div id="ck-banner" role="dialog" aria-labelledby="ck-title" data-cookie-style="${style.id}" data-cookie-redirect="${redirect ? "1" : "0"}" style="${cookieBannerBox(style)}">
  <p id="ck-title" style="margin:0 0 8px;font-weight:700;color:${style.title}">${escapeHtml(copy.title)}</p>
  <p style="margin:0 0 12px;font-size:14px;line-height:1.45;color:${style.body}">${escapeHtml(copy.body)} ${cookiePolicyAnchor(isolatedCookiePolicyHref(settings, lang), style.link, copy.policy)}</p>
  <div style="display:flex;gap:8px;flex-wrap:wrap">
    ${accept}
    <button type="button" id="ck-close" style="${btn};background:${style.closeBg};color:${style.closeText}">${escapeHtml(copy.close)}</button>
  </div>
</div>
<script>
(function(){
  function dropBanner(){
    var b=document.getElementById("ck-banner");
    if (b) b.remove();
    var s=document.getElementById("ck-banner-space");
    if (s) s.remove();
    var j=document.getElementById("ck-banner-space-js");
    if (j) j.remove();
    document.documentElement.style.removeProperty("--ck-banner-h");
  }
  try {
    if (localStorage.getItem("${choiceKey}")) {
      dropBanner();
      return;
    }
  } catch (e) {}
  function hide(v){
    try { localStorage.setItem("${choiceKey}", v); } catch (e) {}
    dropBanner();
  }
  var a=document.getElementById("ck-accept");
  var c=document.getElementById("ck-close");
  if (a) a.addEventListener("click", function(){
    if (a.tagName === "A") {
      try { localStorage.setItem("${choiceKey}", "accept"); } catch (e) {}
      return;
    }
    hide("accept");
  });
  if (c) c.addEventListener("click", function(){ hide("close"); });
})();
</script>`;
  const padded = insertBeforeLast(html, /<\/body>/i, `${banner}\n`);
  if (/id="ck-banner-space"/i.test(padded)) return padded;
  if (/<\/head>/i.test(padded)) return padded.replace(/<\/head>/i, `${COOKIE_BANNER_SPACE}\n</head>`);
  return `${COOKIE_BANNER_SPACE}${padded}`;
}

/** Snapshots antigos: o CSS do espelho zerava o espaço do banner e tapava o CTA da dobra. */
export function upgradeIsolatedCookieBannerSpace(html: string): string {
  if (!/id="ck-banner"/i.test(html)) return html;
  let out = html;
  if (/id="ck-banner-space"/i.test(out)) {
    out = out.replace(
      /<style id="ck-banner-space">[\s\S]*?<\/style>(?:\s*<script id="ck-banner-space-js">[\s\S]*?<\/script>)?/i,
      COOKIE_BANNER_SPACE,
    );
  } else if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${COOKIE_BANNER_SPACE}\n</head>`);
  }
  if (!/getElementById\("ck-banner-space"\)/.test(out)) {
    out = out.replace(
      /if \(b\) b\.remove\(\);/g,
      'if (b) b.remove(); var s=document.getElementById("ck-banner-space"); if (s) s.remove(); var j=document.getElementById("ck-banner-space-js"); if (j) j.remove(); document.documentElement.style.removeProperty("--ck-banner-h");',
    );
  }
  return out;
}

function gateCopy(type: string, lang: string | null | undefined, minAge: string): { title: string; yes: string; no: string } {
  const pt = (lang || "en").toLowerCase().startsWith("pt");
  if (type === "idade" || type === "idade_sexo" || type === "idade_pais") {
    return pt
      ? { title: `Confirme que tem ${minAge} anos ou mais para continuar.`, yes: "Sim, continuar", no: "Não" }
      : { title: `Confirm you are ${minAge} or older to continue.`, yes: "Yes, continue", no: "No" };
  }
  if (type === "captcha") {
    return pt
      ? { title: "Confirme que é uma pessoa para continuar.", yes: "Continuar", no: "Sair" }
      : { title: "Confirm you are a person to continue.", yes: "Continue", no: "Leave" };
  }
  if (type === "sexo" || type === "sexo_pais" || type === "idade_sexo") {
    return pt
      ? { title: "Seleccione o perfil para continuar.", yes: "Homem", no: "Mulher" }
      : { title: "Select a profile to continue.", yes: "Male", no: "Female" };
  }
  if (type === "pais" || type === "idade_pais") {
    return pt
      ? { title: "Confirme o país para continuar.", yes: "Continuar", no: "Sair" }
      : { title: "Confirm your country to continue.", yes: "Continue", no: "Leave" };
  }
  return pt
    ? { title: "Escolha uma opção para continuar para a oferta.", yes: "Continuar", no: "Ver oferta" }
    : { title: "Choose an option to continue to the offer.", yes: "Continue", no: "See offer" };
}

export function injectIsolatedTypeChrome(
  html: string,
  input: {
    type: string;
    language?: string | null;
    settings?: unknown;
    trackHref: string;
    videoUrl?: string | null;
    affiliateLink?: string | null;
  },
): string {
  const type = (input.type || "").trim().toLowerCase();
  let out = html;
  if (!/data-presell-type=/i.test(out)) {
    out = out.replace(/<html\b/i, `<html data-presell-type="${escapeHtml(type || "review")}"`);
  } else {
    out = out.replace(/data-presell-type="[^"]*"/i, `data-presell-type="${escapeHtml(type || "review")}"`);
  }
  const pageStyle = resolveIsolatedPageStyle(input.settings);
  if (!/data-page-style=/i.test(out)) {
    out = out.replace(/<html\b/i, `<html data-page-style="${escapeHtml(pageStyle.id)}"`);
  }

  if ((type === "vsl" || type === "vsl_tsl") && !/data-presell-vsl=/i.test(out)) {
    const embed = youtubeEmbedSrc(input.videoUrl);
    if (embed) {
      const block = `<div data-presell-vsl="1" style="max-width:960px;margin:16px auto;padding:0 16px"><iframe src="${escapeHtml(embed)}" title="Video" width="100%" height="420" style="border:0;border-radius:12px;background:#000" allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`;
      out = /<main\b[^>]*>/i.test(out) ? out.replace(/<main\b[^>]*>/i, (m) => `${m}\n${block}`) : `${block}${out}`;
    }
  }

  if (type === "desconto" && !/data-presell-discount=/i.test(out)) {
    const pct = isolatedDiscountPercent(input.settings);
    if (pct != null) {
      const bar = `<p data-presell-discount="1" style="margin:0;padding:10px 16px;text-align:center;background:#0f172a;color:#fff;font:600 14px system-ui,sans-serif">${escapeHtml(String(pct))}% off</p>`;
      out = /<body\b[^>]*>/i.test(out) ? out.replace(/<body\b[^>]*>/i, (m) => `${m}\n${bar}`) : `${bar}${out}`;
    }
  }

  if (ISOLATED_GATE_TYPES.has(type) && !/data-presell-gate=/i.test(out)) {
    const fallback = (input.affiliateLink || "").trim();
    const seg = type === "segmentacao" ? resolveIsolatedSegmentation(input.settings, input.language) : null;
    const copy = seg
      ? { title: seg.title, yes: seg.reviewLabel, no: seg.officialLabel }
      : gateCopy(type, input.language, isolatedMinAge(input.settings));
    const reviewHref = seg
      ? isolatedTrackHrefWithDest(input.trackHref, seg.reviewUrl || fallback, "review")
      : input.trackHref;
    const officialHref = seg
      ? isolatedTrackHrefWithDest(input.trackHref, seg.officialUrl || fallback, "official")
      : input.trackHref;
    const closeBtn =
      seg?.allowClose
        ? `<button type="button" id="ck-seg-close" style="display:block;margin:0 0 10px auto;background:none;border:0;color:#0284c7;font-size:13px;font-weight:500;cursor:pointer;text-decoration:underline">${escapeHtml(seg.closeLabel)}</button>`
        : "";
    const gate = `
<div id="ck-gate" data-presell-gate="${escapeHtml(type)}" style="position:fixed;inset:0;z-index:50;background:rgba(15,23,42,.55);display:flex;align-items:flex-end;justify-content:center;padding:16px">
  <div style="width:min(28rem,100%);background:#fff;border-radius:16px;padding:18px;font-family:system-ui,sans-serif;color:#0f172a">
    ${closeBtn}
    <p style="margin:0 0 12px;font-weight:700">${escapeHtml(copy.title)}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${
        seg
          ? `<a id="ck-gate-yes" href="${escapeHtml(reviewHref)}" style="flex:1;min-height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;background:#0f172a;color:#fff;text-decoration:none;font-weight:600">${escapeHtml(copy.yes)}</a>
      <a id="ck-gate-no" href="${escapeHtml(officialHref)}" style="flex:1;min-height:44px;display:inline-flex;align-items:center;justify-content:center;border-radius:8px;background:#475569;color:#fff;text-decoration:none;font-weight:600">${escapeHtml(copy.no)}</a>`
          : `<button type="button" id="ck-gate-yes" style="flex:1;min-height:44px;border:0;border-radius:8px;background:#0f172a;color:#fff;font-weight:600">${escapeHtml(copy.yes)}</button>
      <button type="button" id="ck-gate-no" style="flex:1;min-height:44px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#0f172a;font-weight:600">${escapeHtml(copy.no)}</button>`
      }
    </div>
  </div>
</div>
<script>
(function(){
  var g=document.getElementById("ck-gate");
  if(!g) return;
  function unlock(){ if(g) g.remove(); }
  var y=document.getElementById("ck-gate-yes");
  var n=document.getElementById("ck-gate-no");
  var c=document.getElementById("ck-seg-close");
  if (y && y.tagName === "BUTTON") y.addEventListener("click", unlock);
  if (n && n.tagName === "BUTTON") n.addEventListener("click", function(){
    var kind = g.getAttribute("data-presell-gate") || "";
    if (kind === "sexo" || kind === "sexo_pais" || kind === "grupo_homem" || kind === "grupo_mulher" || kind === "modelos") unlock();
  });
  if (c) c.addEventListener("click", unlock);
  document.addEventListener("click", function(ev){
    var t=ev.target;
    if(!g || !g.isConnected) return;
    var a=t && t.closest ? t.closest('a[href*="/track/r/"]') : null;
    if(a && !g.contains(a)){ ev.preventDefault(); }
  }, true);
})();
</script>`;
    out = insertBeforeLast(out, /<\/body>/i, `${gate}\n`);
  }
  return out;
}

export function isolatedLegalKind(pathname: string): "cookies" | "privacy" | "terms" | "medical" | null {
  const p = (pathname.split("?")[0] || "/").replace(/\/+$/, "") || "/";
  if (p === "/aviso-cookies") return "cookies";
  if (p === "/privacidade") return "privacy";
  if (p === "/termos") return "terms";
  if (p === "/aviso-medico") return "medical";
  return null;
}

export function buildIsolatedLegalHtml(
  kind: "cookies" | "privacy" | "terms" | "medical",
  lang?: string | null,
): string {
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
        : kind === "terms"
          ? pt
            ? "Termos"
            : "Terms"
          : pt
            ? "Aviso médico"
            : "Medical disclaimer";
  const body =
    kind === "cookies"
      ? pt
        ? "Esta página pública pode usar armazenamento técnico para lembrar a escolha do aviso de cookies. A medição essencial de visitas e o salto /track/r/ não dependem de Aceitar. Ferramentas opcionais de anúncio, se existirem, só correm depois de Aceitar."
        : "This public page may use technical storage to remember the cookie notice choice. Essential visit measurement and the /track/r/ hop do not depend on Accept. Optional advertising tools, if enabled, run only after Accept."
      : kind === "medical"
        ? pt
          ? "Esta página não substitui aconselhamento médico. Fale com um profissional de saúde antes de decidir sobre qualquer produto."
          : "This page does not replace medical advice. Talk to a qualified health professional before deciding on any product."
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

export function buildIsolatedLanderHtml(
  input: PresellLiteHtmlInput & { trackHref: string; videoUrl?: string | null },
): {
  html: string;
  source: "lite" | "essentials";
} {
  const originalType = (input.type || "").trim().toLowerCase();
  const liteType = isPresellLiteHtmlEligible(input.type) ? input.type : "review";
  const lite = buildPresellLiteHtml({
    ...input,
    type: liteType,
    includeSpaFallback: false,
  });
  const finish = (html: string, source: "lite" | "essentials") => {
    let next = injectIsolatedTypeChrome(html, {
      type: originalType || liteType,
      language: input.language,
      settings: input.settings,
      trackHref: input.trackHref,
      videoUrl: input.videoUrl,
      affiliateLink: isolatedAffiliateLink(input.content),
    });
    if (originalType === "cookies") {
      next = injectIsolatedCookieBanner(next, input.language, input.settings, input.trackHref, input.id);
    }
    next = applyIsolatedLandingAttribution(next, input.landingAttributionQuery);
    return { html: next, source };
  };
  if (lite.ok) return finish(lite.html, "lite");
  const html = buildEssentialsIsolatedHtml({
    title: input.title,
    content: input.content,
    trackHref: input.trackHref,
    lang: input.language,
    impressionPixelUrl: input.impressionPixelUrl,
  });
  return finish(html, "essentials");
}
