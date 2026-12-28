/**
 * Rodapé de divulgação do afiliado na lander isolada — mesmo opt-in (`showAffiliateTrustFooter`)
 * e mesmos textos de `frontend/src/components/presell/PresellTrustFooter.tsx`.
 */
import { isAffiliateTrustFooterEnabled } from "./presellAffiliateTrustFooter";
import { isEssentialsImportPresentation } from "./presellImportPresentation";

type FooterCopy = {
  nav: string;
  disclosure: string;
  about: string;
  privacy: string;
  terms: string;
  contact: string;
  merchant: string;
  mPrivacy: string;
  mTerms: string;
  mRefund: string;
  mShipping: string;
};

const COPY: Record<"en" | "pt" | "es" | "de", FooterCopy> = {
  en: {
    nav: "Policies",
    disclosure: "Disclosure: we may earn a commission from links on this page, at no extra cost to you.",
    about: "Product details and images are provided by the seller. Final price, shipping and guarantees are shown at checkout.",
    privacy: "Privacy Policy (this site)",
    terms: "Terms of Use (this site)",
    contact: "Questions about this page:",
    merchant: "Seller’s policies (for reference before you buy)",
    mPrivacy: "Seller’s privacy policy",
    mTerms: "Seller’s terms",
    mRefund: "Seller’s refund policy",
    mShipping: "Seller’s shipping policy",
  },
  pt: {
    nav: "Políticas",
    disclosure:
      "Página de oferta independente (divulgação de afiliado): podemos receber comissão se comprar pelo link do produto. Não somos a marca, o fabricante nem o processador de pagamento.",
    about:
      "Fotos e nome do produto vêm da oferta do comerciante. Preço final, envio e garantias só se confirmam no site do vendedor depois de continuar.",
    privacy: "Privacidade (esta página de afiliado)",
    terms: "Termos (esta página de afiliado)",
    contact: "Dúvidas sobre esta página:",
    merchant: "Site do comerciante (oficial — só para consulta antes de comprar)",
    mPrivacy: "Privacidade do vendedor",
    mTerms: "Termos do vendedor",
    mRefund: "Devoluções do vendedor",
    mShipping: "Envio do vendedor",
  },
  es: {
    nav: "Políticas",
    disclosure:
      "Esta es una página de oferta independiente. Podemos recibir una comisión si compras a través del enlace. No somos la marca ni gestionamos el pago.",
    about: "Esta página muestra fotos del producto y un enlace a la oferta del vendedor. El precio y el pago están en el sitio del comerciante.",
    privacy: "Privacidad (esta página de afiliado)",
    terms: "Términos (esta página de afiliado)",
    contact: "Dudas sobre esta página:",
    merchant: "Sitio del comerciante (oficial — solo consulta)",
    mPrivacy: "Privacidad del vendedor",
    mTerms: "Términos del vendedor",
    mRefund: "Devoluciones del vendedor",
    mShipping: "Envíos del vendedor",
  },
  de: {
    nav: "Richtlinien",
    disclosure:
      "Dies ist eine unabhängige Angebotsseite. Wir können eine Provision erhalten, wenn Sie über den Produktlink kaufen. Wir sind nicht die Marke und wickeln die Zahlung nicht ab.",
    about: "Diese Seite zeigt Produktfotos und einen Angebotslink des Händlers. Preis und Zahlung erfolgen auf der Händlerseite.",
    privacy: "Datenschutz (diese Affiliate-Seite)",
    terms: "AGB (diese Affiliate-Seite)",
    contact: "Fragen zu dieser Seite:",
    merchant: "Händlerseite (offiziell — nur zur Information)",
    mPrivacy: "Datenschutz des Händlers",
    mTerms: "AGB des Händlers",
    mRefund: "Rückgabe beim Händler",
    mShipping: "Versand des Händlers",
  },
};

const FOOTER_ID = "ck-trust-footer";

function rec(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function str(v: unknown, max = 2000): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function merchantUrl(raw: unknown): string {
  const t = str(raw).replace(/&amp;/g, "&");
  if (!t) return "";
  try {
    const u = new URL(t);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    if (host === "dclickora.com" || host === "clickora.com") return "";
    const path = u.pathname.replace(/\/+$/, "");
    if (path === "/privacidade" || path === "/termos" || path === "/aviso-medico") return "";
    return u.toString();
  } catch {
    return "";
  }
}

export function buildIsolatedTrustFooterHtml(settings: unknown, content: unknown, lang?: string | null): string {
  const s = rec(settings);
  if (!isAffiliateTrustFooterEnabled(s)) return "";
  const c = rec(content);
  const l = (lang || "en").toLowerCase();
  const key = l.startsWith("pt") ? "pt" : l.startsWith("es") ? "es" : l.startsWith("de") ? "de" : "en";
  const copy = COPY[key];
  const langQ = lang ? `?lang=${encodeURIComponent(lang)}` : "";

  const disclosure = str(s.affiliateDisclosure, 1000) || str(c.affiliateDisclosure, 1000) || copy.disclosure;
  const operator = str(s.businessName, 200);
  const doc = str(s.operatorDocument, 80) || str(s.cnpj, 80);
  const emailRaw = str(s.supportEmail, 320) || str(s.contactEmail, 320);
  const email = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(emailRaw) ? emailRaw : "";
  const niche = str(c.generationNiche ?? c.generation_niche, 20).toLowerCase();
  const hideExternal = niche === "white" && isEssentialsImportPresentation(c);

  const imported = rec(c.policyUrls ?? c.policy_urls);
  const merchant = hideExternal
    ? []
    : (
        [
          [merchantUrl(s.merchantPrivacyUrl) || merchantUrl(imported.privacy), copy.mPrivacy],
          [merchantUrl(s.merchantTermsUrl) || merchantUrl(imported.terms), copy.mTerms],
          [merchantUrl(s.merchantRefundUrl) || merchantUrl(imported.refund), copy.mRefund],
          [merchantUrl(s.merchantShippingUrl) || merchantUrl(imported.shipping), copy.mShipping],
        ] as Array<[string, string]>
      ).filter(([href]) => href);

  const p = "margin:0 0 8px;font-size:13px;line-height:1.55;color:#475569";
  const kicker = "margin:0 0 8px;font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:#64748b";
  const nav = "display:flex;flex-wrap:wrap;gap:8px 16px;margin:8px 0;font-size:13px;font-weight:600";
  const a = "color:#0f172a;text-decoration:underline";
  const identity = [operator, doc].filter(Boolean).join(" · ");

  return `<footer id="${FOOTER_ID}" aria-label="${esc(copy.nav)}" style="max-width:48rem;margin:0 auto;padding:16px 12px 40px;font-family:system-ui,sans-serif;text-align:left">
<div style="border:1px solid rgba(0,0,0,.1);border-radius:16px;background:#f8fafc;padding:20px 16px">
<p style="${kicker}">${esc(copy.nav)}</p>
<p style="${p}">${esc(disclosure)}</p>
<p style="${p}">${esc(copy.about)}</p>
${identity ? `<p style="${p}">${esc(identity)}</p>` : ""}
<nav style="${nav}"><a href="/privacidade${langQ}" style="${a}">${esc(copy.privacy)}</a><a href="/termos${langQ}" style="${a}">${esc(copy.terms)}</a></nav>
${
  merchant.length
    ? `<p style="${kicker};margin-top:12px">${esc(copy.merchant)}</p><nav style="${nav}">${merchant
        .map(([href, label]) => `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow" style="${a}">${esc(label)}</a>`)
        .join("")}</nav>`
    : ""
}
${email && !hideExternal ? `<p style="${p}">${esc(copy.contact)} <a href="mailto:${esc(email)}" style="${a}">${esc(email)}</a></p>` : ""}
</div>
</footer>`;
}

/** Aplicado ao servir: snapshots antigos também respeitam o opt-in actual. */
export function applyIsolatedTrustFooter(html: string, settings: unknown, content: unknown, lang?: string | null): string {
  const without = html.replace(new RegExp(`<footer id="${FOOTER_ID}"[\\s\\S]*?</footer>\\n?`, "i"), "");
  const footer = buildIsolatedTrustFooterHtml(settings, content, lang);
  if (!footer) return without;
  const lower = without.toLowerCase();
  const mainEnd = lower.lastIndexOf("</main>");
  const at = mainEnd >= 0 ? mainEnd + "</main>".length : lower.lastIndexOf("</body>");
  if (at < 0) return `${without}${footer}`;
  return `${without.slice(0, at)}${footer}\n${without.slice(at)}`;
}
