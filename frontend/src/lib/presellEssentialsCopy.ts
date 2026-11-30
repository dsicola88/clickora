/**
 * O que a Super Presell mostra: uma frase e poucos factos.
 * Mesma régua do import (`backend/src/lib/presellEssentialsCopy.ts`).
 * Texto já guardado (carta longa) é cortado na página pública.
 */

const NOISE =
  /(\$\s?\d|£\s?\d|€\s?\d|r\$\s?\d|\b\d+\s?%\s*(off|rabatt)?\b|\bbuy now\b|\border now\b|\badd to cart\b|\bsee the offer\b|\bshop now\b|\bguarantee\b|\bmoney[\s-]?back\b|\bshipping\b|\bfree ship\b|\bbottles?\b|\bsupply\b|\baddress\b|\bpo box\b|\binquiries\b|\bnot intended\b|\bindividual results\b|\binformational purposes\b|\bconsult your\b|\bdisclaimer\b|\bcontinue to checkout\b|\bavailability and\b|\bbefore you (buy|order)\b|\bbefore buying\b|\bshould know\b|\bwhat this page\b|\bproduct overview\b|\bwhat happens next\b|\bfrom the seller\b|\bclick here\b|\blisting\b|\blisted\b|\bseller\b|\bthis (?:page|website|site)\b|\bofficial (site|website|page)\b|\bwe may earn\b|\baffiliate\b|\bcommission\b|\bcheckout\b)/i;

const PHONE = /(\+\d[\d\s().-]{7,}\d)|\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/;
const EMAIL = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i;

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function isNoise(line: string): boolean {
  const t = clean(line);
  if (t.length < 24 || t.length > 280) return true;
  if (NOISE.test(t) || PHONE.test(t) || EMAIL.test(t)) return true;
  return false;
}

export type EssentialsPublicCopy = {
  lead: string;
  facts: string[];
};

export function shapeEssentialsPublicCopy(salesText: string): EssentialsPublicCopy {
  const blocks = String(salesText || "")
    .split(/\n\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  const lines: string[] = [];
  for (const block of blocks) {
    const bulletLines = block.split(/\n/).map((l) => l.trim()).filter((l) => /^[•*-]\s+/.test(l));
    if (bulletLines.length > 0) {
      for (const line of bulletLines) lines.push(line.replace(/^[•*-]\s+/, ""));
      continue;
    }
    for (const sentence of block.split(/(?<=[.!?])\s+/)) lines.push(sentence);
  }
  const kept: string[] = [];
  for (const line of lines) {
    const t = clean(line);
    if (isNoise(t)) continue;
    const key = t.toLowerCase();
    if (kept.some((k) => k.toLowerCase() === key)) continue;
    kept.push(t.length > 220 ? `${t.slice(0, 217).trim()}…` : t);
    if (kept.length >= 5) break;
  }
  return { lead: kept[0] || "", facts: kept.slice(1, 5) };
}
