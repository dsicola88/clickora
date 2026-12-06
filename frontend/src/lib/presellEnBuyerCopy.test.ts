import { describe, expect, it } from "vitest";
import { defaultPresellCtaLabel } from "./presellCtaLabel";
import { buildHealthPortalArticle } from "./presellHealthArticle";
import { merchantFooterCopy } from "./presellMerchantFooterCopy";
import { getPortalChromeCopy } from "./presellPortalCopy";
import { getPresellUiStrings } from "./presellUiStrings";
import { PRESELL_TYPE_OPTIONS } from "./presellTypeOptions";
import { getPresellTypeEditorial } from "./presellTypeTheme";
import { buildEditablePageDocument } from "./presellVisualEdit";

/**
 * Texto em inglês que o comprador (EUA / Canadá / Austrália) lê na presell: sem vocabulário de
 * bastidores (anúncio, landing, funil, link rastreado, nome da plataforma) e sem grafia britânica.
 */
const LEAK = /\b(?:ads?|landing(?:\s+pages?)?|presells?|funnels?|tracked|campaigns?|clickora|bridge)\b/i;
const BRITISH = /\b(summaris|organis|personalis|colour|favour|centre\b|licence\b|programme)/i;
/** O banner de cookies pode (e deve) divulgar que há cookies de publicidade. */
const COOKIE_KEYS = new Set(["cookieBody"]);

function flatten(obj: object): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [k, v] of Object.entries(obj)) {
    if (typeof v === "string") out.push([k, v]);
    else if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (typeof item === "string") out.push([`${k}[${i}]`, item]);
        else if (item && typeof item === "object") out.push(...flatten(item).map(([kk, vv]): [string, string] => [`${k}[${i}].${kk}`, vv]));
      });
    }
  }
  return out;
}

describe("presell: texto EN visível ao comprador (US/CA/AU)", () => {
  const sources: Record<string, object> = {
    ui: getPresellUiStrings("en"),
    health: buildHealthPortalArticle("Tidy Desk Organizer", "en"),
    portal: getPortalChromeCopy("en"),
    merchantFooter: merchantFooterCopy("en"),
  };

  for (const [name, source] of Object.entries(sources)) {
    it(`${name}: sem fugas de bastidores nem grafia britânica`, () => {
      for (const [key, text] of flatten(source)) {
        if (!COOKIE_KEYS.has(key)) expect(text, `${name}.${key}`).not.toMatch(LEAK);
        expect(text, `${name}.${key}`).not.toMatch(BRITISH);
        // Sem aspas rectas soltas no meio de frases com apóstrofo tipográfico misto.
        expect(text, `${name}.${key}`).not.toMatch(/\b\w+'s\b/);
      }
    });
  }

  it("CTA bridge aponta ao site oficial (destino) e não finge ser a loja", () => {
    for (const lang of ["en", "en-US", "en-CA", "en-AU", undefined, "ja"]) {
      const cta = defaultPresellCtaLabel(lang);
      expect(cta).toMatch(/Official Site|Risk-Free/i);
      expect(cta).not.toMatch(/Add To Cart|Secure My Order|Buy Now|Place Order/i);
    }
  });

  it("chrome da página independente não se apresenta como a marca oficial", () => {
    expect(getPresellUiStrings("en").portalHeaderOffer).not.toMatch(/official/i);
    expect(getPresellUiStrings("en").portalHeaderTagline).not.toMatch(/ingredients|official/i);
    const health = buildHealthPortalArticle("Tidy Desk Organizer", "en");
    expect(health.ctaLabel).not.toMatch(/official site/i);
    expect(health.pillarsTitle).not.toMatch(/official/i);
  });

  it("artigo informativo não assume suplemento e mantém a divulgação de comissão", () => {
    const health = buildHealthPortalArticle("Tidy Desk Organizer", "en");
    const fixed = health.pillars.map((p) => `${p.title} ${p.body}`).join(" ");
    expect(fixed).not.toMatch(/health notices|composition/i);
    expect(health.productNote).toMatch(/commission/i);
    expect(health.productNote).toContain("Tidy Desk Organizer");
    expect(health.headline).toContain("Tidy Desk Organizer");
  });

  it("rodapé: políticas desta página com rótulos padrão de loja online", () => {
    const m = merchantFooterCopy("en");
    expect(m.operatorPrivacy).toBe("Privacy Policy (this site)");
    expect(m.operatorTerms).toBe("Terms of Use (this site)");
  });

  it("banner de cookies: «Accept» no corpo e rodapé honesto sobre «Close»", () => {
    const ui = getPresellUiStrings("en");
    expect(ui.cookieBody).toContain(ui.cookieAllow);
    expect(ui.cookieFooter).toMatch(/essential cookies only/i);
  });

  /** Linguagem de bastidores que nunca deve chegar ao comprador no bloco editorial por tipo. */
  const EDITORIAL_META = /\b(?:source|A\/B|variant|angle|framing|UI|invent\w*|surface|import\w*|extracted)\b/i;

  it("bloco editorial por tipo (EN): texto ao comprador, sem meta-linguagem nem vocabulário de bastidores", () => {
    let checked = 0;
    for (const { id } of PRESELL_TYPE_OPTIONS) {
      const block = getPresellTypeEditorial(id, "en");
      if (!block) continue;
      checked += 1;
      for (const text of [block.title, ...block.points]) {
        expect(text, `${id}: ${text}`).not.toMatch(LEAK);
        expect(text, `${id}: ${text}`).not.toMatch(EDITORIAL_META);
        expect(text, `${id}: ${text}`).not.toMatch(BRITISH);
      }
    }
    expect(checked).toBeGreaterThan(8);
  });

  it("VSL sem vídeo: o documento não leva nota de operador para o visitante", () => {
    for (const lang of ["en", "pt-BR"]) {
      const doc = buildEditablePageDocument({
        title: "Aurora Kettle",
        type: "vsl",
        language: lang,
        content: {
          title: "Aurora Kettle",
          subtitle: "Stainless steel kettle.",
          salesText: "A simple kettle for daily use.",
          ctaText: "See the Offer",
          affiliateLink: "https://offer.example/buy",
          productName: "Aurora Kettle",
        },
      });
      const html = JSON.stringify(doc);
      expect(html).not.toMatch(/add a video URL|adicione a URL do v[ií]deo/i);
    }
  });
});
