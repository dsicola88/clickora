/**
 * Super Presell (white, só o essencial).
 * Tira da sales page o nome, uma frase e poucos factos.
 * Não copia a carta, preços, morada, garantia nem o texto de checkout.
 */

const NOISE =
  /(\$\s?\d|£\s?\d|€\s?\d|r\$\s?\d|\b\d+\s?%\s*(off|rabatt)?\b|\bbuy now\b|\border now\b|\badd to cart\b|\bsee the offer\b|\bshop now\b|\bget yours\b|\bguarantee\b|\bmoney[\s-]?back\b|\bshipping\b|\bfree ship\b|\bbottles?\b|\bsupply\b|\baddress\b|\bpo box\b|\binquiries\b|\bnot intended\b|\bindividual results\b|\binformational purposes\b|\bconsult your\b|\bdisclaimer\b|\bcontinue to checkout\b|\bavailability and\b|\bbefore you (buy|order)\b|\bbefore buying\b|\bshould know\b|\bwhat this page\b|\bproduct overview\b|\bwhat happens next\b|\bfrom the seller\b|\bclick here\b|\blisting\b|\blisted\b|\bseller\b|\bthis (?:page|website|site)\b|\bofficial (site|website|page)\b|\bwe may earn\b|\baffiliate\b|\bcommission\b|\bcheckout\b)/i;

const PHONE = /(\+\d[\d\s().-]{7,}\d)|\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/;
const EMAIL = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i;

function clean(value: string): string {
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isNoise(line: string): boolean {
  const t = clean(line);
  if (t.length < 24 || t.length > 280) return true;
  if (NOISE.test(t) || PHONE.test(t) || EMAIL.test(t)) return true;
  if ((t.match(/!/g) || []).length > 1) return true;
  return false;
}

function sentencesOf(text: string): string[] {
  return clean(text)
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 24);
}

function clip(sentence: string, max: number): string {
  const t = clean(sentence);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = cut.lastIndexOf(" ");
  return `${(stop > 40 ? cut.slice(0, stop) : cut).trim()}…`;
}

/**
 * Corpo curto e estruturado: uma frase + até quatro factos.
 * Sem blocos «o que esta página explica» nem preço.
 */
export function buildEssentialsSalesText(args: {
  productName: string;
  description?: string;
  paragraphs?: string[];
  listItems?: string[];
}): string {
  const name = clean(args.productName || "");
  const pool: string[] = [];
  const push = (raw: string | undefined) => {
    for (const sentence of sentencesOf(raw || "")) {
      if (isNoise(sentence)) continue;
      const line = clip(sentence, 220);
      const key = line.toLowerCase();
      if (pool.some((p) => p.toLowerCase() === key)) continue;
      if (pool.some((p) => key.includes(p.toLowerCase()) || p.toLowerCase().includes(key))) continue;
      pool.push(line);
      if (pool.length >= 5) return;
    }
  };

  push(args.description);
  for (const item of args.listItems || []) push(item);
  for (const paragraph of args.paragraphs || []) {
    push(paragraph);
    if (pool.length >= 5) break;
  }

  const lead = pool[0] || (name ? `${name}.` : "");
  const facts = pool.slice(lead && pool[0] === lead ? 1 : 0, 5);
  if (!lead && facts.length === 0) return name;
  if (facts.length === 0) return lead;
  return `${lead}\n\n${facts.map((f) => `• ${f.replace(/^[•*-]\s*/, "")}`).join("\n")}`.trim();
}

/** Legenda curta. Manchete de venda («before buying», «should know») não entra. */
export function essentialsSubtitle(raw: string, productName: string): string {
  const name = clean(productName).toLowerCase();
  const first = (clean(raw).split(/(?<=[.!?])\s+/)[0] || "").trim();
  if (first.length < 12 || first.length > 110) return "";
  if (NOISE.test(first) || PHONE.test(first) || EMAIL.test(first)) return "";
  const bare = first.replace(/[.!?]+$/, "").toLowerCase();
  if (name && bare === name) return "";
  return first;
}
