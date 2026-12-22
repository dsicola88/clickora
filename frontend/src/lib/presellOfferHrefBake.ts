import { CLICKORA_MIRROR_TRACK_MARKER } from "@/lib/presellMirrorMarkers";
import { isCommerceHashHref } from "@/lib/presellCommerceHash";

const COMMERCE_HOST_MARKERS = [
  "buygoods",
  "clickbank.net",
  "clickbank.com",
  "digistore",
  "checkout-ds24",
  "hotmart",
  "kiwify",
  "cartpanda",
  "mycartpanda",
  "paylix",
  "jvzoo",
  "warriorplus",
  "stripe.com",
  "paypal.com",
  "whop.com",
  "gumroad.com",
  "lemonsqueezy.com",
  "mwebinsight.com",
  "mwebdatawatch.com",
  "mwebkivo.com",
  "mwzenith",
  "maxweb",
  "knownwalk",
  "eflow.team",
  "bestbuyhere",
  "hop.clickbank",
  "monetizze",
  "braip",
  "eduzz",
  "smartadv",
  "adcombo",
  "everflow",
  "leadbit",
  "dr.cash",
  "drcash",
  "maxbounty",
];

const CTA_LABEL =
  /order\s*now|buy\s*now|add to cart|shop now|checkout|get started|get\s+[\w\s]{0,48}official|get\s+(?:[\w.'’-]+\s+){0,6}now\b|go directly|official site|official shop|official website|comprar agora|ver oferta|continuar|add to bag|claim\s+offer|secure\s+order|add\s+to\s+cart|starter package|best value|most popular|money[\s-]?back|get\s+your|try\s+now|try\s+it|risk[\s-]?free|rush\s+my\s+order|order\s+today|buy\s+today|learn more at|visit\s+(the\s+)?official|yes!?\s*i\s+want|i\s+want\s+\w+/i;

/** `btn` sozinho não casa `btn_package_*`; `button` sozinho não casa `header_button`. */
const BUTTONISH_CLASS =
  /\b(?:btn[\w-]*|[\w-]*button|cta[\w-]*|elementor-button|wp-block-button|shop-button|buy-button|offer-button|add-to-cart|anchor_to_product)\b/i;

function isDeadOfferHref(href: string): boolean {
  const h = (href || "").trim();
  return !h || /^(javascript|void|vbscript|data):/i.test(h);
}

const SOFT_NAV =
  /privacy|terms|cookie|contacto|contact|about|faq|login|signin|sign-in|account|policy|disclaimer|shipping|returns|refund|support|suporte|references|#(top|content|main|inicio|topo|footer|nav)\b/i;

/** Labels de rodapé/legal — nunca devem ir para `/track/r/` (mesmo se o import marcou o marcador). */
const SOFT_NAV_LABEL =
  /^(contact|contacto|terms(\s+of\s+(service|use))?|privacy(\s+policy)?|return(\s+policy)?|returns|refund(\s+policy)?|disclaimer|shipping(\s+policy)?|cookie(\s+policy)?|about(\s+us)?|faq|support|references)$/i;

const OPTOUT_TEXT_RE =
  /\b(unsubscribe|opt[\s-]?out|manage\s+(?:email\s+)?preferences|email\s+preferences|stop\s+receiving|remove\s+(?:me\s+)?from\s+(?:this\s+)?list|cancelar\s+subscri[cç][aã]o|descadastrar)\b/i;

const OPTOUT_URL_RE =
  /(?:\/o-[a-z0-9]{2,}-[a-z0-9]{2,}-[0-9a-f]{12,}(?:[/?#]|$)|(?:^|[/?&._-])(unsubscribe|opt[-_]?out|list[-_]?unsubscribe|email[-_]?preferences)(?:$|[/?=&#._-]))/i;

const OPEN_REDIRECT_PARAM_RE =
  /[?&](redirect|url|next|return|dest|destination|continue|redir|go|out)=https?:\/\//i;

function isOptOutOrUnsafeExternalAnchor(attrs: string, inner: string, affiliateHref: string): boolean {
  const href = htmlTagAttr(attrs, "href");
  const aria = htmlTagAttr(attrs, "aria-label");
  const title = htmlTagAttr(attrs, "title");
  const text = `${plainInnerText(inner)} ${aria} ${title}`.replace(/\s+/g, " ").trim();
  if (text && OPTOUT_TEXT_RE.test(text)) return true;
  if (href && OPTOUT_URL_RE.test(href)) return true;
  if (href && OPEN_REDIRECT_PARAM_RE.test(href) && !hrefLooksLikeOfferLink(href, affiliateHref)) {
    return true;
  }
  return false;
}

const CHECKOUT_PATH =
  /(\/secure\/checkout|\/checkout\.html|\/checkout\/|\/checkout\?|\/cart\/|\/cart\?|\/order\/|\/buy\b|\/purchase|\/pay\b|aff_id=|affiliate[_-]?id=|vendor[_-]?id=|cbfid=|cbexit|cbtimer|tid=|item[_-]?number=)/i;

function hostnameNoWww(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Privacidade, termos, contacto, FAQ… — o visitante deve vê-los, mas não passam por `/track/r/`.
 * Se contarem como «oferta sem rastreio», o espelho fiel fica eternamente em rascunho.
 */
export function isSoftNavOfferExemptHref(rawHref: string): boolean {
  const href = (rawHref || "").trim();
  if (!href) return false;
  if (/^(mailto|tel|javascript|data):/i.test(href)) return true;
  if (/\/cdn-cgi\//i.test(href)) return true;
  return SOFT_NAV.test(href);
}

/** Href de checkout / afiliado / CTA comercial — deve ir para `/track/r/`. */
export function hrefLooksLikeOfferLink(rawHref: string, affiliateHref = ""): boolean {
  const href = (rawHref || "").trim();
  if (!href || href === "#" || href.startsWith("#") || /^(mailto|tel|javascript|data):/i.test(href)) {
    return false;
  }
  if (href === CLICKORA_MIRROR_TRACK_MARKER) return true;
  /** Contacto / privacidade no mesmo host da oferta não é CTA de compra. */
  if (isSoftNavOfferExemptHref(href)) return false;
  try {
    const abs = new URL(href, "https://example.invalid/");
    if (abs.protocol !== "http:" && abs.protocol !== "https:") return false;
    const path = abs.pathname.toLowerCase();
    if (/\.(jpe?g|png|gif|webp|svg|ico|mp4|webm|pdf|zip|css|js|mjs|map|woff2?|ttf|otf|eot)(\?|$)/.test(path)) {
      return false;
    }
    const h = abs.hostname.replace(/^www\./, "").toLowerCase();
    if (COMMERCE_HOST_MARKERS.some((m) => h.includes(m))) return true;
    if (CHECKOUT_PATH.test(`${abs.pathname}${abs.search}`)) return true;
    const affHost = hostnameNoWww(affiliateHref);
    if (affHost && h === affHost) return true;
    return false;
  } catch {
    return false;
  }
}

/** Texto de CTA comercial (exposto para o interceptor de cliques). */
export function isCtaLabel(text: string): boolean {
  return CTA_LABEL.test(text.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function plainInnerText(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

export function isSoftNavLabel(text: string): boolean {
  return SOFT_NAV_LABEL.test(plainInnerText(text));
}

function isSoftNavHref(href: string): boolean {
  return isSoftNavOfferExemptHref(href);
}

/** Host da sales page no `<base href>` — CTAs nesse domínio (exceto soft-nav) vão para `/track/r/`. */
function extraOfferHostsFromMirror(html: string, affiliateHref: string): Set<string> {
  const hosts = new Set<string>();
  const aff = hostnameNoWww(affiliateHref);
  const base = html.match(/<base\b[^>]*\bhref\s*=\s*(["'])([^"']+)\1/i)?.[2];
  if (base) {
    try {
      const h = new URL(base, "https://example.invalid/").hostname.replace(/^www\./, "").toLowerCase();
      if (h && h.includes(".") && h !== aff) hosts.add(h);
    } catch {
      /* ignore */
    }
  }
  return hosts;
}

function hrefLooksLikeOfferLinkForMirror(
  href: string,
  affiliateHref: string,
  extraHosts: Set<string>,
): boolean {
  if (hrefLooksLikeOfferLink(href, affiliateHref)) return true;
  if (!href || isSoftNavOfferExemptHref(href)) return false;
  try {
    const abs = new URL(href, "https://example.invalid/");
    if (abs.protocol !== "http:" && abs.protocol !== "https:") return false;
    const h = abs.hostname.replace(/^www\./, "").toLowerCase();
    return Boolean(h && extraHosts.has(h));
  } catch {
    return false;
  }
}

function isTrackOrMarkerHref(href: string): boolean {
  const h = (href || "").trim();
  return (
    h === CLICKORA_MIRROR_TRACK_MARKER ||
    /\/track\/r\//i.test(h) ||
    /clickora\.invalid\/__TRACK/i.test(h)
  );
}

/** `<base href>` do merchant faz CTAs relativos e assets resolverem no lander — neutralizar. */
export function neutralizeMirrorBaseHref(html: string): string {
  return html.replace(/<base\b[^>]*>/gi, '<base href="./">');
}

/**
 * Acordeão / tab / dropdown (Bootstrap, FAQ): abrem painéis, nunca a oferta.
 * `accordion-button` casa com `\bbutton\b` — sem esta guarda cada pergunta do FAQ vira CTA.
 */
export function isDisclosureControlAttrs(attrs: string): boolean {
  if (/\bdata-(?:bs-)?toggle\s*=\s*["']?(?:collapse|tab|pill|dropdown)\b/i.test(attrs)) return true;
  const cls = attrs.match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i)?.[2] || "";
  return /\b(?:accordion(?:-[\w-]+)?|faq-(?:question|toggle|trigger)|dropdown-toggle|nav-tabs?)\b/i.test(cls);
}

function hasButtonishClass(attrs: string): boolean {
  const cls = attrs.match(/\bclass\s*=\s*(["'])([\s\S]*?)\1/i)?.[2] || "";
  return BUTTONISH_CLASS.test(cls);
}

function upsertAttr(attrs: string, name: string, value: string): string {
  const re = new RegExp(`\\s${name}\\s*=\\s*(["'])[\\s\\S]*?\\1`, "i");
  if (re.test(attrs)) return attrs.replace(re, ` ${name}="${value}"`);
  return `${attrs} ${name}="${value}"`;
}

/**
 * Reescreve âncoras/CTAs do HTML do espelho para o hoplink rastreado.
 * Cobre marcador, buygoods/digistore/checkout, CTAs com texto de compra
 * (mesmo com URL do produto) e âncoras com classe de botão.
 */
export function bakeHtmlOfferHrefs(code: string, trackHref: string, affiliateHref = ""): string {
  const track = trackHref.trim();
  if (!track || !code) return code;

  const extraHosts = extraOfferHostsFromMirror(code, affiliateHref);
  const offerHitOf = (href: string) => hrefLooksLikeOfferLinkForMirror(href, affiliateHref, extraHosts);

  let out = neutralizeMirrorBaseHref(code.split(CLICKORA_MIRROR_TRACK_MARKER).join(track));

  // Remove chrome PT acidental no topo (skip-links / “voltar ao topo”) em páginas EN.
  out = out.replace(
    /<a\b[^>]*>\s*(?:Topo da p[aá]gina|Voltar ao topo|Pular para o conte[uú]do|Ir para o conte[uú]do|Skip to (?:content|main))\s*<\/a>/gi,
    "",
  );

  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
    if (isOptOutOrUnsafeExternalAnchor(attrs, inner, affiliateHref)) return "";
    const hrefMatch = attrs.match(/\bhref\s*=\s*(["'])([\s\S]*?)\1/i);
    const href = (hrefMatch?.[2] || "").trim();
    const labelHit = isCtaLabel(inner);
    const softLabel = isSoftNavLabel(inner);
    const deadHref = isDeadOfferHref(href);
    const offerHit = offerHitOf(href);
    const hashOrder = isCommerceHashHref(href);
    const buttonish = hasButtonishClass(attrs);
    /** `javascript:void(0)` / href vazio não são navegação suave: o sanitizer apaga-os e o CTA fica morto. */
    const soft = !deadHref && isSoftNavHref(href);
    if (innerLooksLikeNetworkBadge(inner) && !labelHit) return "";

    /** FAQ/acordeão nunca é CTA (mesmo que a pergunta mencione "money back"). */
    if (isDisclosureControlAttrs(attrs) && !offerHit && !hashOrder) return full;

    /** Contact / Privacy / Terms nunca abrem a oferta — mesmo com marcador errado no import. */
    if (softLabel && !labelHit) {
      /**
       * Política real do vendedor (URL absoluta com privacy/terms/…): manter e abrir em novo separador.
       * Sem isto, quando o hoplink e as políticas partilham domínio (ex.: Tonic) os links ficavam `#` (mortos).
       */
      if (/^https?:\/\//i.test(href) && !isTrackOrMarkerHref(href) && !hashOrder && SOFT_NAV.test(href)) {
        const next = upsertAttr(upsertAttr(attrs, "target", "_blank"), "rel", "noopener noreferrer");
        return `<a${next}>${inner}</a>`;
      }
      if (isTrackOrMarkerHref(href) || offerHit || hashOrder) {
        let next = upsertAttr(attrs, "href", "#");
        next = next.replace(/\sdata-clickora-offer\s*=\s*(["'])[\s\S]*?\1/gi, "");
        next = next.replace(/\starget\s*=\s*(["'])[\s\S]*?\1/gi, "");
        return `<a${next}>${inner}</a>`;
      }
      /** Políticas do vendedor abrem noutro separador: o visitante não perde a presell. */
      if (/^https?:\/\//i.test(href)) {
        const next = upsertAttr(upsertAttr(attrs, "target", "_blank"), "rel", "noopener noreferrer");
        return `<a${next}>${inner}</a>`;
      }
      return full;
    }

    // Soft-nav (privacy, #top…) só se não for CTA/comercial.
    if (soft && !labelHit && !offerHit && !hashOrder) return full;
    // #order-now / CTAs comerciais / botões — hoplink rastreado na janela principal.
    if (!hashOrder && !offerHit && !labelHit && !(buttonish && !soft)) return full;

    let next = upsertAttr(attrs, "href", track);
    next = upsertAttr(next, "data-clickora-offer", "1");
    /** `_top`: navegação nativa sai do sandbox do iframe sem depender só do JS. */
    next = upsertAttr(next, "target", "_top");
    next = upsertAttr(next, "rel", "noopener noreferrer");
    return `<a${next}>${inner}</a>`;
  });

  // formaction / action em forms de checkout
  out = out.replace(/\b(formaction|action)\s*=\s*(["'])([^"']+)\2/gi, (full, attr, q, href) => {
    if (!offerHitOf(href)) return full;
    return `${attr}=${q}${track}${q}`;
  });
  /** Forms cujo `action` aponta ao hop rastreado submetem na janela principal (sem JS no iframe). */
  out = out.replace(/<form\b([^>]*)>/gi, (full, attrs: string) => {
    if (htmlTagAttr(attrs, "action") !== track) return full;
    return `<form${upsertAttr(attrs, "target", "_top")}>`;
  });

  /** Segunda passagem: ofertas cruas que escaparam (classe/atributos atípicos no espelho). */
  out = out.replace(/<a\b([^>]*)\bhref\s*=\s*(["'])([\s\S]*?)\2/gi, (full, attrs: string, _q: string, href: string) => {
    const h = (href || "").trim();
    if (!h || isTrackOrMarkerHref(h) || isSoftNavHref(h)) return full;
    if (!offerHitOf(h)) return full;
    const innerMatch = full.match(/>([\s\S]*?)<\/a>/i);
    const inner = innerMatch?.[1] || "";
    if (isSoftNavLabel(inner) && !isCtaLabel(inner)) return full;
    let next = upsertAttr(attrs, "href", track);
    next = upsertAttr(next, "data-clickora-offer", "1");
    next = upsertAttr(next, "target", "_top");
    next = upsertAttr(next, "rel", "noopener noreferrer");
    return `<a${next}>${inner}</a>`;
  });

  // `<button>` de compra (ex. Get Started / anchor_to_product) — âncora com hoplink rastreado.
  out = out.replace(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi, (full, attrs: string, inner: string) => {
    const type = (htmlTagAttr(attrs, "type") || "submit").toLowerCase();
    if (type === "reset") return full;
    if (isSoftNavLabel(inner)) return full;
    if (isDisclosureControlAttrs(attrs)) return full;
    const labelHit = isCtaLabel(inner);
    const buttonish = hasButtonishClass(attrs) || /\bdata-eltype\s*=\s*(["'])button\1/i.test(attrs);
    if (!labelHit && !buttonish) return full;
    let next = ` ${attrs}`.replace(/\s+type\s*=\s*(["'])[\s\S]*?\1/i, "");
    next = upsertAttr(next, "href", track);
    next = upsertAttr(next, "data-clickora-offer", "1");
    next = upsertAttr(next, "target", "_top");
    next = upsertAttr(next, "rel", "noopener noreferrer");
    return `<a${next}>${inner}</a>`;
  });

  // Remove <li> vazios criados após remoção de opt-out / skip-links.
  out = out.replace(/<li\b[^>]*>\s*<\/li>/gi, "");

  return stripNetworkFooterChrome(out);
}

const NETWORK_FOOTER_BRAND =
  /buygoods|clickbank|digistore|hotmart|jvzoo|warriorplus|cartpanda|paylix|bestbuyhere/i;

function htmlTagAttr(attrs: string, name: string): string {
  const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return (m?.[1] || m?.[2] || m?.[3] || "").trim();
}

function innerLooksLikeNetworkBadge(html: string): boolean {
  const t = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return NETWORK_FOOTER_BRAND.test(t) && t.length < 48;
}

/** Tira o logo “powered by buygoods” do rodapé; não mexe em CTAs já rastreados. */
function stripNetworkFooterChrome(html: string): string {
  let out = html.replace(/<img\b[^>]*>/gi, (full) => {
    if (NETWORK_FOOTER_BRAND.test(full)) return "";
    return full;
  });
  out = out.replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (full, attrs: string, inner: string) => {
    const text = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!text && /\bdata-clickora-offer\s*=/i.test(attrs) && !/\/track\/r\//i.test(attrs)) {
      return "";
    }
    if (innerLooksLikeNetworkBadge(inner) || NETWORK_FOOTER_BRAND.test(htmlTagAttr(attrs, "href"))) {
      if (isCtaLabel(inner)) return full;
      return "";
    }
    return full;
  });
  return out;
}
