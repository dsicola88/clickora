/**
 * Assistente local de copy RSA (Google Ads) — determinístico, limites oficiais, sem LLM.
 * Títulos ≤30 · Descrições ≤90 · Callouts ≤25 · Sitelink text ≤25 · desc ≤35.
 */
import { adTextLength } from "@/lib/adText";
import type { AdBundle } from "@/services/keywordResearchService";

export const LOCAL_ADS_LIMITS = {
  headline: 30,
  description: 90,
  callout: 25,
  sitelinkText: 25,
  sitelinkDesc: 35,
  snippetValue: 25,
  path: 15,
} as const;

export type LocalAdsFunnel = "TOP" | "MIDDLE" | "BOTTOM";
export type LocalAdsTone = "professional" | "direct";
export type LocalAdsLang = "en" | "pt" | "es" | "fr" | "de" | "it";
/** Mercados EN prioritários (Search internacional). */
export type LocalAdsEnMarket = "US" | "CA" | "AU" | "GB" | "IE" | "NZ";

export type LocalAdsAssistantPrefs = {
  tone: LocalAdsTone;
  funnel: LocalAdsFunnel;
  language: LocalAdsLang;
};

const STORAGE_KEY = "dclickora-local-ads-assistant-v1";

export function loadLocalAdsAssistantPrefs(): LocalAdsAssistantPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { tone: "professional", funnel: "BOTTOM", language: "en" };
    const parsed = JSON.parse(raw) as Partial<LocalAdsAssistantPrefs>;
    return {
      tone: parsed.tone === "direct" ? "direct" : "professional",
      funnel: parsed.funnel === "TOP" || parsed.funnel === "MIDDLE" ? parsed.funnel : "BOTTOM",
      language: (["en", "pt", "es", "fr", "de", "it"] as const).includes(parsed.language as LocalAdsLang)
        ? (parsed.language as LocalAdsLang)
        : "en",
    };
  } catch {
    return { tone: "professional", funnel: "BOTTOM", language: "en" };
  }
}

export function saveLocalAdsAssistantPrefs(prefs: LocalAdsAssistantPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore */
  }
}

function uid(prefix: string, i: number): string {
  return `${prefix}-${i}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Corta por comprimento Ads (double-width aware) sem partir a meio de palavra se possível. */
export function fitAdsText(value: string, max: number): string {
  const cleaned = value.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (adTextLength(cleaned) <= max) return cleaned;
  let out = cleaned;
  while (out.length > 0 && adTextLength(out) > max) {
    const cut = out.lastIndexOf(" ");
    out = cut > 8 ? out.slice(0, cut) : out.slice(0, Math.max(0, out.length - 1));
    out = out.replace(/[.,;:!?-]+$/g, "").trim();
  }
  return out;
}

function uniqueFit(candidates: string[], max: number, limit: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of candidates) {
    const text = fitAdsText(raw, max);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    if (adTextLength(text) > max) continue;
    seen.add(key);
    out.push(text);
    if (out.length >= limit) break;
  }
  return out;
}

type Pack = {
  headlines: string[];
  descriptions: string[];
  callouts: string[];
  sitelinks: { text: string; d1: string; d2: string }[];
  snippetHeader: string;
  snippetValues: string[];
  path1: string;
  path2: string;
  promotion?: { value: string; item: string; terms: string };
};

/** Sinais de oferta estilo MAG (preço / garantia / envio) — dinâmicos por produto. */
export type LocalAdsOfferFacts = {
  pricePerBottle?: number;
  pack2?: { price: number; was?: number };
  pack3?: { price: number; was?: number };
  pack6?: { price: number; was?: number; save?: number };
  discountPct?: number;
  guaranteeDays?: number;
  shippingLabel?: string;
  organicLabel?: string;
};

function localeForEnMarket(market: string): string {
  const m = market.toUpperCase();
  if (m === "GB" || m === "UK") return "en-GB";
  if (m === "CA") return "en-CA";
  if (m === "AU") return "en-AU";
  if (m === "IE") return "en-IE";
  if (m === "NZ") return "en-NZ";
  return "en-US";
}

/**
 * Factos conhecidos da página (ex.: Alpha Fuel Pro / mwzenith).
 * Soft claims only — sem linguagem clínica de ED.
 */
export function resolveLocalAdsOfferFacts(product: string, override?: LocalAdsOfferFacts | null): LocalAdsOfferFacts {
  if (override && Object.keys(override).length) return { ...override };
  const key = product.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
  if (key.includes("alphafuel")) {
    return {
      pricePerBottle: 49,
      pack2: { price: 158 },
      pack6: { price: 294, was: 414, save: 120 },
      discountPct: undefined,
      guaranteeDays: 60,
      shippingLabel: "Fast Shipping",
      organicLabel: "Natural Formula",
    };
  }
  return {
    guaranteeDays: 60,
    shippingLabel: "Fast Shipping",
    organicLabel: "100% Natural",
  };
}

/** Marca estilo MAG: 【Nome】 se couber; senão [Nome]. */
function magTag(productShort: string): string {
  const fw = `【${productShort}】`;
  if (adTextLength(`${fw} Official Site`) <= LOCAL_ADS_LIMITS.headline) return fw;
  const ascii = `[${productShort}]`;
  if (adTextLength(`${ascii} Official Site`) <= LOCAL_ADS_LIMITS.headline) return ascii;
  return productShort;
}

/** Soft EN pack estilo MAG (PDF) — US/CA/AU/UK: preço, desconto, garantia, urgência, site oficial. */
function englishAnglospherePack(
  product: string,
  funnel: LocalAdsFunnel,
  tone: LocalAdsTone,
  market: string,
  facts: LocalAdsOfferFacts,
): Pack {
  const p = product.trim() || "Offer";
  const short = fitAdsText(p, 18) || p.slice(0, 18);
  const tag = magTag(short);
  const m = market.toUpperCase();
  const shipGeo =
    m === "GB" || m === "UK" ? "UK" : m === "CA" ? "CA" : m === "AU" ? "AU" : m === "IE" ? "IE" : m === "NZ" ? "NZ" : "USA";
  const gDays = facts.guaranteeDays ?? 60;
  const ship = facts.shippingLabel || "Fast Shipping";
  const organic = facts.organicLabel || "Natural Formula";
  const per = facts.pricePerBottle;
  const p2 = facts.pack2?.price;
  const p6 = facts.pack6?.price;
  const was6 = facts.pack6?.was;
  const save6 = facts.pack6?.save;
  const pct = facts.discountPct;

  const official = `${tag} Official Site`;
  const priceHead = per != null ? `${tag} Just $${per}` : tone === "direct" ? `Buy ${short} Today` : `${short} Special Offer`;
  const discountHead =
    pct != null
      ? `${tag} ${pct}% Off Today`
      : save6 != null
        ? `Buy Here Save Up To $${save6}`
        : `${tag} With Discount`;
  const pack6Head =
    p6 != null && was6 != null
      ? `6 Bottles From $${was6} To $${p6}`
      : p6 != null
        ? `6 Bottles For Only $${p6}`
        : `Order ${short} Online`;
  const pack2Head = p2 != null ? `2 Bottles For Only $${p2}` : `Visit ${short} Page`;
  const guaranteeHead = `${gDays} Days Money Guarantee`;
  const shipHead = per != null ? `Only $${per} + ${shipGeo} Shipping` : `${ship} For ${shipGeo}`;
  const urgencyHead = funnel === "BOTTOM" ? `${tag} Last Units` : `Learn About ${short}`;
  const safeHead = `${tag} Safe Purchase`;
  const ctaHead = tone === "direct" ? "Order Now With Fast Shipping" : "Buy Here on Official Website";
  const riskHead = `With ${gDays} Day 100% Guarantee`;
  const buyDiscount = "Buy Today and Get a Discount";
  const limited = "Limited Time Offer, Last Hours";
  const freeShip = /free/i.test(ship) ? `Free and Fast Shipping ${shipGeo}` : `Fast Shipping For ${shipGeo}`;

  const headlines = [
    official,
    priceHead,
    discountHead,
    guaranteeHead,
    pack6Head,
    pack2Head,
    urgencyHead,
    safeHead,
    ctaHead,
    riskHead,
    buyDiscount,
    shipHead,
    limited,
    freeShip.trim() || `${ship} Available`,
    funnel === "TOP" ? `What Is ${short}?` : `Purchase ${short} Official`,
  ];

  const tierLine =
    p2 != null && p6 != null
      ? `【2 Bottles $${p2}】 【6 Bottles $${p6}】`
      : p6 != null
        ? `Best pack: 6 bottles for $${p6} on the official page.`
        : `See packages and pricing on the official ${p} page.`;

  const perLine =
    per != null && p6 != null
      ? `Pay Just $${per} Per Bottle If You Buy 6x. Promotion on Official Site Today.`
      : `Get ${p} Today — Best Price Here With Special Discount + ${ship}.`;

  const descriptions = [
    `Buy ${tag} Now on the Official Website With ${ship} Today.`,
    tierLine,
    perLine,
    `${gDays} Days Money Back Guarantee. Take Advantage of This Offer and Buy Today.`,
  ];

  const callouts = [
    per != null ? `Only $${per} Per Bottle` : `Buy ${short} Today`,
    `${gDays}-Day Money Back`,
    "Exclusive Discount",
    organic.length <= 25 ? organic : "Natural Formula",
    ship,
    "Official Website",
  ];

  const sitelinks = [
    {
      text: `Buy ${short} Today`,
      d1: per != null ? `From $${per} per bottle` : "Official offer page",
      d2: "Secure checkout",
    },
    {
      text: organic.length <= 25 ? organic : "100% Natural",
      d1: "Botanical formula info",
      d2: "Read before you buy",
    },
    {
      text: p6 != null ? `6 Bottles For $${p6}` : "Best Price Here",
      d1: save6 != null ? `Save up to $${save6}` : "Popular package",
      d2: ship,
    },
    {
      text: `${gDays}-Day Guarantee`,
      d1: "Money-back terms",
      d2: "Details on the page",
    },
  ];

  const snippetValues = [
    "Order with Discount",
    ship,
    organic,
    per != null ? `Only $${per} per Bottle` : "Exclusive Deal",
  ];

  return {
    headlines,
    descriptions,
    callouts,
    sitelinks,
    snippetHeader: "Types",
    snippetValues,
    path1: "offer",
    path2: fitAdsText(short.replace(/\s+/g, "").slice(0, 12).toLowerCase() || "info", 15) || "info",
    promotion: {
      value: save6 != null ? `Save $${save6}` : pct != null ? `${pct}% Off` : "Special Offer",
      item: p6 != null ? `6 bottles $${p6}` : short,
      terms: `${gDays}-day money-back · see page`,
    },
  };
}

function packFor(
  product: string,
  lang: LocalAdsLang,
  funnel: LocalAdsFunnel,
  tone: LocalAdsTone,
  market = "US",
  facts: LocalAdsOfferFacts = {},
): Pack {
  const p = product.trim() || "Offer";
  const short = fitAdsText(p, 18) || p.slice(0, 18);

  const byLang: Record<LocalAdsLang, Pack> = {
    en: englishAnglospherePack(p, funnel, tone, market, facts),
    pt: {
      headlines: [
        funnel === "TOP" ? `O Que É ${short}?` : funnel === "MIDDLE" ? `${short} Comparação` : `Comprar ${short}`,
        `${short} Site Oficial`,
        tone === "direct" ? `Encomendar ${short}` : `Página da Oferta ${short}`,
        `Ver Detalhes ${short}`,
        `Informação ${short}`,
        funnel === "BOTTOM" ? `Oferta ${short}` : `Saber Mais ${short}`,
        `Visitar Página ${short}`,
        `${short} — Saiba Mais`,
        `Obter ${short} Online`,
        `Info do Produto`,
        `Explorar ${short}`,
        `${short} Disponível`,
        `Ler Sobre ${short}`,
        `Landing ${short}`,
        `Abrir Site ${short}`,
      ],
      descriptions: [
        `Veja como ${p} é apresentado na página oficial. Confirme os detalhes antes de decidir.`,
        tone === "direct"
          ? `Abra a página de oferta de ${p} para preço, envio e como encomendar.`
          : `Compare o que a página de ${p} diz sobre funções, uso e próximos passos.`,
        funnel === "TOP"
          ? `A explorar ${p}? Leia o resumo da página e veja se faz sentido para si.`
          : `Pronto para ${p}? Confirme os termos da oferta e conclua na página segura.`,
        `Use os links abaixo para destaques, FAQ e a oferta principal de ${p}.`,
      ],
      callouts: ["Página Oficial", "Encomendar", "Checkout Seguro", "Ver Detalhes", "Info Rápida", "Termos"],
      sitelinks: [
        { text: "Encomendar", d1: "Ir à página da oferta", d2: "Concluir o pedido" },
        { text: "Info Produto", d1: "Factos da página", d2: "Leia antes de comprar" },
        { text: "Como Funciona", d1: "Visão simples", d2: "O que a oferta cobre" },
        { text: "FAQ e Ajuda", d1: "Perguntas frequentes", d2: "Links úteis" },
      ],
      snippetHeader: "Types",
      snippetValues: ["Site oficial", "Página oferta", "Info produto", "Encomendar"],
      path1: "oferta",
      path2: "info",
    },
    es: {
      headlines: [
        funnel === "TOP" ? `¿Qué Es ${short}?` : funnel === "MIDDLE" ? `${short} Comparación` : `Comprar ${short}`,
        `${short} Sitio Oficial`,
        tone === "direct" ? `Pedir ${short} Hoy` : `Oferta de ${short}`,
        `Ver Detalles ${short}`,
        `Información ${short}`,
        funnel === "BOTTOM" ? `Oferta ${short}` : `Más Sobre ${short}`,
        `Visitar ${short}`,
        `${short} — Saber Más`,
        `Obtener ${short}`,
        `Info del Producto`,
        `Explorar ${short}`,
        `${short} Disponible`,
        `Leer Sobre ${short}`,
        `Landing ${short}`,
        `Abrir Sitio ${short}`,
      ],
      descriptions: [
        `Mira cómo se presenta ${p} en la página oficial. Revisa los datos antes de decidir.`,
        tone === "direct"
          ? `Abre la página de oferta de ${p} para precio, envío y cómo pedir.`
          : `Compara lo que la página de ${p} dice sobre funciones, uso y siguientes pasos.`,
        funnel === "TOP"
          ? `¿Explorando ${p}? Lee el resumen de la página y decide si encaja contigo.`
          : `¿Listo para ${p}? Confirma los términos y completa el pedido en la página segura.`,
        `Usa los enlaces abajo para destacados, FAQ y la oferta principal de ${p}.`,
      ],
      callouts: ["Página Oficial", "Pedir Online", "Pago Seguro", "Ver Detalles", "Info Rápida", "Términos"],
      sitelinks: [
        { text: "Pedir Ahora", d1: "Ir a la oferta", d2: "Completar el pedido" },
        { text: "Info Producto", d1: "Datos de la página", d2: "Lee antes de comprar" },
        { text: "Cómo Funciona", d1: "Resumen simple", d2: "Qué cubre la oferta" },
        { text: "FAQ y Ayuda", d1: "Preguntas frecuentes", d2: "Enlaces útiles" },
      ],
      snippetHeader: "Types",
      snippetValues: ["Sitio oficial", "Página oferta", "Info producto", "Pedir online"],
      path1: "oferta",
      path2: "info",
    },
    fr: {
      headlines: [
        funnel === "TOP" ? `Qu'est-ce que ${short}?` : funnel === "MIDDLE" ? `${short} Comparaison` : `Acheter ${short}`,
        `${short} Site Officiel`,
        tone === "direct" ? `Commander ${short}` : `Offre ${short}`,
        `Voir ${short}`,
        `Infos ${short}`,
        funnel === "BOTTOM" ? `Offre ${short}` : `En savoir plus`,
        `Visiter ${short}`,
        `${short} — Détails`,
        `Obtenir ${short}`,
        `Fiche Produit`,
        `Explorer ${short}`,
        `${short} Disponible`,
        `Lire sur ${short}`,
        `Landing ${short}`,
        `Ouvrir ${short}`,
      ],
      descriptions: [
        `Voyez comment ${p} est présenté sur la page officielle. Vérifiez les détails avant de décider.`,
        `Ouvrez la page d'offre ${p} pour le prix, la livraison et la commande.`,
        `Prêt pour ${p} ? Confirmez les conditions et finalisez sur la page sécurisée.`,
        `Utilisez les liens ci-dessous pour les points forts, FAQ et l'offre ${p}.`,
      ],
      callouts: ["Page Officielle", "Commander", "Paiement Sûr", "Voir Détails", "Infos Rapides", "Conditions"],
      sitelinks: [
        { text: "Commander", d1: "Aller à l'offre", d2: "Finaliser la demande" },
        { text: "Fiche Produit", d1: "Faits de la page", d2: "Lire avant d'acheter" },
        { text: "Comment ça marche", d1: "Vue simple", d2: "Ce que couvre l'offre" },
        { text: "FAQ & Aide", d1: "Questions fréquentes", d2: "Liens utiles" },
      ],
      snippetHeader: "Types",
      snippetValues: ["Site officiel", "Page offre", "Fiche produit", "Commander"],
      path1: "offre",
      path2: "info",
    },
    de: {
      headlines: [
        funnel === "TOP" ? `Was Ist ${short}?` : funnel === "MIDDLE" ? `${short} Vergleich` : `${short} Kaufen`,
        `${short} Offizielle Seite`,
        tone === "direct" ? `${short} Bestellen` : `${short} Angebot`,
        `${short} Details`,
        `${short} Info`,
        funnel === "BOTTOM" ? `${short} Angebot` : `Mehr zu ${short}`,
        `${short} Besuchen`,
        `${short} — Mehr`,
        `${short} Online`,
        `Produktinfo`,
        `${short} Entdecken`,
        `${short} Verfügbar`,
        `Über ${short}`,
        `Landing ${short}`,
        `${short} Öffnen`,
      ],
      descriptions: [
        `Sehen Sie, wie ${p} auf der offiziellen Seite vorgestellt wird. Prüfen Sie Details vor der Entscheidung.`,
        `Öffnen Sie die Angebotsseite zu ${p} für Preis, Versand und Bestellung.`,
        `Bereit für ${p}? Bedingungen prüfen und sicher bestellen.`,
        `Nutzen Sie die Links für Highlights, FAQ und das Hauptangebot zu ${p}.`,
      ],
      callouts: ["Offizielle Seite", "Online Bestellen", "Sicher Bezahlen", "Details Sehen", "Kurzinfo", "Bedingungen"],
      sitelinks: [
        { text: "Jetzt Bestellen", d1: "Zur Angebotsseite", d2: "Anfrage abschließen" },
        { text: "Produktinfo", d1: "Fakten der Seite", d2: "Vor dem Kauf lesen" },
        { text: "So Funktioniert's", d1: "Einfacher Überblick", d2: "Was das Angebot deckt" },
        { text: "FAQ & Hilfe", d1: "Häufige Fragen", d2: "Nützliche Links" },
      ],
      snippetHeader: "Types",
      snippetValues: ["Offizielle Seite", "Angebot", "Produktinfo", "Bestellen"],
      path1: "angebot",
      path2: "info",
    },
    it: {
      headlines: [
        funnel === "TOP" ? `Cos'è ${short}?` : funnel === "MIDDLE" ? `${short} Confronto` : `Compra ${short}`,
        `${short} Sito Ufficiale`,
        tone === "direct" ? `Ordina ${short}` : `Offerta ${short}`,
        `Dettagli ${short}`,
        `Info ${short}`,
        funnel === "BOTTOM" ? `Offerta ${short}` : `Scopri ${short}`,
        `Visita ${short}`,
        `${short} — Maggiori`,
        `Ottieni ${short}`,
        `Scheda Prodotto`,
        `Esplora ${short}`,
        `${short} Disponibile`,
        `Leggi su ${short}`,
        `Landing ${short}`,
        `Apri ${short}`,
      ],
      descriptions: [
        `Vedi come ${p} è presentato nella pagina ufficiale. Controlla i dettagli prima di decidere.`,
        `Apri la pagina offerta di ${p} per prezzo, spedizione e come ordinare.`,
        `Pronto per ${p}? Conferma i termini e completa sulla pagina sicura.`,
        `Usa i link sotto per highlight, FAQ e l'offerta principale di ${p}.`,
      ],
      callouts: ["Pagina Ufficiale", "Ordina Online", "Pagamento Sicuro", "Vedi Dettagli", "Info Rapide", "Termini"],
      sitelinks: [
        { text: "Ordina Ora", d1: "Vai all'offerta", d2: "Completa la richiesta" },
        { text: "Info Prodotto", d1: "Fatti dalla pagina", d2: "Leggi prima di comprare" },
        { text: "Come Funziona", d1: "Panoramica semplice", d2: "Cosa copre l'offerta" },
        { text: "FAQ e Supporto", d1: "Domande frequenti", d2: "Link utili" },
      ],
      snippetHeader: "Types",
      snippetValues: ["Sito ufficiale", "Pagina offerta", "Info prodotto", "Ordina online"],
      path1: "offerta",
      path2: "info",
    },
  };

  return byLang[lang] ?? byLang.en;
}

export function buildLocalAdsCopyBundle(args: {
  product: string;
  language: LocalAdsLang;
  funnel: LocalAdsFunnel;
  tone: LocalAdsTone;
  /** Código de mercado Ads (US, CA, AU, GB…). Afeta locale e copy EN. */
  market?: string;
  /** Preços / garantia / envio — se omitido, resolve por produto conhecido (ex. Alpha Fuel Pro). */
  offer?: LocalAdsOfferFacts | null;
  finalUrl?: string;
  base?: AdBundle | null;
}): AdBundle {
  const market = (args.market || "US").toUpperCase();
  const facts = resolveLocalAdsOfferFacts(args.product, args.offer);
  const pack = packFor(args.product, args.language, args.funnel, args.tone, market, facts);
  const headlines = uniqueFit(pack.headlines, LOCAL_ADS_LIMITS.headline, 15);
  const descriptions = uniqueFit(pack.descriptions, LOCAL_ADS_LIMITS.description, 4);
  const callouts = uniqueFit(pack.callouts, LOCAL_ADS_LIMITS.callout, 6);
  const finalUrl = (args.finalUrl || args.base?.sitelinks?.[0]?.url || "").trim();

  const sitelinks = pack.sitelinks.slice(0, 4).map((s, i) => ({
    id: uid("sl", i),
    text: fitAdsText(s.text, LOCAL_ADS_LIMITS.sitelinkText),
    url: finalUrl,
    description1: fitAdsText(s.d1, LOCAL_ADS_LIMITS.sitelinkDesc),
    description2: fitAdsText(s.d2, LOCAL_ADS_LIMITS.sitelinkDesc),
  }));

  const snippetValues = uniqueFit(pack.snippetValues, LOCAL_ADS_LIMITS.snippetValue, 4);
  const locale =
    args.language === "en"
      ? localeForEnMarket(market)
      : args.base?.locale || `${args.language}-${market === "BR" ? "BR" : "US"}`;

  const base = args.base;
  const promotion = pack.promotion
    ? {
        kind: (/^\d+%$/.test(pack.promotion.value.trim()) || /%\s*off/i.test(pack.promotion.value)
          ? "percent"
          : "amount") as "percent" | "amount",
        value: fitAdsText(pack.promotion.value, 25),
        item: fitAdsText(pack.promotion.item, 25),
        start: "",
        end: "",
        terms: fitAdsText(pack.promotion.terms, 90),
        url: finalUrl,
      }
    : base?.promotion ?? null;

  return {
    source: "deterministic",
    llmFailed: false,
    locale,
    platform: base?.platform || "google",
    objective: args.funnel === "MIDDLE" ? "comparison" : args.funnel === "TOP" ? "commercial" : "purchase",
    limitations: base?.limitations ?? [],
    headlines: headlines.map((text, i) => ({ id: uid("h", i), text, pin: null })),
    descriptions: descriptions.map((text, i) => ({ id: uid("d", i), text, pin: null })),
    path1: fitAdsText(pack.path1, LOCAL_ADS_LIMITS.path),
    path2: fitAdsText(pack.path2, LOCAL_ADS_LIMITS.path),
    sitelinks,
    callouts: callouts.map((text, i) => ({ id: uid("c", i), text })),
    snippet: snippetValues.length >= 3 ? { header: pack.snippetHeader, values: snippetValues } : null,
    promotion,
    businessName: fitAdsText(args.product, 25) || base?.businessName || "",
    notes: base?.notes,
    analysis: base?.analysis
      ? { ...base.analysis, funnel: args.funnel }
      : {
          pageStatus: "pasted" as const,
          affiliatePlatform: "other",
          affiliatePlatformLabel: "Local assistant",
          funnel: args.funnel,
          facts: [],
          missing: [],
          adGroups: [],
        },
  };
}

export function localAdsBundleCharReport(bundle: AdBundle): {
  ok: boolean;
  over: string[];
} {
  const over: string[] = [];
  bundle.headlines.forEach((h, i) => {
    if (adTextLength(h.text) > LOCAL_ADS_LIMITS.headline) over.push(`headline[${i}]`);
  });
  bundle.descriptions.forEach((d, i) => {
    if (adTextLength(d.text) > LOCAL_ADS_LIMITS.description) over.push(`description[${i}]`);
  });
  bundle.callouts.forEach((c, i) => {
    if (adTextLength(c.text) > LOCAL_ADS_LIMITS.callout) over.push(`callout[${i}]`);
  });
  bundle.sitelinks.forEach((s, i) => {
    if (adTextLength(s.text) > LOCAL_ADS_LIMITS.sitelinkText) over.push(`sitelink.text[${i}]`);
    if (adTextLength(s.description1) > LOCAL_ADS_LIMITS.sitelinkDesc) over.push(`sitelink.d1[${i}]`);
    if (adTextLength(s.description2) > LOCAL_ADS_LIMITS.sitelinkDesc) over.push(`sitelink.d2[${i}]`);
  });
  return { ok: over.length === 0, over };
}
