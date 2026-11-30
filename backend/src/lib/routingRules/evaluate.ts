import { localClock } from "./clock";
import type { RotatorRulesPolicy, RotatorRuleWhen } from "./schema";
import type { RoutingBrowser, RoutingOs } from "./visitor";

export type RuleEvaluationContext = {
  country: string | null;
  device: string;
  now: Date;
  /** Cliques já contados hoje (UTC) para o rotador — opcional para regras de cap global. */
  rotatorClicksTodayUtc?: number;
  /** SO / browser / idioma do visitante. `null` = desconhecido: uma lista na regra não coincide. */
  os?: RoutingOs | null;
  browser?: RoutingBrowser | null;
  language?: string | null;
};

export type PolicyEvalResult =
  | { effect: "continue" }
  | { effect: "block" }
  | { effect: "redirect"; url: string }
  | { effect: "use_backup" };

/**
 * País na condição `when`:
 * - `countries_allow`: o visitante tem de estar na lista (como nos braços do rotador).
 * - só `countries_deny`: a regra aplica-se **quando** o visitante está nessa lista (ex.: bloquear BR).
 * - ambos: tem de estar em allow e não ser excluído por deny (igual ao braço).
 */
function countryMatches(w: RotatorRuleWhen, country: string | null): boolean {
  const allow = w.countries_allow?.length
    ? w.countries_allow.map((s) => s.trim().toUpperCase()).filter(Boolean)
    : null;
  const deny = w.countries_deny?.length
    ? w.countries_deny.map((s) => s.trim().toUpperCase()).filter(Boolean)
    : null;
  const cc = country?.trim().toUpperCase() || null;

  if (allow && allow.length > 0) {
    if (!cc || !allow.includes(cc)) return false;
    if (deny && deny.length > 0 && deny.includes(cc)) return false;
    return true;
  }
  if (deny && deny.length > 0) {
    if (!cc) return false;
    return deny.includes(cc);
  }
  return true;
}

function deviceMatches(w: RotatorRuleWhen, device: string): boolean {
  const rule = w.device ?? "all";
  if (rule === "all") return true;
  const d = device;
  const isMobileLike = d === "mobile" || d === "tablet";
  if (rule === "mobile") return isMobileLike;
  if (rule === "desktop") return d === "desktop";
  return true;
}

/** Inclusivo nos extremos; se start > end, atravessa meia-noite UTC. */
export function utcHourInWindow(hour: number, start: number, end: number): boolean {
  if (start === end) return hour === start;
  if (start < end) return hour >= start && hour <= end;
  return hour >= start || hour <= end;
}

/** Lista vazia/ausente = sem restrição. Valor desconhecido (`null`) não coincide com uma lista preenchida. */
function listMatches<T extends string>(allow: readonly T[] | undefined, value: T | null | undefined): boolean {
  if (!allow || allow.length === 0) return true;
  if (value == null) return false;
  return allow.includes(value);
}

function languageMatches(allow: string[] | undefined, language: string | null | undefined): boolean {
  if (!allow || allow.length === 0) return true;
  const lang = language?.trim().toLowerCase() || null;
  return listMatches(allow, lang);
}

function timeMatches(w: RotatorRuleWhen, now: Date): boolean {
  const hasWeekdays = w.weekdays_utc != null && w.weekdays_utc.length > 0;
  const hasHours = w.hour_start_utc != null && w.hour_end_utc != null;
  if (!hasWeekdays && !hasHours) return true;
  const { hour, weekday } = localClock(now, w.timezone);
  if (hasWeekdays && !w.weekdays_utc!.includes(weekday)) return false;
  if (hasHours && !utcHourInWindow(hour, w.hour_start_utc!, w.hour_end_utc!)) return false;
  return true;
}

function capMatches(w: RotatorRuleWhen, ctx: RuleEvaluationContext): boolean {
  const cap = w.max_rotator_clicks_today_utc;
  if (cap == null) return true;
  const n = ctx.rotatorClicksTodayUtc ?? 0;
  return n < cap;
}

export function ruleWhenMatches(when: RotatorRuleWhen, ctx: RuleEvaluationContext): boolean {
  if (!countryMatches(when, ctx.country)) return false;
  if (!deviceMatches(when, ctx.device)) return false;
  if (!listMatches(when.os_allow, ctx.os)) return false;
  if (!listMatches(when.browser_allow, ctx.browser)) return false;
  if (!languageMatches(when.languages_allow, ctx.language)) return false;
  if (!timeMatches(when, ctx.now)) return false;
  if (!capMatches(when, ctx)) return false;
  return true;
}

/**
 * Primeira regra cujo `when` coincide aplica-se. Ordem = prioridade.
 * Política vazia ou inválida → continue.
 */
export function evaluateRotatorRulesPolicy(policy: RotatorRulesPolicy | null, ctx: RuleEvaluationContext): PolicyEvalResult {
  if (!policy || !policy.rules?.length) return { effect: "continue" };
  for (const r of policy.rules) {
    if (ruleWhenMatches(r.when, ctx)) {
      switch (r.action.type) {
        case "continue":
          return { effect: "continue" };
        case "block":
          return { effect: "block" };
        case "redirect":
          return { effect: "redirect", url: r.action.url.trim() };
        case "use_backup":
          return { effect: "use_backup" };
        default:
          return { effect: "continue" };
      }
    }
  }
  return { effect: "continue" };
}
