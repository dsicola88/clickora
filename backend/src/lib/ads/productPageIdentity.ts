import { canonicalProductName } from "./adText";
import { htmlToPlainText } from "./productPageFacts";

const TITLE_RE = /<title[^>]*>([\s\S]*?)<\/title>/i;
const OG_RE = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i;
const OG_RE_REV = /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i;
const OG_SITE_RE = /<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i;
const OG_SITE_RE_REV = /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i;
const DESC_RE = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i;
const DESC_RE_REV = /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i;
const H1_RE = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i;

const TITLE_JUNK =
  /\b(official\s+site|buy\s+now|order\s+now|special\s+offer|limited\s+time|discount|free\s+shipping|homepage|home\s+page|welcome|review\s+page|consumer\s+reports?|complaints?|pros\s+and\s+cons|updated:?\s*\d{4}|bg\s*-?\s*white|white\s+label)\b/gi;

const SEGMENT_SPLIT = /\s*[|–—]\s*|\s+-\s+/;

/** Títulos internos de funil (ex.: "PV V2") — não são o nome comercial. */
const INTERNAL_PAGE_CODE_RE = /^(?:[a-z]{1,5}\s*v?\d{1,3}|v\d{1,3}|page\s*\d+|test(?:ing)?|untitled|new\s+page)$/i;

const BRAND_STOP = new Set([
  "the", "and", "for", "you", "your", "this", "that", "with", "from", "review", "reviews", "official",
  "website", "page", "order", "today", "free", "shipping", "money", "back", "guarantee", "formula",
  "natural", "support", "health", "what", "does", "really", "deliver", "results", "analysis", "truth",
  "updated", "worth", "still", "keep", "reading", "informed", "decision", "before", "purchasing",
  "white", "black", "clickbank", "buygoods", "digistore", "most", "popular", "total", "save",
  "ready", "here", "now", "best", "safe", "only", "just", "get", "buy", "try", "shop", "cart",
  "bonus", "offer", "special", "limited", "hours", "days", "weeks", "month", "years", "click",
  "button", "image", "frame", "section", "container", "widget", "strong", "span", "html", "http",
  "https", "www", "com", "pdf", "faq", "usda", "gmp", "ssl", "fda", "html", "json", "null",
]);

function normalizeKey(s: string): string {
  return canonicalProductName(s)
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(s: string): string[] {
  return normalizeKey(s)
    .split(" ")
    .filter((t) => t.length >= 2);
}

/** Sobrepõe tokens significativos (>=3 chars) entre nome do formulário e candidato da página. */
export function productAlignmentScore(userProduct: string, candidate: string): number {
  const a = tokens(userProduct);
  const b = tokens(candidate);
  if (!a.length || !b.length) return 0;
  const setB = new Set(b);
  let hit = 0;
  for (const t of a) {
    if (t.length >= 3 && setB.has(t)) hit += 1;
  }
  const denom = Math.max(a.filter((t) => t.length >= 3).length, 1);
  const overlap = hit / denom;
  const na = normalizeKey(userProduct);
  const nb = normalizeKey(candidate);
  if (na && nb && (na === nb || na.includes(nb) || nb.includes(na))) return Math.max(overlap, 0.95);
  const compactA = na.replace(/\s/g, "");
  const compactB = nb.replace(/\s/g, "");
  if (compactA.length >= 4 && compactB.length >= 4 && (compactA.includes(compactB) || compactB.includes(compactA))) {
    return Math.max(overlap, 0.88);
  }
  return overlap;
}

/** Códigos de funil / variante (PV V2, V2, Page 3) — não usar como marca. */
export function looksLikeInternalPageCode(value: string): boolean {
  const t = value.replace(/\s+/g, " ").trim();
  if (!t || t.length > 18) return false;
  if (/^pv\b/i.test(t)) return true;
  return INTERNAL_PAGE_CODE_RE.test(t) || /^[A-Za-z]{1,6}(?:\s+[A-Za-z]?\d+|\s*v\d+)$/i.test(t);
}

export function deriveProductNameFromPageTitle(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim();
  if (!t) return "";
  const parts = t.split(SEGMENT_SPLIT).map((p) => p.trim()).filter(Boolean);
  const scored = (parts.length ? parts : [t]).map((part) => {
    let s = part.replace(TITLE_JUNK, " ").replace(/\s+/g, " ").trim();
    s = s.replace(/^\d+\.\s*/, "").trim();
    return s;
  });
  scored.sort((x, y) => {
    const xCode = looksLikeInternalPageCode(x) ? 1 : 0;
    const yCode = looksLikeInternalPageCode(y) ? 1 : 0;
    if (xCode !== yCode) return xCode - yCode;
    const tx = tokens(x).length;
    const ty = tokens(y).length;
    if (tx !== ty) return ty - tx;
    return y.length - x.length;
  });
  const best = scored.find((s) => s && !looksLikeInternalPageCode(s)) ?? scored[0] ?? t;
  if (looksLikeInternalPageCode(best)) return "";
  return canonicalProductName(best).slice(0, 200);
}

export function parsePageHeadIdentity(html: string): {
  pageTitle: string | null;
  ogTitle: string | null;
  ogSiteName: string | null;
  metaDescription: string | null;
  h1: string | null;
} {
  const og = html.match(OG_RE)?.[1] || html.match(OG_RE_REV)?.[1];
  const site = html.match(OG_SITE_RE)?.[1] || html.match(OG_SITE_RE_REV)?.[1];
  const desc = html.match(DESC_RE)?.[1] || html.match(DESC_RE_REV)?.[1];
  const titleRaw = html.match(TITLE_RE)?.[1];
  const h1Raw = html.match(H1_RE)?.[1];
  const clean = (s: string | undefined) => {
    if (!s) return null;
    const t = htmlToPlainText(s).replace(/\s+/g, " ").trim();
    return t.length >= 2 ? t.slice(0, 240) : null;
  };
  return {
    pageTitle: clean(titleRaw ?? undefined),
    ogTitle: clean(og ?? undefined),
    ogSiteName: clean(site ?? undefined),
    metaDescription: clean(desc ?? undefined),
    h1: clean(h1Raw ?? undefined),
  };
}

/** Marca dominante no HTML (VISIVRA em reviews cujo title é "PV V2"). */
export function extractDominantBrandFromHtml(html: string): string | null {
  const text = htmlToPlainText(html).slice(0, 80_000);
  const counts = new Map<string, { count: number; sample: string }>();

  const bump = (raw: string, weight = 1) => {
    const cleaned = raw.replace(/[™®©]/g, "").trim();
    if (cleaned.length < 4 || cleaned.length > 28) return;
    if (looksLikeInternalPageCode(cleaned)) return;
    // Marcas de suplemento/oferta costumam ser 1 palavra capitalizada (Visivra) ou Title Case curto.
    if (/\s/.test(cleaned) && cleaned.split(/\s+/).length > 3) return;
    const key = normalizeKey(cleaned).replace(/\s/g, "");
    if (key.length < 4 || BRAND_STOP.has(key)) return;
    if (/^\d+$/.test(key)) return;
    // Evitar inglês comum em MAIÚSCULAS (READY, FREE…).
    if (/^[a-z]+$/.test(key) && BRAND_STOP.has(key)) return;
    const sample =
      /^[A-Z0-9]+$/.test(cleaned) && cleaned.length >= 4
        ? cleaned.charAt(0) + cleaned.slice(1).toLowerCase()
        : canonicalProductName(cleaned);
    const prev = counts.get(key);
    if (prev) prev.count += weight;
    else counts.set(key, { count: weight, sample });
  };

  for (const m of text.matchAll(/\b(?:what\s+is|buy|order|try|get)\s+([A-Z][A-Za-z0-9]{3,24})\b/gi)) {
    bump(m[1] ?? "", 4);
  }
  for (const m of text.matchAll(/\b([A-Z]{5,20})\b/g)) {
    bump(m[1] ?? "", 1);
  }
  for (const m of html.matchAll(/<strong[^>]*>\s*([A-Za-z][A-Za-z0-9]{3,24})\s*<\/strong>/gi)) {
    bump(m[1] ?? "", 3);
  }
  for (const m of text.matchAll(/\b([A-Z][A-Za-z0-9]{3,24})\s+Reviews?\b/gi)) {
    bump(m[1] ?? "", 5);
  }

  let best: { count: number; sample: string } | null = null;
  for (const entry of counts.values()) {
    if (!best || entry.count > best.count) best = entry;
  }
  if (!best || best.count < 6) return null;
  return best.sample.slice(0, 200);
}

function rankCandidates(html: string, head: ReturnType<typeof parsePageHeadIdentity>): string[] {
  const brand = extractDominantBrandFromHtml(html);
  const siteBrand = head.ogSiteName ? deriveProductNameFromPageTitle(head.ogSiteName) : "";
  const fromDesc = (() => {
    const d = head.metaDescription || "";
    const m = d.match(/\b(?:does|is|what\s+is|buy|try)\s+([A-Z][A-Za-z0-9]{3,24})\b/i);
    return m?.[1] ? canonicalProductName(m[1]) : "";
  })();

  const titleLooksInternal =
    looksLikeInternalPageCode(head.pageTitle || "") || looksLikeInternalPageCode(head.ogTitle || "");

  const headFirst = [head.h1, head.ogTitle, head.pageTitle]
    .map((value) => (value ? deriveProductNameFromPageTitle(value) : ""))
    .filter((value) => value && !looksLikeInternalPageCode(value));

  const raw = titleLooksInternal
    ? [brand, siteBrand, fromDesc, ...headFirst]
    : [...headFirst, siteBrand, fromDesc, brand];

  const derived = (raw.filter(Boolean) as string[])
    .map((value) => canonicalProductName(value).slice(0, 200))
    .filter((value) => value && !looksLikeInternalPageCode(value));

  const unique: string[] = [];
  for (const d of derived) {
    const k = normalizeKey(d);
    if (!k || unique.some((u) => normalizeKey(u) === k)) continue;
    unique.push(d);
  }
  return unique;
}

export type ProductNameSource = "form" | "page" | "auto" | "merged";

export type ProductIdentityResult = {
  effectiveProduct: string;
  suggestedFromPage: string | null;
  pageTitle: string | null;
  pageH1: string | null;
  aligned: boolean;
  alignmentScore: number;
  source: ProductNameSource;
};

/**
 * Escolhe o nome que alinha keywords, factos da página e RSA.
 * `auto`: usa a página quando o match é fraco ou o formulário está vazio; mantém o formulário quando já coincide.
 */
export function resolveCampaignProductName(input: {
  userProduct: string;
  html: string;
  productNameSource?: ProductNameSource;
}): ProductIdentityResult {
  const user = canonicalProductName(input.userProduct.trim());
  const head = parsePageHeadIdentity(input.html);
  const candidates = rankCandidates(input.html, head);
  const suggested = candidates[0] ?? null;
  const mode = input.productNameSource ?? "auto";

  if (!suggested) {
    return {
      effectiveProduct: user || input.userProduct.trim(),
      suggestedFromPage: null,
      pageTitle: head.pageTitle,
      pageH1: head.h1,
      aligned: true,
      alignmentScore: 1,
      source: "form",
    };
  }

  const score = user ? productAlignmentScore(user, suggested) : 0;
  const aligned = score >= 0.82;

  if (mode === "page") {
    return {
      effectiveProduct: suggested,
      suggestedFromPage: suggested,
      pageTitle: head.pageTitle,
      pageH1: head.h1,
      aligned: user ? aligned : true,
      alignmentScore: score,
      source: "page",
    };
  }

  if (mode === "form") {
    return {
      effectiveProduct: user || suggested,
      suggestedFromPage: suggested,
      pageTitle: head.pageTitle,
      pageH1: head.h1,
      aligned,
      alignmentScore: score,
      source: "form",
    };
  }

  // auto
  if (!user || user.length < 2) {
    return {
      effectiveProduct: suggested,
      suggestedFromPage: suggested,
      pageTitle: head.pageTitle,
      pageH1: head.h1,
      aligned: true,
      alignmentScore: 1,
      source: "page",
    };
  }

  if (aligned) {
    const effective = adDisplayNamePick(user, suggested);
    return {
      effectiveProduct: effective,
      suggestedFromPage: suggested,
      pageTitle: head.pageTitle,
      pageH1: head.h1,
      aligned: true,
      alignmentScore: score,
      source: score >= 0.95 ? "form" : "merged",
    };
  }

  if (score < 0.45) {
    return {
      effectiveProduct: suggested,
      suggestedFromPage: suggested,
      pageTitle: head.pageTitle,
      pageH1: head.h1,
      aligned: false,
      alignmentScore: score,
      source: "page",
    };
  }

  return {
    effectiveProduct: user,
    suggestedFromPage: suggested,
    pageTitle: head.pageTitle,
    pageH1: head.h1,
    aligned: false,
    alignmentScore: score,
    source: "form",
  };
}

/** Prefer the candidate that matches page branding when scores tie. */
function adDisplayNamePick(user: string, suggested: string): string {
  const u = canonicalProductName(user);
  const s = canonicalProductName(suggested);
  if (u.toLowerCase() === s.toLowerCase()) return u;
  if (s.length > u.length && productAlignmentScore(u, s) >= 0.82) return s;
  return u;
}
