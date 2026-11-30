/**
 * Mercado comercial da oferta (US, CA, AU, UK).
 * Independente das regras de consentimento/privacidade (`consentMarketPolicy.ts`).
 */
export const OFFER_MARKETS = ["US", "CA", "AU", "UK"] as const;
export type OfferMarketCode = (typeof OFFER_MARKETS)[number];

export const OFFER_MARKET_OPTIONS: ReadonlyArray<{
  code: OfferMarketCode;
  label: string;
}> = [
  { code: "US", label: "United States (US)" },
  { code: "CA", label: "Canada (CA)" },
  { code: "AU", label: "Australia (AU)" },
  { code: "UK", label: "United Kingdom (UK)" },
];

export function normalizeOfferMarket(raw: unknown): OfferMarketCode | undefined {
  if (typeof raw !== "string") return undefined;
  const code = raw.trim().toUpperCase();
  if (code === "GB") return "UK";
  if ((OFFER_MARKETS as readonly string[]).includes(code)) {
    return code as OfferMarketCode;
  }
  return undefined;
}

export function readOfferMarketFromContent(
  content?: Record<string, unknown> | null,
): OfferMarketCode | undefined {
  if (!content || typeof content !== "object" || Array.isArray(content)) return undefined;
  return normalizeOfferMarket(content.offerMarket) ?? normalizeOfferMarket(content.offer_market);
}
