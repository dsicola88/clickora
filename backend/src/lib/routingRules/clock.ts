/**
 * Relógio para janelas horárias e dias da semana das regras de rota.
 * Sem fuso (ou fuso inválido, que a validação já impede) → UTC, como antes.
 */

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatterCache = new Map<string, Intl.DateTimeFormat>();

export function isValidRuleTimeZone(tz: string): boolean {
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

function formatterFor(tz: string): Intl.DateTimeFormat {
  let f = formatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      hour: "2-digit",
      weekday: "short",
    });
    formatterCache.set(tz, f);
  }
  return f;
}

export function localClock(now: Date, timeZone?: string | null): { hour: number; weekday: number } {
  const tz = timeZone?.trim();
  if (!tz) return { hour: now.getUTCHours(), weekday: now.getUTCDay() };
  try {
    const parts = formatterFor(tz).formatToParts(now);
    const hourPart = parts.find((p) => p.type === "hour")?.value;
    const weekdayPart = parts.find((p) => p.type === "weekday")?.value ?? "";
    const hour = hourPart != null ? Number(hourPart) % 24 : now.getUTCHours();
    const weekday = WEEKDAY_INDEX[weekdayPart] ?? now.getUTCDay();
    return { hour, weekday };
  } catch {
    return { hour: now.getUTCHours(), weekday: now.getUTCDay() };
  }
}
