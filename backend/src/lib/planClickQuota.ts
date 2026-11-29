import { Prisma } from "@prisma/client";
import { systemPrisma } from "./prisma";

/** Início do mês civil em UTC. O painel e o aviso de quota usam esta mesma janela. */
export function utcMonthStart(now = new Date()): Date {
  const start = new Date(now);
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

/**
 * Cliques do plano neste mês: a mesma conta do painel.
 * Bots e cliques marcados para ficar fora dos números não entram.
 */
export async function countPlanClicksThisMonth(userId: string, now = new Date()): Promise<number> {
  const since = utcMonthStart(now);
  const rows = await systemPrisma.$queryRaw<Array<{ cnt: bigint }>>(Prisma.sql`
    SELECT COUNT(*)::bigint AS cnt
    FROM tracking_events
    WHERE user_id = ${userId}
      AND event_type::text = 'click'
      AND created_at >= ${since}
      AND NOT COALESCE((metadata->>'is_bot') = 'true', false)
      AND NOT COALESCE((metadata->>'exclude_from_kpi') = 'true', false)
  `);
  return Number(rows[0]?.cnt ?? 0);
}

const SOFT_CAP_CACHE_MS = 5 * 60 * 1000;
const softCapCache = new Map<string, { at: number; count: number }>();

/**
 * Hot path do hop/pixel: o soft-cap só gera aviso, por isso um valor com até 5 min serve.
 * Evita um COUNT(*) do mês inteiro em cada clique/pageview.
 */
export async function cachedPlanClicksThisMonth(userId: string, now = new Date()): Promise<number> {
  const hit = softCapCache.get(userId);
  if (hit && now.getTime() - hit.at < SOFT_CAP_CACHE_MS && utcMonthStart(new Date(hit.at)).getTime() === utcMonthStart(now).getTime()) {
    return hit.count;
  }
  const count = await countPlanClicksThisMonth(userId, now);
  softCapCache.set(userId, { at: now.getTime(), count });
  if (softCapCache.size > 10_000) softCapCache.clear();
  return count;
}
