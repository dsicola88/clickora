import { z } from "zod";
import type { KeywordItem } from "../keywordGenerator";
import { KEYWORD_MARKETS } from "../keywordGenerator";
import { safeImportFetch } from "../presellSafeFetch";
import { PresellImportBlockedError } from "../presellImportSsrf";
import type { AdGenerateInput } from "./adBundle";
import { extractProductPageFacts, htmlToPlainText, type PageFact, type ProductPageFacts } from "./productPageFacts";
import { resolveCampaignProductName } from "./productPageIdentity";

export const AFFILIATE_PLATFORMS = [
  "digistore24",
  "buygoods",
  "hotmart",
  "clickbank",
  "maxweb",
  "smartadv",
  "braip",
  "monetizze",
  "kiwify",
  "other",
] as const;

export const AFFILIATE_PLATFORM_LABELS: Record<(typeof AFFILIATE_PLATFORMS)[number], string> = {
  digistore24: "Digistore24",
  buygoods: "BuyGoods",
  hotmart: "Hotmart",
  clickbank: "ClickBank",
  maxweb: "MaxWeb",
  smartadv: "SmartAdv",
  braip: "Braip",
  monetizze: "Monetizze",
  kiwify: "Kiwify",
  other: "Outra",
};

export const CAMPAIGN_FUNNELS = ["BOTTOM", "MIDDLE", "TOP"] as const;
export type CampaignFunnel = (typeof CAMPAIGN_FUNNELS)[number];

const emptyToUndef = (v: unknown) => (v === "" || v == null ? undefined : v);

export const campaignBriefSchema = z.object({
  /** Opcional: se vazio, o nome sai do título/H1 da página do produto. */
  product: z.string().trim().max(200).default(""),
  language: z.enum(["en", "pt", "es", "fr", "de", "it"]),
  affiliate_platform: z.enum(AFFILIATE_PLATFORMS),
  product_url: z.string().trim().url().max(2000),
  funnel: z.enum(CAMPAIGN_FUNNELS),
  market: z.preprocess(emptyToUndef, z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/).optional()),
  /** URL pública da presell ou lander de afiliado (destino do anúncio). */
  final_url: z.preprocess(emptyToUndef, z.string().trim().url().max(2000).optional()),
  product_name_source: z.enum(["form", "page", "auto"]).optional(),
  page_text: z.preprocess(emptyToUndef, z.string().trim().min(40).max(8000).optional()),
});

export type CampaignBrief = z.infer<typeof campaignBriefSchema>;

export class CampaignPageUnavailableError extends Error {
  readonly code = "PAGE_UNAVAILABLE" as const;
  constructor() {
    super(
      "Não foi possível consultar o link do produto. Cole o texto visível da página de vendas para continuar. Nada foi gerado a partir de uma análise simulada.",
    );
    this.name = "CampaignPageUnavailableError";
  }
}

const MARKET_BY_LANGUAGE: Record<CampaignBrief["language"], string> = {
  en: "US",
  pt: "BR",
  es: "MX",
  fr: "FR",
  de: "DE",
  it: "IT",
};

export function marketForLanguage(language: CampaignBrief["language"]): string {
  return MARKET_BY_LANGUAGE[language];
}

export function resolveCampaignMarket(
  language: CampaignBrief["language"],
  market?: string | null,
): string {
  const code = (market || "").trim().toUpperCase();
  if (code && KEYWORD_MARKETS.some((m) => m.code === code)) return code;
  return marketForLanguage(language);
}

export function objectiveForFunnel(funnel: CampaignFunnel): AdGenerateInput["objective"] {
  if (funnel === "MIDDLE") return "comparison";
  if (funnel === "TOP") return "commercial";
  return "purchase";
}

const FUNNEL_INTENTS: Record<CampaignFunnel, Array<KeywordItem["intent"]>> = {
  BOTTOM: ["BUY", "BRAND"],
  MIDDLE: ["COMMERCIAL", "COMPARISON"],
  TOP: ["INFORMATIONAL"],
};

export function keywordsForFunnel(items: KeywordItem[], funnel: CampaignFunnel): KeywordItem[] {
  const allow = new Set(FUNNEL_INTENTS[funnel]);
  return items.filter((item) => item.intent === "NEGATIVE" || allow.has(item.intent));
}

export function adGroupsForFunnel(funnel: CampaignFunnel): Array<{ name: string; intent: string; hint: string }> {
  if (funnel === "BOTTOM") {
    return [
      { name: "Compra", intent: "BUY", hint: "Quem pesquisa para comprar ou encomendar." },
      { name: "Marca", intent: "BRAND", hint: "Quem procura a página ou o nome do produto." },
    ];
  }
  if (funnel === "MIDDLE") {
    return [
      { name: "Avaliação", intent: "COMMERCIAL", hint: "Quem compara ofertas, preço e opiniões." },
      { name: "Comparação", intent: "COMPARISON", hint: "Quem ainda avalia alternativas." },
    ];
  }
  return [{ name: "Descoberta", intent: "INFORMATIONAL", hint: "Quem ainda está a perceber o tema." }];
}

export type CampaignAnalysis = {
  pageStatus: "fetched" | "pasted";
  affiliatePlatform: CampaignBrief["affiliate_platform"];
  affiliatePlatformLabel: string;
  funnel: CampaignFunnel;
  facts: PageFact[];
  missing: string[];
  adGroups: Array<{ name: string; intent: string; hint: string }>;
  pageTitle?: string | null;
  pageH1?: string | null;
  suggestedProductName?: string | null;
  productNameSource?: "form" | "page" | "auto" | "merged";
  productAligned?: boolean;
  productAlignmentScore?: number;
  formProductName?: string;
};

function isHtml(contentType: string | undefined, body: Buffer): boolean {
  if (contentType && /html|xml|text\/plain/i.test(contentType)) return true;
  const start = body.subarray(0, 200).toString("utf8");
  return /<html|<!doctype|<title/i.test(start);
}

function isPublicWebUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1" || host.endsWith(".local")) return false;
    if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

function commercialScore(facts: ProductPageFacts): number {
  return Number(Boolean(facts.priceNote)) + Number(Boolean(facts.guaranteeNote)) + Number(Boolean(facts.promotionPercent));
}

/** Segunda leitura, já com JavaScript, quando o HTML inicial não traz preço, garantia nem desconto. */
async function readRenderedPage(url: string, language: string): Promise<string | null> {
  if (!isPublicWebUrl(url) || process.env.PRESELL_DISABLE_PLAYWRIGHT === "1") return null;
  try {
    const { acceptLanguageForPresellImport, fetchRenderedPageBundle } = await import("../presellFoldBrowser");
    const rendered = await fetchRenderedPageBundle(url, acceptLanguageForPresellImport(language));
    const html = rendered.html?.slice(0, 400_000) ?? "";
    if (htmlToPlainText(html).length < 40) return null;
    return html;
  } catch {
    return null;
  }
}

async function readPage(url: string): Promise<string> {
  try {
    const res = await safeImportFetch({
      url,
      timeoutMs: 12_000,
      maxBytes: 400_000,
      headers: {
        Accept: "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; dclickora-campaign/1.0)",
      },
    });
    if (res.status < 200 || res.status >= 300 || !isHtml(res.contentType, res.body)) {
      throw new CampaignPageUnavailableError();
    }
    const text = htmlToPlainText(res.body.toString("utf8"));
    if (text.length < 40) throw new CampaignPageUnavailableError();
    return res.body.toString("utf8").slice(0, 400_000);
  } catch (error) {
    if (error instanceof CampaignPageUnavailableError) throw error;
    if (error instanceof PresellImportBlockedError) throw new CampaignPageUnavailableError();
    throw new CampaignPageUnavailableError();
  }
}

export async function prepareCampaignInput(brief: CampaignBrief): Promise<{ input: AdGenerateInput; analysis: CampaignAnalysis }> {
  let html = "";
  let pageStatus: CampaignAnalysis["pageStatus"] = "fetched";
  if (brief.page_text) {
    html = brief.page_text;
    pageStatus = "pasted";
  } else {
    try {
      html = await readPage(brief.product_url);
    } catch (error) {
      const rendered = await readRenderedPage(brief.product_url, brief.language);
      if (!rendered) throw error;
      html = rendered;
    }
  }
  const identity = resolveCampaignProductName({
    userProduct: brief.product,
    html,
    productNameSource: brief.product_name_source ?? (brief.product.trim().length < 2 ? "page" : "auto"),
  });
  let effectiveProduct = identity.effectiveProduct.trim();
  if (effectiveProduct.length < 2) {
    try {
      const host = new URL(brief.product_url).hostname.replace(/^www\./i, "");
      const guess = (host.split(".")[0] || "").replace(/[^a-zA-Z0-9-]+/g, " ").trim();
      if (guess.length >= 2) effectiveProduct = guess.slice(0, 200);
    } catch {
      /* ignore */
    }
  }
  if (effectiveProduct.length < 2) {
    const err = new Error(
      "Não foi possível identificar o nome do produto na página. Escreva o nome no formulário e tente de novo.",
    ) as Error & { code: string };
    err.code = "PRODUCT_NAME_REQUIRED";
    throw err;
  }
  const extractedFirst = extractProductPageFacts(html, effectiveProduct);
  let extracted = extractedFirst;
  if (pageStatus === "fetched" && commercialScore(extractedFirst) === 0) {
    const rendered = await readRenderedPage(brief.product_url, brief.language);
    if (rendered) {
      const again = extractProductPageFacts(rendered, effectiveProduct);
      if (commercialScore(again) > 0) extracted = again;
    }
  }
  const input: AdGenerateInput = {
    product: effectiveProduct,
    language: brief.language,
    market: resolveCampaignMarket(brief.language, brief.market),
    product_url: brief.product_url,
    final_url: brief.final_url?.trim() || undefined,
    platform: "both",
    objective: objectiveForFunnel(brief.funnel),
    funnel: brief.funnel,
    ...(extracted.priceNote ? { price_note: extracted.priceNote } : {}),
    ...(extracted.guaranteeNote ? { guarantee_note: extracted.guaranteeNote } : {}),
    ...(extracted.offerNote ? { offer_note: extracted.offerNote } : {}),
    ...(extracted.description ? { description: extracted.description } : {}),
    ...(extracted.promotionPercent
      ? {
          promotion: {
            kind: "percent" as const,
            value: extracted.promotionPercent,
            item: effectiveProduct.slice(0, 40),
            url: brief.product_url,
          },
        }
      : {}),
  };
  return {
    input,
    analysis: {
      pageStatus,
      affiliatePlatform: brief.affiliate_platform,
      affiliatePlatformLabel: AFFILIATE_PLATFORM_LABELS[brief.affiliate_platform],
      funnel: brief.funnel,
      facts: extracted.facts,
      missing: extracted.missing,
      adGroups: adGroupsForFunnel(brief.funnel),
      pageTitle: identity.pageTitle,
      pageH1: identity.pageH1,
      suggestedProductName: identity.suggestedFromPage,
      productNameSource: identity.source,
      productAligned: identity.aligned,
      productAlignmentScore: identity.alignmentScore,
      formProductName: brief.product.trim(),
    },
  };
}

/** HTML da página de vendas (para pré-visualização do nome). */
export async function loadCampaignPageHtml(input: {
  product_url: string;
  language: string;
  page_text?: string;
}): Promise<{ html: string; pageStatus: "fetched" | "pasted" }> {
  if (input.page_text?.trim()) {
    return { html: input.page_text.trim(), pageStatus: "pasted" };
  }
  try {
    const html = await readPage(input.product_url);
    return { html, pageStatus: "fetched" };
  } catch (error) {
    const rendered = await readRenderedPage(input.product_url, input.language);
    if (!rendered) throw error;
    return { html: rendered, pageStatus: "fetched" };
  }
}

export function isCampaignBrief(body: unknown): boolean {
  return Boolean(body && typeof body === "object" && "funnel" in body);
}
