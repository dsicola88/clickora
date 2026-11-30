import { isRedirectAllowedForEffectiveOffer } from "./offerValidation";

export type HopKnownDest = {
  destination: string;
  backupDestination: string | null;
  alternateDestinations: string[];
};

const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 5000;
const known = new Map<string, { at: number; value: HopKnownDest }>();
const knownRotator = new Map<string, { at: number; destination: string }>();

/** Último destino validado por presell (memória do processo), gravado em cada hop bem-sucedido. */
export function rememberHopDest(presellId: string, value: HopKnownDest, now = Date.now()): void {
  if (!presellId || !/^https?:\/\//i.test(value.destination)) return;
  known.delete(presellId);
  known.set(presellId, { at: now, value });
  if (known.size > MAX_ENTRIES) {
    const oldest = known.keys().next().value;
    if (oldest) known.delete(oldest);
  }
}

export function lastKnownHopDest(presellId: string, now = Date.now()): HopKnownDest | null {
  const hit = known.get(presellId);
  if (!hit) return null;
  if (now - hit.at > TTL_MS) {
    known.delete(presellId);
    return null;
  }
  return hit.value;
}

/** Último destino conhecido de um rotador (sem append de clickId) para failover se a BD falhar antes do 302. */
export function rememberRotatorHopDest(rotatorId: string, destination: string, now = Date.now()): void {
  if (!rotatorId || !/^https?:\/\//i.test(destination)) return;
  knownRotator.delete(rotatorId);
  knownRotator.set(rotatorId, { at: now, destination });
  if (knownRotator.size > MAX_ENTRIES) {
    const oldest = knownRotator.keys().next().value;
    if (oldest) knownRotator.delete(oldest);
  }
}

export function lastKnownRotatorHopDest(rotatorId: string, now = Date.now()): string | null {
  const hit = knownRotator.get(rotatorId);
  if (!hit) return null;
  if (now - hit.at > TTL_MS) {
    knownRotator.delete(rotatorId);
    return null;
  }
  return hit.destination;
}

/**
 * Destino quando a BD falha antes do redirect: `to` só se autorizado pelo último destino conhecido
 * (nunca open redirect); caso contrário o hoplink configurado.
 */
export function pickFallbackHopTarget(toRaw: string | undefined, dest: HopKnownDest): string {
  const to = (toRaw || "").trim();
  if (
    to &&
    /^https?:\/\//i.test(to) &&
    isRedirectAllowedForEffectiveOffer(to, dest.destination, dest.backupDestination, dest.alternateDestinations)
  ) {
    return to;
  }
  return dest.destination;
}

export function __resetHopLastKnownDestForTests(): void {
  known.clear();
  knownRotator.clear();
}
