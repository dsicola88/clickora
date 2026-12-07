/**
 * HTML inicial da lander no domínio do assinante.
 * O primeiro documento já traz título, texto e CTA → /api/track/r/.
 * A SPA hidrata o mesmo `#root` depois. Pessoa, AdsBot e Googlebot recebem o mesmo HTML.
 */

const LANDING_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "gclid",
  "gbraid",
  "wbraid",
  "gad_source",
  "gad_campaignid",
  "fbclid",
  "ttclid",
  "msclkid",
  "sub1",
  "sub2",
  "sub3",
  "clickora_click_id",
  "parent_click_id",
  "cost",
  "externalid",
  "clickid",
  "cid",
  "var1",
  "var2",
  "var3",
  "var4",
  "var5",
  "var6",
  "var7",
  "var8",
  "var9",
  "var10",
];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function str(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function urlStr(value, max) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, max);
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isUnreplacedMacro(value) {
  return /^\{[\w.]+\}$/.test(value) || /^\{\{/.test(value) || /^%7B[\w.]+%7D$/i.test(value);
}

function contentRecord(page) {
  const raw = page && page.content;
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
}

function firstHttpsImage(content) {
  const images = Array.isArray(content.productImages) ? content.productImages : [];
  for (const item of images) {
    const url = urlStr(item, 2000);
    if (/^https:\/\//i.test(url) && !url.includes(" ")) return url;
  }
  return "";
}

export function landingSearchParams(search) {
  const src = search instanceof URLSearchParams ? search : new URLSearchParams(String(search || "").replace(/^\?/, ""));
  const out = new URLSearchParams();
  for (const key of LANDING_KEYS) {
    const value = (src.get(key) || "").trim();
    if (!value || isUnreplacedMacro(value)) continue;
    out.set(key, value);
  }
  const parent = out.get("clickora_click_id") || out.get("parent_click_id") || "";
  if (parent && UUID_RE.test(parent)) out.set("parent_click_id", parent);
  out.delete("clickora_click_id");
  return out;
}

export function buildTenantPresellTrackHref(page, host, search) {
  const id = str(page && page.id, 80);
  const origin = `https://${String(host || "").replace(/\/+$/, "")}`;
  const href = new URL(`${origin}/api/track/r/${encodeURIComponent(id)}`);
  const content = contentRecord(page);
  const to = urlStr(content.affiliateLink || content.affiliate_link || (page.tracking && page.tracking.offerUrl) || "", 2000);
  if (/^https?:\/\//i.test(to)) href.searchParams.set("to", to);
  const landing = landingSearchParams(search);
  for (const [key, value] of landing) href.searchParams.set(key, value);
  href.searchParams.set("source", landing.get("utm_source") || "direct");
  href.searchParams.set("medium", landing.get("utm_medium") || "none");
  if (landing.get("utm_campaign")) href.searchParams.set("campaign", landing.get("utm_campaign"));
  return href.toString();
}

export function buildTenantPresellPixelHref(page, host, search) {
  const id = str(page && page.id, 80);
  const origin = `https://${String(host || "").replace(/\/+$/, "")}`;
  const href = new URL(`${origin}/api/track/pixel/${encodeURIComponent(id)}.gif`);
  const landing = landingSearchParams(search);
  for (const [key, value] of landing) href.searchParams.set(key, value);
  return href.toString();
}

export function buildTenantPresellArticleHtml(page, host, search) {
  const content = contentRecord(page);
  const title = str(page && page.title, 160) || str(content.title, 160) || "Offer";
  const headline =
    str(content.articleHeadline, 200) ||
    str(content.headline, 200) ||
    str(content.title, 200) ||
    title;
  const intro =
    str(content.articleIntro, 600) ||
    str(content.subtitle, 400) ||
    str(content.article, 600) ||
    str(content.salesText, 600) ||
    str(content.sales_text, 600);
  const cta = str(content.ctaText, 80) || str(content.cta_text, 80) || "Continue";
  const img = firstHttpsImage(content);
  const trackHref = buildTenantPresellTrackHref(page, host, search);
  const pixelHref = buildTenantPresellPixelHref(page, host, search);
  const lang = str(page && page.language, 8) || "en";

  return `<main data-presell-prerender="1" lang="${escapeHtml(lang)}" style="max-width:720px;margin:0 auto;padding:20px 16px 48px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.55;color:#111;background:#fafafa">
${img ? `<img src="${escapeHtml(img)}" alt="${escapeHtml(headline)}" width="1200" height="630" fetchpriority="high" decoding="async" style="width:100%;max-height:420px;object-fit:cover;border-radius:12px"/>` : ""}
<h1 style="font-size:clamp(1.35rem,3vw,1.85rem);line-height:1.25;margin:16px 0 12px">${escapeHtml(headline)}</h1>
${intro ? `<p style="color:#333;font-size:1.05rem">${escapeHtml(intro)}</p>` : ""}
<p><a href="${escapeHtml(trackHref)}" style="display:inline-block;background:#0f766e;color:#fff;text-decoration:none;font-weight:600;padding:14px 22px;border-radius:10px">${escapeHtml(cta)}</a></p>
<img src="${escapeHtml(pixelHref)}" width="1" height="1" alt="" decoding="async" fetchpriority="low" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none" aria-hidden="true"/>
</main>`;
}

export function injectTenantPresellIntoShell(shellHtml, page, host, search) {
  const title =
    str(page && page.title, 160) ||
    str(contentRecord(page).articleHeadline, 160) ||
    str(contentRecord(page).title, 160) ||
    "Offer";
  const article = buildTenantPresellArticleHtml(page, host, search);
  let html = String(shellHtml || "");
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  if (/<div id="root"><\/div>/i.test(html)) {
    html = html.replace(/<div id="root"><\/div>/i, `<div id="root">${article}</div>`);
  } else if (/<div id="root">/i.test(html)) {
    html = html.replace(/<div id="root">[\s\S]*?<\/div>/i, `<div id="root">${article}</div>`);
  } else {
    html = html.replace(/<body([^>]*)>/i, `<body$1><div id="root">${article}</div>`);
  }
  return html;
}

export function hasPublicPresellContent(page) {
  return Boolean(page && typeof page === "object" && page.content && typeof page.content === "object");
}

export function followUpPublicPresellPath(page) {
  if (!page || typeof page !== "object") return "";
  const slug = typeof page.slug === "string" ? page.slug.trim() : "";
  if (slug) return `/api/public/presells/slug/${encodeURIComponent(slug)}`;
  const id = typeof page.id === "string" ? page.id.trim() : "";
  if (id) return `/api/public/presells/id/${encodeURIComponent(id)}`;
  return "";
}

export function tenantPresellApiPath(pathname) {
  const trimmed = String(pathname || "/").replace(/\/+$/, "") || "/";
  if (trimmed === "/") return "/api/public/custom-domain/root-presell";
  const parts = trimmed.split("/").filter(Boolean);
  if (parts[0] === "p" && parts[1] && parts.length === 2) {
    const id = decodeURIComponent(parts[1]);
    if (UUID_RE.test(id)) return `/api/public/presells/id/${encodeURIComponent(id)}`;
    return `/api/public/presells/slug/${encodeURIComponent(id)}`;
  }
  if (parts.length === 1) return `/api/public/presells/slug/${encodeURIComponent(decodeURIComponent(parts[0]))}`;
  return "";
}
