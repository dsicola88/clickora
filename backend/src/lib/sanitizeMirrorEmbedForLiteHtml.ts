/**
 * Sanitização defensiva do espelho embutido no HTML lite (`/l/:id`).
 * O AdsBot vê esta página sem sandbox — deve estar alinhada ao iframe público (sem executáveis).
 */
import { parse, type HTMLElement } from "node-html-parser";
import { sanitizeMirrorUntrustedAnchors } from "./mirrorExternalHosts";
import { stripHtmlMarketingExecutors } from "./stripHtmlMarketingExecutors";

/** CSP para documento lite — declarada em `getPublicHtml` quando o espelho é servido. */
export const PRESSELL_LITE_HTML_CSP =
  "default-src 'self' https: data: blob:; script-src 'none'; object-src 'none'; embed-src 'none'; base-uri 'none'; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://www.google.com https://maps.google.com; form-action 'self' https:; upgrade-insecure-requests";

const LITE_IFRAME_HOST_SUFFIXES = [
  "youtube.com",
  "youtube-nocookie.com",
  "youtu.be",
  "vimeo.com",
  "google.com",
  "maps.google.com",
];

function hostAllowedForLiteIframe(hostname: string): boolean {
  const h = hostname.replace(/^www\./i, "").toLowerCase();
  return LITE_IFRAME_HOST_SUFFIXES.some((suffix) => h === suffix || h.endsWith(`.${suffix}`));
}

function stripDangerousMetaAndBase(root: HTMLElement): void {
  root.querySelectorAll("base").forEach((n) => n.remove());
  root.querySelectorAll("link[rel]").forEach((node) => {
    const el = node as HTMLElement;
    const rel = (el.getAttribute("rel") || "").toLowerCase();
    if (rel.includes("import")) {
      el.remove();
      return;
    }
    const as = (el.getAttribute("as") || "").toLowerCase();
    if ((rel.includes("preload") || rel.includes("modulepreload")) && as === "script") {
      el.remove();
    }
  });
  root.querySelectorAll("meta[http-equiv]").forEach((node) => {
    const el = node as HTMLElement;
    const he = (el.getAttribute("http-equiv") || "").trim().toLowerCase();
    if (he === "refresh" || he === "set-cookie" || he === "content-security-policy") {
      el.remove();
    }
  });
}

function stripInlineEventHandlers(root: HTMLElement): void {
  root.querySelectorAll("*").forEach((node) => {
    const el = node as HTMLElement;
    const attrs = el.attributes as Record<string, string> | undefined;
    if (!attrs) return;
    for (const name of Object.keys(attrs)) {
      if (/^on/i.test(name)) el.removeAttribute(name);
    }
  });
}

function sanitizeLiteIframes(root: HTMLElement): void {
  root.querySelectorAll("iframe").forEach((node) => {
    const el = node as HTMLElement;
    const src = (el.getAttribute("src") || "").trim();
    if (!src || src.toLowerCase().startsWith("javascript:")) {
      el.remove();
      return;
    }
    try {
      const abs = new URL(src, "https://safe.invalid/");
      if (abs.protocol !== "https:" && abs.protocol !== "http:") {
        el.remove();
        return;
      }
      if (!hostAllowedForLiteIframe(abs.hostname)) {
        el.remove();
      }
    } catch {
      el.remove();
    }
  });
}

const LITE_OFFER_CTA_LABEL =
  /order\s*now|buy\s*now|add to cart|comprar agora|shop now|checkout|get started|go directly|official site|official shop|get\s+[\w\s]{0,48}official|get\s+(?:[\w.'’-]+\s+){0,6}now\b|claim\s+offer|secure\s+order|ver oferta|continuar|try\s+it|risk[\s-]?free|rush\s+my\s+order|order\s+today|buy\s+today|yes!?\s*i\s+want|i\s+want\s+\w+/i;

const LITE_BUTTONISH_CLASS =
  /\b(?:btn[\w-]*|[\w-]*button|cta[\w-]*|elementor-button|anchor_to_product)\b/i;

const LITE_SOFT_NAV_LABEL =
  /^(contact|contacto|terms(\s+of\s+(service|use))?|privacy(\s+policy)?|return(\s+policy)?|returns|refund(\s+policy)?|disclaimer|shipping(\s+policy)?|cookie(\s+policy)?|about(\s+us)?|faq|support|references)$/i;

function isLiteOfferCta(label: string, className: string): boolean {
  const text = (label || "").replace(/\s+/g, " ").trim();
  if (text && LITE_SOFT_NAV_LABEL.test(text)) return false;
  if (LITE_OFFER_CTA_LABEL.test(text)) return true;
  return Boolean(className && LITE_BUTTONISH_CLASS.test(className));
}

function isDeadLiteHref(href: string): boolean {
  const h = (href || "").trim();
  return !h || h === "#" || /^(javascript|void|vbscript|data):/i.test(h);
}

function isTrackedLiteHref(href: string): boolean {
  return /\/track\/r\//i.test(href) || /clickora\.invalid\/__TRACK_OFFER__/i.test(href);
}

/**
 * Sales pages usam `javascript:void(0)` ou o checkout do vendedor nos botões.
 * O clique da Final URL tem de passar sempre por `/track/r/` — senão o gclid some e a Clickora não vê o hop.
 */
function repairDeadLiteOfferCtas(root: HTMLElement, trackHref: string): void {
  if (!trackHref) return;
  root.querySelectorAll("a").forEach((node) => {
    const el = node as HTMLElement;
    const href = (el.getAttribute("href") || "").trim();
    if (isTrackedLiteHref(href)) return;
    const label = `${el.textContent || ""} ${el.getAttribute("aria-label") || ""}`;
    if (!isLiteOfferCta(label, el.getAttribute("class") || "")) return;
    if (!isDeadLiteHref(href) && /^(mailto|tel):/i.test(href)) return;
    el.setAttribute("href", trackHref);
    el.setAttribute("target", "_top");
    el.setAttribute("rel", "noopener noreferrer");
    el.setAttribute("data-clickora-offer", "1");
  });
  promoteDeadPurchaseControls(root, trackHref);
}

/**
 * Texto de compra curto. Mais estreito que o CTA de âncoras: um bloco de texto
 * só vira link quando a etiqueta é inequivocamente o botão de encomenda.
 */
const DEAD_PURCHASE_LABEL =
  /^(?:jetzt\s+(?:kaufen|bestellen)|buy\s*now|order\s*now|shop\s*now|add\s+to\s+cart|comprar(?:\s+agora)?|acheter(?:\s+maintenant)?|in\s+den\s+warenkorb)$/i;

const DEAD_PURCHASE_TAGS = new Set(["div", "span", "button", "p"]);

function escapeAttr(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/**
 * Espelhos de checkout (ex.: «JETZT KAUFEN») ficam em `<div>` depois de remover o script.
 * O visitante vê o botão e o toque não faz nada. O bloco exterior com essa etiqueta passa a `/track/r/`.
 */
function promoteDeadPurchaseControls(root: HTMLElement, trackHref: string): void {
  const href = escapeAttr(trackHref);
  root.querySelectorAll("div, span, button, p").forEach((node) => {
    const el = node as HTMLElement;
    const tag = (el.tagName || "").toLowerCase();
    if (!DEAD_PURCHASE_TAGS.has(tag)) return;
    if (el.closest("a")) return;
    if (el.querySelector("a, button, input, select, textarea")) return;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (!DEAD_PURCHASE_LABEL.test(text)) return;
    const parent = el.parentNode as HTMLElement | null;
    const parentTag = (parent?.tagName || "").toLowerCase();
    const parentText = (parent?.textContent || "").replace(/\s+/g, " ").trim();
    if (parent && parentText === text && DEAD_PURCHASE_TAGS.has(parentTag)) return;
    const cls = el.getAttribute("class");
    const style = el.getAttribute("style");
    el.replaceWith(
      `<a href="${href}" target="_top" rel="noopener noreferrer" data-clickora-offer="1"${
        cls ? ` class="${escapeAttr(cls)}"` : ""
      }${style ? ` style="${escapeAttr(style)}"` : ""}>${el.innerHTML}</a>`,
    );
  });
}

/** Avisos legais da Clickora ficam no host da lander — nunca no domínio do vendedor. */
const PLATFORM_LEGAL_PATHS = new Set(["/aviso-cookies", "/privacidade", "/termos", "/aviso-medico"]);

function platformLegalPath(href: string): string | null {
  const raw = href.trim();
  if (!raw || raw.startsWith("//") || raw.startsWith("#") || /^(mailto|tel|javascript):/i.test(raw)) return null;
  try {
    const parsed = raw.startsWith("/")
      ? new URL(raw, "https://clickora.invalid")
      : /^https?:\/\//i.test(raw)
        ? new URL(raw)
        : null;
    if (!parsed) return null;
    const path = (parsed.pathname.replace(/\/+$/, "") || "/").toLowerCase();
    return PLATFORM_LEGAL_PATHS.has(path) ? `${path}${parsed.search}` : null;
  } catch {
    return null;
  }
}

/** Relativos da sales page (`/common/terms.html`) 404 no host isolado. */
function absolutizeLiteVendorHrefs(root: HTMLElement, sourceUrl: string): void {
  let base: URL;
  try {
    base = new URL(sourceUrl);
  } catch {
    return;
  }
  root.querySelectorAll("a[href]").forEach((node) => {
    const el = node as HTMLElement;
    const href = (el.getAttribute("href") || "").trim();
    if (/\/track\/(?:r|pixel)\//i.test(href)) return;
    const legal = platformLegalPath(href);
    if (legal) {
      // Relativo fica no host da lander. Absoluto só volta se o repair o tiver colado no vendedor.
      if (href.startsWith("/")) return;
      try {
        if (new URL(href).origin === base.origin) {
          el.setAttribute("href", legal);
          if (el.getAttribute("target") === "_blank") el.removeAttribute("target");
        }
      } catch {
        /* keep original */
      }
      return;
    }
    if (!href.startsWith("/") || href.startsWith("//")) return;
    try {
      el.setAttribute("href", new URL(href, base).href);
      if (!el.getAttribute("target")) el.setAttribute("target", "_blank");
      el.setAttribute("rel", "noopener noreferrer");
    } catch {
      /* keep original */
    }
  });
}

/**
 * Coluna vazia com largura fixa (ex.: logótipo removido na importação) empurra o texto
 * vizinho para fora do ecrã no telemóvel.
 */
function collapseEmptyFlexSpacers(root: HTMLElement): void {
  root.querySelectorAll("div[style]").forEach((node) => {
    const el = node as HTMLElement;
    const style = el.getAttribute("style") || "";
    if (!/(?:^|;)\s*flex\s*:\s*0\s+0\s+\d+px/i.test(style)) return;
    if (/background|border|url\(/i.test(style)) return;
    if (el.getAttribute("class") || el.getAttribute("id")) return;
    if (el.innerHTML.replace(/&nbsp;|\s/gi, "") !== "") return;
    const parentStyle = (el.parentNode as HTMLElement | null)?.getAttribute?.("style") || "";
    if (!/display\s*:\s*flex/i.test(parentStyle)) return;
    el.remove();
  });
}

/** Preload gerado pela Clickora com host inválido (`https://assets/…`) em snapshots antigos. */
function dropInvalidPreloads(root: HTMLElement): void {
  root.querySelectorAll('link[rel="preload"][as="image"]').forEach((node) => {
    const el = node as HTMLElement;
    const href = (el.getAttribute("href") || "").trim();
    if (!/^https?:\/\//i.test(href)) return;
    try {
      if (!new URL(href).hostname.includes(".")) el.remove();
    } catch {
      el.remove();
    }
  });
}

export type SanitizeMirrorEmbedOptions = {
  trackHref?: string;
  sourceUrl?: string;
};

/**
 * Remove executáveis, redirects e embeds de risco antes de injetar o espelho no lite HTML.
 */
export function sanitizeMirrorEmbedForLiteHtml(html: string, opts: SanitizeMirrorEmbedOptions = {}): string {
  if (!html || html.length < 1) return html;

  let out = stripHtmlMarketingExecutors(html);
  out = out.replace(/<object\b[\s\S]*?<\/object>/gi, "");
  out = out.replace(/<embed\b[^>]*\/?>/gi, "");
  out = out.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi, "");
  out = out.replace(/<base\b[^>]*>/gi, "");

  try {
    const root = parse(out, { comment: true });
    root.querySelectorAll("script, object, embed, noscript").forEach((n) => n.remove());
    stripDangerousMetaAndBase(root);
    sanitizeLiteIframes(root);
    stripInlineEventHandlers(root);
    sanitizeMirrorUntrustedAnchors(root, { stripUnknownExternal: false });
    repairDeadLiteOfferCtas(root, (opts.trackHref || "").trim());
    if (opts.sourceUrl) absolutizeLiteVendorHrefs(root, opts.sourceUrl);
    collapseEmptyFlexSpacers(root);
    out = root.toString();
  } catch {
    /* regex fallback acima */
  }

  return stripHtmlMarketingExecutors(out);
}

/**
 * Snapshots isolados já publicados: repara CTAs mortos e políticas relativas
 * sem voltar a sanitizar o documento inteiro (o banner de cookies precisa do script).
 */
export function repairIsolatedPublishedHtml(
  html: string,
  opts: SanitizeMirrorEmbedOptions = {},
): string {
  if (!html || html.length < 1) return html;
  try {
    const root = parse(html, { comment: true });
    repairDeadLiteOfferCtas(root, (opts.trackHref || "").trim());
    if (opts.sourceUrl) absolutizeLiteVendorHrefs(root, opts.sourceUrl);
    collapseEmptyFlexSpacers(root);
    dropInvalidPreloads(root);
    return root.toString();
  } catch {
    return html;
  }
}

/** Mesma política na SPA pública (`/p/`) — manter alinhado com o lite. */
export const sanitizeMirrorEmbedForPublic = sanitizeMirrorEmbedForLiteHtml;