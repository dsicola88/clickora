/**
 * Mercado comercial da oferta (US, CA, AU, UK).
 * Independente das regras de consentimento/privacidade (consentMarketPolicy no frontend).
 */
export const OFFER_MARKETS = ["US", "CA", "AU", "UK"] as const;
export type OfferMarketCode = (typeof OFFER_MARKETS)[number];

export function normalizeOfferMarket(raw: unknown): OfferMarketCode | undefined {
  if (typeof raw !== "string") return undefined;
  const code = raw.trim().toUpperCase();
  if (code === "GB") return "UK";
  if ((OFFER_MARKETS as readonly string[]).includes(code)) {
    return code as OfferMarketCode;
  }
  return undefined;
}

export function readOfferMarketFromContent(content: unknown): OfferMarketCode | undefined {
  if (!content || typeof content !== "object" || Array.isArray(content)) return undefined;
  const rec = content as Record<string, unknown>;
  return normalizeOfferMarket(rec.offerMarket) ?? normalizeOfferMarket(rec.offer_market);
}

/** Um só campo canónico. Valor inválido não fica a esconder `offer_market`. */
export function applyOfferMarketToContent(content: Record<string, unknown>): OfferMarketCode | undefined {
  const normalized = normalizeOfferMarket(content.offerMarket) ?? normalizeOfferMarket(content.offer_market);
  delete content.offer_market;
  if (normalized) content.offerMarket = normalized;
  else delete content.offerMarket;
  return normalized;
}

export const OFFER_MARKET_META: Record<
  OfferMarketCode,
  { countryName: string; currencyCode: string; deliveryLabel: string }
> = {
  US: { countryName: "United States", currencyCode: "USD", deliveryLabel: "US shipping & returns" },
  CA: { countryName: "Canada", currencyCode: "CAD", deliveryLabel: "Canadian shipping & duties" },
  AU: { countryName: "Australia", currencyCode: "AUD", deliveryLabel: "Australian delivery & returns" },
  UK: { countryName: "United Kingdom", currencyCode: "GBP", deliveryLabel: "UK delivery & returns" },
};
