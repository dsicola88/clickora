import type { AdGenerateInput, AdAngle, LocaleId } from "./adBundle";
import { adTextLength, adDisplayName, canonicalProductName, normalizeAdText } from "./adText";

export type WinningLine = { text: string; angle: AdAngle };

type Lang = "en" | "pt" | "es" | "de" | "fr" | "it";

export type OfferSignals = {
  price: string | null;
  percent: string | null;
  saveAmount: string | null;
  guaranteeDays: string | null;
};

const MONEY = "(?:(?:US)?\\$|€|£|R\\$)\\s?\\d{1,5}(?:[.,]\\d{2})?";

function langOf(locale: LocaleId): Lang {
  if (locale.startsWith("pt")) return "pt";
  if (locale.startsWith("es")) return "es";
  if (locale.startsWith("de")) return "de";
  if (locale.startsWith("fr")) return "fr";
  if (locale.startsWith("it")) return "it";
  return "en";
}

function notesText(input: AdGenerateInput): string {
  return [input.price_note, input.offer_note, input.guarantee_note, input.description, input.promotion?.value, input.promotion?.terms]
    .filter(Boolean)
    .join("\n");
}

/** Só devolve um valor que está escrito nas notas. Não completa o que falta. */
export function offerSignals(input: AdGenerateInput): OfferSignals {
  const text = notesText(input);
  const priceNote = normalizeAdText(input.price_note || "");
  const bare = new RegExp(`^(${MONEY})$`, "i");
  const priced = text.match(new RegExp(`\\b(?:just|only|costs|por|apenas|from)\\s+(${MONEY})\\b`, "i"));
  const perBottle = text.match(new RegExp(`(${MONEY})\\s*(?:\\/\\s*)?per\\s*bottle\\b`, "i"));
  const totalPrice = text.match(new RegExp(`\\btotal:\\s*(${MONEY})\\b`, "i"));
  let price: string | null = null;
  if (bare.test(priceNote)) price = priceNote;
  else if (perBottle?.[1] && !/shipping/i.test(priceNote)) price = normalizeAdText(perBottle[1]);
  else if (priced?.[1] && !/\boff\b/i.test(text.slice(priced.index ?? 0, (priced.index ?? 0) + priced[0].length + 6))) {
    price = normalizeAdText(priced[1]);
  } else if (totalPrice?.[1] && !/shipping/i.test(priceNote)) {
    price = normalizeAdText(totalPrice[1]);
  }

  const percentFromPromo = input.promotion?.kind === "percent" ? input.promotion.value.replace("%", "").trim() : "";
  const percentMatch = text.match(/\b(\d{1,2})\s*%\s*(?:off|desconto|discount)\b/i);
  const percent = /^\d{1,2}$/.test(percentFromPromo) ? percentFromPromo : percentMatch?.[1] ?? null;

  const saveOff = text.match(new RegExp(`\\b((?:up to\\s+)?${MONEY})\\s+off\\b`, "i"));
  const saveVerb = text.match(new RegExp(`\\b(?:you\\s+)?(?:save|poup[ae]|ahorr[ae]|spare)\\s+(${MONEY})`, "i"));
  const saveRaw = saveOff?.[1] || saveVerb?.[1] || "";
  const saveAmount = saveRaw ? normalizeAdText(saveRaw.match(new RegExp(MONEY, "i"))?.[0] || "") : null;
  const days = text.match(/\b(\d{1,3})\s*[-–]?\s*(?:day|days|dia|dias)\b/i);
  const guaranteeDays = days && /money[-\s]?back|guarantee|garantia|reembolso/i.test(text) ? days[1] : null;

  return {
    price,
    percent,
    saveAmount: saveAmount || null,
    guaranteeDays,
  };
}

function fit(value: string, max: number): string | null {
  const text = normalizeAdText(value);
  if (!text || adTextLength(text) > max) return null;
  if (/[()[\]]/.test(text)) return null;
  return text;
}

/** Encurta o nome do produto até o template caber em `max` (Ads length). */
function fitTemplate(build: (productShort: string) => string, product: string, max: number): string | null {
  let p = adDisplayName(product);
  for (let i = 0; i < 12; i++) {
    const hit = fit(build(p), max);
    if (hit) return hit;
    const parts = p.split(" ").filter(Boolean);
    if (parts.length <= 1) {
      if (p.length <= 3) return null;
      p = p.slice(0, Math.max(3, p.length - 2)).replace(/[-\s]+$/g, "");
      continue;
    }
    p = parts.slice(0, -1).join(" ");
  }
  return null;
}

const STOP = new Set([
  "the", "and", "for", "you", "your", "this", "that", "with", "from", "official", "website", "site",
  "money", "back", "guarantee", "today", "buy", "order", "free", "shipping", "days", "day", "only",
  "just", "get", "save", "special", "discount", "offer", "price", "off", "now", "here", "page",
  "before", "online", "have", "place", "official", "site",
]);

/** Uma frase da página só entra se falar deste produto e não for uma pergunta sobre outra marca. */
export function sentenceBelongsToProduct(sentence: string, product: string): boolean {
  if (sentence.includes("?")) return false;
  const name = canonicalProductName(product);
  const allowed = new Set(name.toLowerCase().split(" ").filter((word) => word.length >= 3));
  const caps = sentence.match(/\b[A-Z][A-Za-z0-9]{2,}\b/g) ?? [];
  for (const word of caps) {
    const lower = word.toLowerCase();
    if (allowed.has(lower) || STOP.has(lower)) continue;
    return false;
  }
  const tokens = [...allowed].filter((word) => word.length >= 4);
  if (tokens.length === 0) return true;
  const hay = sentence.toLowerCase();
  return tokens.some((word) => hay.includes(word));
}

type Bank = {
  official: (p: string) => string;
  buy: (p: string) => string;
  order: (p: string) => string;
  details: (p: string) => string;
  compare: (p: string) => string;
  purchaseOfficial: (p: string) => string;
  limited: string;
  safePurchase: (p: string) => string;
  officialShort: string;
  buyShort: string;
  orderShort: string;
  descBuy: (p: string) => string;
  descOrder: (p: string) => string;
  descPrice: (p: string, price: string) => string;
  descPercent: (p: string, percent: string) => string;
  descSave: (p: string, amount: string) => string;
  descGuarantee: (p: string, days: string) => string;
  descStack: (p: string, price: string, days: string) => string;
  just: (p: string, price: string) => string;
  percent: (p: string, n: string) => string;
  percentToday: (n: string) => string;
  save: (amount: string) => string;
  saveCta: (amount: string) => string;
  guarantee: (days: string) => string;
};

const BANKS: Record<Lang, Bank> = {
  en: {
    official: (p) => `${p} Official Site`,
    buy: (p) => `Buy ${p} Today`,
    order: (p) => `Order ${p} Online`,
    details: (p) => `${p} Product Info`,
    compare: (p) => `${p} Compared`,
    purchaseOfficial: (p) => `Buy ${p} Official`,
    limited: "Limited Time Offer Today",
    safePurchase: (p) => `${p} Safe Purchase`,
    officialShort: "Official Site Today",
    buyShort: "Buy Online Today",
    orderShort: "Order With Fast Shipping",
    descBuy: (p) => `Buy ${p} now on the official site. Clear pricing and secure checkout today.`,
    descOrder: (p) => `Order ${p} online today. See packages, shipping and offer terms on the page.`,
    descPrice: (p, price) => `Get ${p} for ${price}. See packages and finish checkout on the official site.`,
    descPercent: (p, percent) => `Special ${percent}% off on ${p}. Open the official offer and claim the discount today.`,
    descSave: (p, amount) => `Save ${amount} on ${p}. Buy on the official page while this promotion lasts.`,
    descGuarantee: (p, days) => `${days}-day money-back on ${p}. Take this offer and buy today with confidence.`,
    descStack: (p, price, days) => `Buy ${p} for ${price}. ${days}-day money-back + secure checkout on the official site.`,
    just: (p, price) => `${p} Just ${price}`,
    percent: (p, n) => `${p} ${n}% Off Today`,
    percentToday: (n) => `Get ${n}% Off Today`,
    save: (amount) => `Save ${amount}`,
    saveCta: (amount) => `Buy Here Save ${amount}`,
    guarantee: (days) => `${days} Days Money Guarantee`,
  },
  pt: {
    official: (p) => `${p} Site Oficial`,
    buy: (p) => `Comprar ${p} Hoje`,
    order: (p) => `Encomendar ${p}`,
    details: (p) => `Info de ${p}`,
    compare: (p) => `Comparar ${p}`,
    purchaseOfficial: (p) => `${p} Oficial`,
    limited: "Oferta por tempo limitado",
    safePurchase: (p) => `${p} Compra Segura`,
    officialShort: "Site oficial hoje",
    buyShort: "Comprar online hoje",
    orderShort: "Encomendar com envio",
    descBuy: (p) => `Compre ${p} agora no site oficial com preço claro e checkout seguro.`,
    descOrder: (p) => `Encomende ${p} hoje. Veja packs, envio e termos da oferta na página oficial.`,
    descPrice: (p, price) => `Obtenha ${p} por ${price}. Veja packs e conclua no site oficial.`,
    descPercent: (p, percent) => `${percent}% de desconto em ${p}. Abra a oferta oficial e aproveite hoje.`,
    descSave: (p, amount) => `Poupe ${amount} em ${p}. Compre na página oficial enquanto a promoção estiver ativa.`,
    descGuarantee: (p, days) => `Garantia de ${days} dias em ${p}. Aproveite a oferta e compre com confiança.`,
    descStack: (p, price, days) => `Compre ${p} por ${price}. Garantia ${days} dias + checkout seguro no site oficial.`,
    just: (p, price) => `${p} por ${price}`,
    percent: (p, n) => `${p} ${n}% hoje`,
    percentToday: (n) => `${n}% de desconto hoje`,
    save: (amount) => `Poupe ${amount}`,
    saveCta: (amount) => `Compre e poupe ${amount}`,
    guarantee: (days) => `${days} dias de garantia`,
  },
  es: {
    official: (p) => `${p} Sitio Oficial`,
    buy: (p) => `Comprar ${p} Hoy`,
    order: (p) => `Pedir ${p} Online`,
    details: (p) => `Info de ${p}`,
    compare: (p) => `Comparar ${p}`,
    purchaseOfficial: (p) => `${p} Oficial`,
    limited: "Oferta por tiempo limitado",
    safePurchase: (p) => `${p} Compra Segura`,
    officialShort: "Sitio oficial hoy",
    buyShort: "Comprar online hoy",
    orderShort: "Pedir con envío",
    descBuy: (p) => `Compre ${p} ahora en el sitio oficial con precio claro y pago seguro.`,
    descOrder: (p) => `Pida ${p} hoy. Revise packs, envío y términos de la oferta en la página.`,
    descPrice: (p, price) => `Obtenga ${p} por ${price}. Vea packs y complete en el sitio oficial.`,
    descPercent: (p, percent) => `${percent}% de descuento en ${p}. Abra la oferta oficial y aproveche hoy.`,
    descSave: (p, amount) => `Ahorre ${amount} en ${p}. Compre en la página oficial mientras dure la promo.`,
    descGuarantee: (p, days) => `Garantía de ${days} días en ${p}. Aproveche la oferta y compre con confianza.`,
    descStack: (p, price, days) => `Compre ${p} por ${price}. Garantía ${days} días + pago seguro en el sitio oficial.`,
    just: (p, price) => `${p} por ${price}`,
    percent: (p, n) => `${p} ${n}% hoy`,
    percentToday: (n) => `${n}% de descuento hoy`,
    save: (amount) => `Ahorre ${amount}`,
    saveCta: (amount) => `Compre y ahorre ${amount}`,
    guarantee: (days) => `${days} días de garantía`,
  },
  de: {
    official: (p) => `${p} Offizielle Seite`,
    buy: (p) => `${p} heute kaufen`,
    order: (p) => `${p} bestellen`,
    details: (p) => `${p} Infos`,
    compare: (p) => `${p} vergleichen`,
    purchaseOfficial: (p) => `${p} offiziell`,
    limited: "Nur kurze Zeit im Angebot",
    safePurchase: (p) => `${p} Sicher kaufen`,
    officialShort: "Offizielle Seite",
    buyShort: "Heute online kaufen",
    orderShort: "Mit Versand bestellen",
    descBuy: (p) => `Kaufen Sie ${p} jetzt auf der offiziellen Seite mit klarem Preis und sicherem Checkout.`,
    descOrder: (p) => `Bestellen Sie ${p} heute. Pakete, Versand und Angebotsbedingungen auf der Seite prüfen.`,
    descPrice: (p, price) => `Holen Sie ${p} für ${price}. Pakete prüfen und auf der offiziellen Seite abschließen.`,
    descPercent: (p, percent) => `${percent}% Rabatt auf ${p}. Offizielles Angebot öffnen und heute sichern.`,
    descSave: (p, amount) => `Sparen Sie ${amount} bei ${p}. Auf der offiziellen Seite kaufen, solange die Aktion läuft.`,
    descGuarantee: (p, days) => `${days}-Tage-Geld-zurück für ${p}. Angebot nutzen und sicher kaufen.`,
    descStack: (p, price, days) => `Kaufen Sie ${p} für ${price}. ${days} Tage Garantie + sicherer Checkout.`,
    just: (p, price) => `${p} für ${price}`,
    percent: (p, n) => `${p} ${n}% Rabatt`,
    percentToday: (n) => `${n}% Rabatt heute`,
    save: (amount) => `${amount} sparen`,
    saveCta: (amount) => `Jetzt ${amount} sparen`,
    guarantee: (days) => `${days} Tage Garantie`,
  },
  fr: {
    official: (p) => `${p} Site Officiel`,
    buy: (p) => `Acheter ${p}`,
    order: (p) => `Commander ${p}`,
    details: (p) => `Infos ${p}`,
    compare: (p) => `Comparer ${p}`,
    purchaseOfficial: (p) => `${p} Officiel`,
    limited: "Offre à durée limitée",
    safePurchase: (p) => `${p} Achat sûr`,
    officialShort: "Site officiel",
    buyShort: "Acheter en ligne",
    orderShort: "Commander rapidement",
    descBuy: (p) => `Achetez ${p} maintenant sur le site officiel, prix clair et paiement sécurisé.`,
    descOrder: (p) => `Commandez ${p} aujourd'hui. Packs, livraison et conditions sur la page officielle.`,
    descPrice: (p, price) => `Obtenez ${p} pour ${price}. Voir les packs et finaliser sur le site officiel.`,
    descPercent: (p, percent) => `${percent}% de réduction sur ${p}. Ouvrez l'offre officielle et profitez-en.`,
    descSave: (p, amount) => `Économisez ${amount} sur ${p}. Achetez sur la page officielle pendant la promo.`,
    descGuarantee: (p, days) => `Garantie ${days} jours sur ${p}. Profitez de l'offre et achetez en confiance.`,
    descStack: (p, price, days) => `Achetez ${p} pour ${price}. Garantie ${days} jours + paiement sécurisé.`,
    just: (p, price) => `${p} à ${price}`,
    percent: (p, n) => `${p} -${n}%`,
    percentToday: (n) => `${n}% de réduction`,
    save: (amount) => `Économisez ${amount}`,
    saveCta: (amount) => `Achetez et économisez ${amount}`,
    guarantee: (days) => `Garantie ${days} jours`,
  },
  it: {
    official: (p) => `${p} Sito Ufficiale`,
    buy: (p) => `Compra ${p} oggi`,
    order: (p) => `Ordina ${p}`,
    details: (p) => `Info su ${p}`,
    compare: (p) => `Confronta ${p}`,
    purchaseOfficial: (p) => `${p} Ufficiale`,
    limited: "Offerta a tempo limitato",
    safePurchase: (p) => `${p} Acquisto sicuro`,
    officialShort: "Sito ufficiale",
    buyShort: "Compra online oggi",
    orderShort: "Ordina con spedizione",
    descBuy: (p) => `Compra ${p} ora sul sito ufficiale con prezzo chiaro e checkout sicuro.`,
    descOrder: (p) => `Ordina ${p} oggi. Pacchetti, spedizione e termini dell'offerta nella pagina.`,
    descPrice: (p, price) => `Ottieni ${p} a ${price}. Vedi i pacchetti e completa sul sito ufficiale.`,
    descPercent: (p, percent) => `${percent}% di sconto su ${p}. Apri l'offerta ufficiale e approfitta oggi.`,
    descSave: (p, amount) => `Risparmia ${amount} su ${p}. Compra nella pagina ufficiale finché dura la promo.`,
    descGuarantee: (p, days) => `Garanzia di ${days} giorni su ${p}. Approfitta dell'offerta e compra con fiducia.`,
    descStack: (p, price, days) => `Compra ${p} a ${price}. Garanzia ${days} giorni + checkout sicuro.`,
    just: (p, price) => `${p} a ${price}`,
    percent: (p, n) => `${p} ${n}% oggi`,
    percentToday: (n) => `${n}% di sconto oggi`,
    save: (amount) => `Risparmia ${amount}`,
    saveCta: (amount) => `Compra e risparmia ${amount}`,
    guarantee: (days) => `${days} giorni di garanzia`,
  },
};

function pushFit(out: WinningLine[], value: string | null, angle: AdAngle) {
  if (!value) return;
  if (out.some((line) => line.text.toLowerCase() === value.toLowerCase())) return;
  out.push({ text: value, angle });
}

export function winningHeadlines(input: AdGenerateInput, locale: LocaleId, max: number): WinningLine[] {
  const bank = BANKS[langOf(locale)];
  const p = adDisplayName(input.brand?.trim() || input.product);
  const signals = offerSignals(input);
  const funnel = input.funnel;
  const out: WinningLine[] = [];
  const namedBuilders: Array<[(name: string) => string, AdAngle]> =
    funnel === "TOP"
      ? [
          [bank.official, "brand"],
          [bank.details, "brand"],
          [bank.compare, "comparison"],
        ]
      : funnel === "MIDDLE" || input.objective === "comparison"
        ? [
            [bank.compare, "comparison"],
            [bank.official, "brand"],
            [bank.details, "brand"],
            [bank.buy, "purchase"],
          ]
        : [
            [bank.official, "brand"],
            [bank.buy, "purchase"],
            [bank.order, "purchase"],
            [bank.purchaseOfficial, "purchase"],
            [bank.details, "brand"],
            [bank.safePurchase, "brand"],
          ];
  for (const [builder, angle] of namedBuilders) {
    pushFit(out, fitTemplate(builder, p, max), angle);
  }
  const hasOffer = Boolean(signals.price || signals.percent || signals.saveAmount || signals.guaranteeDays);
  if (hasOffer) pushFit(out, fit(bank.limited, max), "offer");
  if (signals.price) pushFit(out, fitTemplate((name) => bank.just(name, signals.price!), p, max), "offer");
  if (signals.percent) {
    pushFit(out, fitTemplate((name) => bank.percent(name, signals.percent!), p, max), "offer");
    pushFit(out, fit(bank.percentToday(signals.percent), max), "offer");
  }
  if (signals.saveAmount) {
    pushFit(out, fit(bank.save(signals.saveAmount), max), "offer");
    pushFit(out, fit(bank.saveCta(signals.saveAmount), max), "offer");
  }
  if (signals.guaranteeDays) pushFit(out, fit(bank.guarantee(signals.guaranteeDays), max), "offer");
  if (out.length < 5) {
    for (const [text, angle] of [
      [bank.officialShort, "brand"],
      [bank.buyShort, "purchase"],
      [bank.orderShort, "purchase"],
    ] as const) {
      if (out.length >= 8) break;
      pushFit(out, fit(text, max), angle);
    }
  }
  return out.slice(0, 15);
}

export function winningDescriptions(input: AdGenerateInput, locale: LocaleId, extraSentences: string[], max: number): string[] {
  const bank = BANKS[langOf(locale)];
  const full = adDisplayName(input.brand?.trim() || input.product);
  const signals = offerSignals(input);
  const out: string[] = [];
  const add = (value: string | null) => {
    if (!value) return;
    if (out.some((line) => line.toLowerCase() === value.toLowerCase())) return;
    out.push(value);
  };
  add(fitTemplate(bank.descBuy, full, max));
  add(fitTemplate(bank.descOrder, full, max));
  if (signals.price && signals.guaranteeDays) {
    add(fitTemplate((name) => bank.descStack(name, signals.price!, signals.guaranteeDays!), full, max));
  }
  if (signals.price) add(fitTemplate((name) => bank.descPrice(name, signals.price!), full, max));
  if (signals.percent) add(fitTemplate((name) => bank.descPercent(name, signals.percent!), full, max));
  if (signals.saveAmount) add(fitTemplate((name) => bank.descSave(name, signals.saveAmount!), full, max));
  if (signals.guaranteeDays) add(fitTemplate((name) => bank.descGuarantee(name, signals.guaranteeDays!), full, max));
  for (const sentence of extraSentences) {
    if (!sentenceBelongsToProduct(sentence, full)) continue;
    add(fit(sentence, max));
  }
  return out.slice(0, 4);
}
