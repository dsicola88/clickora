/**
 * Pacotes de lançamento Western (US / UK / AU / CA / DE / CH / NL) para o assistente.
 * Alinham país do anúncio (consent), mercado comercial da oferta, disclosure e pele sugerida —
 * sem alterar o hop `/track/r/` nem o HTML da Final URL.
 * Objectivo: cada mercado empurra um caminho profissional diferente (evitar monocultura).
 */

import type { OfferMarketCode } from "@/lib/offerMarket";
import type { ConsentMarketMode } from "@/lib/consentMarketPolicy";
import { resolveConsentMarketMode } from "@/lib/consentMarketPolicy";
import type { PresellLocaleKey } from "@/lib/presellUiStrings.types";
import type { PresellPageStyleId } from "@/lib/presellPageStyles";
import type { PresellImportPresentation } from "@/lib/presellImportPresentation";

export type PresellEnMarketPackId = "US" | "UK" | "AU" | "CA" | "DE" | "CH" | "NL";

export type PresellEnMarketPack = {
  id: PresellEnMarketPackId;
  /** País ISO no anúncio / Consent Mode (`GB` para UK). */
  marketCountry: string;
  /** Mercado comercial da oferta (BuyGoods / redes). EU → UK como lane comercial. */
  offerMarket: OfferMarketCode;
  language: PresellLocaleKey;
  consentMode: ConsentMarketMode;
  /** Disclosure gravado em settings (FTC / ASA / ACCC / EU — tom local). */
  disclosure: string;
  /** `html lang` esperado na página pública. */
  htmlLang: string;
  /** Pele sugerida no wizard (media buyer pode mudar). */
  suggestedPageStyle: PresellPageStyleId;
  /** Apresentação white sugerida. */
  suggestedImportPresentation: PresellImportPresentation;
};

export const PRESELL_EN_MARKET_PACKS: readonly PresellEnMarketPack[] = [
  {
    id: "US",
    marketCountry: "US",
    offerMarket: "US",
    language: "en",
    consentMode: "flexible",
    htmlLang: "en-US",
    suggestedPageStyle: "reviewScorecard",
    suggestedImportPresentation: "firstFold",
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
    suggestedPageStyle: "legalMinimal",
    suggestedImportPresentation: "essentials",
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
    suggestedPageStyle: "foldTall",
    suggestedImportPresentation: "firstFold",
    disclosure:
      "Advertising disclosure: This is an independent affiliate page. We may receive a commission if you purchase through links on this page (no extra cost to you). We are not the brand and do not process payment.",
  },
  {
    id: "CA",
    marketCountry: "CA",
    offerMarket: "CA",
    language: "en",
    consentMode: "flexible",
    htmlLang: "en-CA",
    suggestedPageStyle: "softTrust",
    suggestedImportPresentation: "essentials",
    disclosure:
      "Advertising disclosure: This is an independent affiliate page. We may earn a commission if you buy through links on this page, at no extra cost to you. We are not the brand and do not process payment.",
  },
  {
    id: "DE",
    marketCountry: "DE",
    offerMarket: "UK",
    language: "de",
    consentMode: "strict",
    htmlLang: "de-DE",
    suggestedPageStyle: "swissClean",
    suggestedImportPresentation: "essentials",
    disclosure:
      "Werbehinweis: Dies ist eine unabhängige Affiliate-Seite. Wenn Sie über Links auf dieser Seite kaufen, erhalten wir möglicherweise eine Provision — ohne Mehrkosten für Sie. Wir sind nicht die Marke und wickeln keine Zahlung ab.",
  },
  {
    id: "CH",
    marketCountry: "CH",
    offerMarket: "UK",
    language: "de",
    consentMode: "strict",
    htmlLang: "de-CH",
    suggestedPageStyle: "legalMinimal",
    suggestedImportPresentation: "essentials",
    disclosure:
      "Werbehinweis: Dies ist eine unabhängige Affiliate-Seite. Wenn Sie über Links auf dieser Seite kaufen, erhalten wir möglicherweise eine Provision — ohne Mehrkosten für Sie. Wir sind nicht die Marke und wickeln keine Zahlung ab.",
  },
  {
    id: "NL",
    marketCountry: "NL",
    offerMarket: "UK",
    language: "en",
    consentMode: "strict",
    htmlLang: "en-NL",
    suggestedPageStyle: "nordicMist",
    suggestedImportPresentation: "firstFold",
    disclosure:
      "Advertising disclosure: This is an independent affiliate page. We may earn a commission if you buy through links on this page, at no extra cost to you. We are not the brand and do not process payment. Subject to applicable EU consumer rules.",
  },
] as const;

export function getPresellEnMarketPack(id: string | null | undefined): PresellEnMarketPack | undefined {
  if (!id) return undefined;
  const key = id.trim().toUpperCase();
  return PRESELL_EN_MARKET_PACKS.find((p) => p.id === key);
}

/** Resolve o pacote a partir do país do anúncio. */
export function resolvePresellEnMarketPackFromCountry(
  marketCountry: string | null | undefined,
): PresellEnMarketPack | undefined {
  const code = (marketCountry || "").trim().toUpperCase();
  if (code === "US") return getPresellEnMarketPack("US");
  if (code === "GB" || code === "UK") return getPresellEnMarketPack("UK");
  if (code === "AU") return getPresellEnMarketPack("AU");
  if (code === "CA") return getPresellEnMarketPack("CA");
  if (code === "DE") return getPresellEnMarketPack("DE");
  if (code === "CH") return getPresellEnMarketPack("CH");
  if (code === "NL") return getPresellEnMarketPack("NL");
  return undefined;
}

/** Disclosure local quando página EN + pack conhecido; senão null. */
export function affiliateDisclosureForEnMarket(
  language: string | null | undefined,
  marketCountry: string | null | undefined,
): string | null {
  const lang = (language || "").trim().toLowerCase();
  if (
    lang !== "en" &&
    lang !== "en-us" &&
    lang !== "en-gb" &&
    lang !== "en-au" &&
    lang !== "en-ca" &&
    lang !== "en-de" &&
    lang !== "en-ch" &&
    lang !== "en-nl"
  ) {
    return null;
  }
  return resolvePresellEnMarketPackFromCountry(marketCountry)?.disclosure ?? null;
}

export function assertPackConsentMatchesPolicy(pack: PresellEnMarketPack): ConsentMarketMode {
  return resolveConsentMarketMode({ language: pack.language, marketCountry: pack.marketCountry });
}

/** Label i18n key por pack id. */
export function enMarketPackNameKey(id: PresellEnMarketPackId): `pages.createPresell.enMarketPack${PresellEnMarketPackId}` {
  return `pages.createPresell.enMarketPack${id}`;
}
