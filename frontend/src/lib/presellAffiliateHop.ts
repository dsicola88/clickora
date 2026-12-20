/**
 * Hoplinks de tracking (Knownwalk / MaxWeb / BuyGoods).
 * Espelha `backend/src/lib/presellAffiliateHop.ts` para o wizard mostrar o aviso certo.
 */

const AFFILIATE_HOP_ONLY_HOSTS = ["knownwalk.com", "trk.knownwalk.com"] as const;

/** Path Everflow clássico: /2MSQQZ2M/22JQ9DB7/ */
const EVERFLOW_STYLE_HOP_PATH = /^\/[A-Za-z0-9]{4,32}\/[A-Za-z0-9]{4,32}\/?$/;

/** MaxWeb / BuyGoods: /12679/3986/46/ — não é a sales page. */
const NUMERIC_AFFILIATE_HOP_PATH = /^\/\d{2,8}(?:\/\d{1,8}){1,4}\/?$/;

function hostnameNoWww(url: string): string {
  try {
    return new URL(url.trim()).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function isAffiliateHopOnlyHost(hostname: string): boolean {
  const h = hostname.replace(/^www\./i, "").toLowerCase();
  if (!h) return false;
  return AFFILIATE_HOP_ONLY_HOSTS.some((m) => h === m || h.endsWith(`.${m}`));
}

function isMaxWebOrBuyGoodsHopHost(host: string): boolean {
  if (host === "maxweb.com" || host.endsWith(".maxweb.com")) return true;
  if (/^m\d+w\.com$/.test(host) || host.startsWith("mweb")) return true;
  if (host === "mwzenith.com" || host.endsWith(".mwzenith.com")) return true;
  if (host === "buygoods.com" || host.endsWith(".buygoods.com")) return true;
  return false;
}

export function looksLikeAffiliateHopOnlyUrl(url: string): boolean {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    if (isAffiliateHopOnlyHost(host)) return true;
    if (EVERFLOW_STYLE_HOP_PATH.test(u.pathname) && /knownwalk|everflow|eflow/i.test(host)) {
      return true;
    }
    if (isMaxWebOrBuyGoodsHopHost(host) && NUMERIC_AFFILIATE_HOP_PATH.test(u.pathname)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Remove IDs de sessão do hop; mantém aff_id e a sales page pública. */
export function cleanImportedSalesPageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const u = new URL(trimmed);
    const drop: string[] = [];
    u.searchParams.forEach((value, key) => {
      const k = key.toLowerCase();
      const v = value.toLowerCase();
      if (
        /sessid|session_?id|click_?id|transaction_id|hop_?id|everflow/.test(k) ||
        /sessid/.test(v)
      ) {
        drop.push(key);
      }
    });
    for (const key of drop) u.searchParams.delete(key);
    return u.toString();
  } catch {
    return trimmed;
  }
}

export function hostnameFromOfferUrl(url: string): string {
  return hostnameNoWww(url);
}
