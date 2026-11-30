import { parseUserAgent } from "../parseUserAgent";

/** Famílias de SO aceites nas regras de rota (valores estáveis; não expõem a versão). */
export const ROUTING_OS_VALUES = ["android", "ios", "windows", "macos", "linux", "chromeos", "other"] as const;
export type RoutingOs = (typeof ROUTING_OS_VALUES)[number];

/** Famílias de browser aceites nas regras de rota. Samsung Internet é detetado como Chrome. */
export const ROUTING_BROWSER_VALUES = ["chrome", "safari", "firefox", "edge", "opera", "other"] as const;
export type RoutingBrowser = (typeof ROUTING_BROWSER_VALUES)[number];

export type RoutingVisitorContext = {
  /** `null` = User-Agent ausente (não há como classificar). */
  os: RoutingOs | null;
  browser: RoutingBrowser | null;
  /** Idioma primário do Accept-Language (ISO 639-1, minúsculas). `null` = cabeçalho ausente/ilegível. */
  language: string | null;
};

const OS_BY_LABEL: Record<string, RoutingOs> = {
  Android: "android",
  iOS: "ios",
  iPadOS: "ios",
  "Mac OS X": "macos",
  Windows: "windows",
  Linux: "linux",
  "Chrome OS": "chromeos",
};

const BROWSER_BY_LABEL: Record<string, RoutingBrowser> = {
  Chrome: "chrome",
  Safari: "safari",
  Firefox: "firefox",
  Edge: "edge",
  Opera: "opera",
};

export function routingOsFromUserAgent(userAgent: string | null | undefined): RoutingOs | null {
  const ua = (userAgent || "").trim();
  if (!ua) return null;
  const label = parseUserAgent(ua).os;
  return (label && OS_BY_LABEL[label]) || "other";
}

export function routingBrowserFromUserAgent(userAgent: string | null | undefined): RoutingBrowser | null {
  const ua = (userAgent || "").trim();
  if (!ua) return null;
  const label = parseUserAgent(ua).browser;
  return (label && BROWSER_BY_LABEL[label]) || "other";
}

/**
 * Idioma primário do Accept-Language: a etiqueta de maior q (empate → a primeira).
 * Ignora `*` e valores inválidos. Ex.: `pt-BR,pt;q=0.9,en;q=0.8` → `pt`.
 */
export function primaryLanguageFromAcceptLanguage(raw: string | string[] | undefined | null): string | null {
  const header = Array.isArray(raw) ? raw.join(",") : raw || "";
  let best: { lang: string; q: number } | null = null;
  for (const part of header.split(",")) {
    const [tagRaw, ...params] = part.trim().split(";");
    const tag = (tagRaw || "").trim();
    const primary = tag.split("-")[0]?.toLowerCase() || "";
    if (!/^[a-z]{2}$/.test(primary)) continue;
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(p);
      if (m) {
        const n = Number(m[1]);
        q = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 1;
      }
    }
    if (q <= 0) continue;
    if (!best || q > best.q) best = { lang: primary, q };
  }
  return best?.lang ?? null;
}

export function routingVisitorContext(
  userAgent: string | null | undefined,
  acceptLanguage: string | string[] | undefined | null,
): RoutingVisitorContext {
  return {
    os: routingOsFromUserAgent(userAgent),
    browser: routingBrowserFromUserAgent(userAgent),
    language: primaryLanguageFromAcceptLanguage(acceptLanguage),
  };
}
