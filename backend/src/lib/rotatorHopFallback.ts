/**
 * Fallbacks Ads-safe para `/track/rot/` — sempre URL https para 302, nunca JSON 503.
 */

import { lastKnownRotatorHopDest } from "./hopLastKnownDest";

export type RotatorHopFallbackInput = {
  rotatorId: string;
  backupUrl?: string | null;
  /** Destinos dos braços (ordem preferida). */
  armUrls?: string[] | null;
  /** URL pública da presell de contexto (domínio verificado). */
  contextPublicUrl?: string | null;
  now?: number;
};

function firstHttps(urls: Array<string | null | undefined>): string | null {
  for (const raw of urls) {
    const u = String(raw || "").trim();
    if (/^https:\/\//i.test(u)) return u;
  }
  return null;
}

/**
 * Ordem: backup → last-known → 1.º braço → URL pública do contexto.
 */
export function resolveRotatorHopFallbackUrl(input: RotatorHopFallbackInput): string | null {
  const known = lastKnownRotatorHopDest(input.rotatorId, input.now);
  return firstHttps([
    input.backupUrl,
    known,
    ...(input.armUrls ?? []),
    input.contextPublicUrl,
  ]);
}
