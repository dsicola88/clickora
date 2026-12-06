/**
 * Pacotes de lançamento EN (US / UK / AU) para o assistente de presell.
 * Alinham país do anúncio (consent), mercado comercial da oferta e disclosure —
 * sem alterar o hop `/track/r/` nem o HTML da Final URL.
 */

import type { OfferMarketCode } from "@/lib/offerMarket";
import type { ConsentMarketMode } from "@/lib/consentMarketPolicy";
import { resolveConsentMarketMode } from "@/lib/consentMarketPolicy";
import type { PresellLocaleKey } from "@/lib/presellUiStrings.types";

export type PresellEnMarketPackId = "US" | "UK" | "AU";

export type PresellEnMarketPack = {
  id: PresellEnMarketPackId;
  /** País ISO no anúncio / Consent Mode (`GB` para UK). */
  marketCountry: string;
  /** Mercado comercial da oferta (BuyGoods / redes). */
  offerMarket: OfferMarketCode;
  language: PresellLocaleKey;
  consentMode: ConsentMarketMode;
  /** Disclosure gravado em settings (FTC / ASA / ACCC — tom local). */
  disclosure: string;
  /** `html lang` esperado na página pública. */
  htmlLang: string;
};

export const PRESELL_EN_MARKET_PACKS: readonly PresellEnMarketPack[] = [
  {
    id: "US",
    marketCountry: "US",
    offerMarket: "US",
    language: "en",
    consentMode: "flexible",
    htmlLang: "en-US",
    disclosure:
      "Advertising Disclosure: This is an independent affiliate page. We may earn a commission if you buy through links on this page, at no extra cost to you. We are not the brand and do not process payment.",
  },
  {
    id: "UK",
    marketCountry: "GB",
    offerMarket: "UK",
    language: "en",
    consentMode: "strict",
    htmlLang: "en-GB",
    disclosure:
      "Ad disclosure: This is an independent affiliate page. If you buy via links on this page, we may earn a commission at no extra cost to you. We are not the brand and do not take payment.",
  },
  {
    id: "AU",
    marketCountry: "AU",
    offerMarket: "AU",
    language: "en",
    consentMode: "flexible",
    htmlLang: "en-AU",
    disclosure:
      "Advertising disclosure: This is an independent affiliate page. We may receive a commission if you purchase through links on this page (no extra cost to you). We are not the brand and do not process payment.",
  },
] as const;

export function getPresellEnMarketPack(id: string | null | undefined): PresellEnMarketPack | undefined {
  if (!id) return undefined;
  const key = id.trim().toUpperCase();
  return PRESELL_EN_MARKET_PACKS.find((p) => p.id === key);
}

/** Resolve o pacote a partir do país do anúncio (US / GB|UK / AU). */
export function resolvePresellEnMarketPackFromCountry(
  marketCountry: string | null | undefined,
): PresellEnMarketPack | undefined {
  const code = (marketCountry || "").trim().toUpperCase();
  if (code === "US") return getPresellEnMarketPack("US");
  if (code === "GB" || code === "UK") return getPresellEnMarketPack("UK");
  if (code === "AU") return getPresellEnMarketPack("AU");
  return undefined;
}

/** Disclosure local quando EN + mercado US/UK/AU; senão null (usar catálogo por idioma). */
export function affiliateDisclosureForEnMarket(
  language: string | null | undefined,
  marketCountry: string | null | undefined,
): string | null {
  const lang = (language || "").trim().toLowerCase();
  if (lang !== "en" && lang !== "en-us" && lang !== "en-gb" && lang !== "en-au" && lang !== "en-ca") {
    return null;
  }
  return resolvePresellEnMarketPackFromCountry(marketCountry)?.disclosure ?? null;
}

export function assertPackConsentMatchesPolicy(pack: PresellEnMarketPack): ConsentMarketMode {
  return resolveConsentMarketMode({ language: pack.language, marketCountry: pack.marketCountry });
}
