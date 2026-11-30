import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2 } from "lucide-react";
import type { MessageKey } from "@/i18n";

export const ROTATOR_OS_OPTIONS = [
  { value: "android", label: "Android" },
  { value: "ios", label: "iOS" },
  { value: "windows", label: "Windows" },
  { value: "macos", label: "macOS" },
  { value: "linux", label: "Linux" },
  { value: "chromeos", label: "Chrome OS" },
  { value: "other", label: "Outro" },
] as const;

export const ROTATOR_BROWSER_OPTIONS = [
  { value: "chrome", label: "Chrome" },
  { value: "safari", label: "Safari" },
  { value: "firefox", label: "Firefox" },
  { value: "edge", label: "Edge" },
  { value: "opera", label: "Opera" },
  { value: "other", label: "Outro" },
] as const;

export const ROTATOR_WEEKDAY_OPTIONS = [
  { value: 0, label: "Dom" },
  { value: 1, label: "Seg" },
  { value: 2, label: "Ter" },
  { value: 3, label: "Qua" },
  { value: 4, label: "Qui" },
  { value: 5, label: "Sex" },
  { value: 6, label: "Sáb" },
] as const;

export type RotatorOsValue = (typeof ROTATOR_OS_OPTIONS)[number]["value"];
export type RotatorBrowserValue = (typeof ROTATOR_BROWSER_OPTIONS)[number]["value"];

export type RotatorRuleDraft = {
  name: string;
  countries_allow: string;
  countries_deny: string;
  device: "all" | "mobile" | "desktop";
  max_rotator_clicks_today_utc: string;
  action: "continue" | "block" | "redirect" | "use_backup";
  redirect_url: string;
  /** Vazio = qualquer SO. */
  os_allow: RotatorOsValue[];
  /** Vazio = qualquer browser. */
  browser_allow: RotatorBrowserValue[];
  /** Códigos ISO 639-1 separados por vírgula (ex.: "pt, en"). Vazio = qualquer idioma. */
  languages_allow: string;
  /** Fuso IANA para horas e dias. Vazio = UTC. */
  timezone: string;
  /** 0–23, texto para permitir campo vazio. Ambos vazios = sem janela. */
  hour_start: string;
  hour_end: string;
  /** 0 = domingo … 6 = sábado. Vazio = todos os dias. */
  weekdays: number[];
};

export type RotatorRulesPolicyV1 = {
  version: 1;
  rules: Array<{
    name?: string;
    when: {
      countries_allow?: string[];
      countries_deny?: string[];
      device?: "all" | "mobile" | "desktop";
      os_allow?: string[];
      browser_allow?: string[];
      languages_allow?: string[];
      timezone?: string;
      hour_start_utc?: number;
      hour_end_utc?: number;
      weekdays_utc?: number[];
      max_rotator_clicks_today_utc?: number;
    };
    action:
      | { type: "continue" }
      | { type: "block" }
      | { type: "redirect"; url: string }
      | { type: "use_backup" };
  }>;
};

const OS_VALUES = new Set<string>(ROTATOR_OS_OPTIONS.map((o) => o.value));
const BROWSER_VALUES = new Set<string>(ROTATOR_BROWSER_OPTIONS.map((o) => o.value));

function parseIsoList(raw: string): string[] | undefined {
  const list = raw
    .split(/[\s,;]+/)
    .map((s) => s.trim().toUpperCase())
    .filter((s) => /^[A-Z]{2}$/.test(s));
  return list.length ? list : undefined;
}

function splitLanguageTokens(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

function parseLanguages(raw: string): string[] | undefined {
  const list = [...new Set(splitLanguageTokens(raw).filter((s) => /^[a-z]{2}$/.test(s)))];
  return list.length ? list : undefined;
}

/** Hora válida 0–23 a partir de texto; `null` se vazio ou inválido. */
function parseHour(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d{1,2}$/.test(t)) return null;
  const n = Number(t);
  return n >= 0 && n <= 23 ? n : null;
}

export function isValidRuleTimeZone(tz: string): boolean {
  const t = tz.trim();
  if (!t || t.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: t });
    return true;
  } catch {
    return false;
  }
}

export function emptyRuleDraft(): RotatorRuleDraft {
  return {
    name: "",
    countries_allow: "",
    countries_deny: "",
    device: "all",
    max_rotator_clicks_today_utc: "",
    action: "continue",
    redirect_url: "",
    os_allow: [],
    browser_allow: [],
    languages_allow: "",
    timezone: "",
    hour_start: "",
    hour_end: "",
    weekdays: [],
  };
}

/** Nº de regras guardadas numa policy (0 se ausente ou formato desconhecido). */
export function countPolicyRules(policy: unknown): number {
  if (!policy || typeof policy !== "object") return 0;
  const p = policy as { version?: number; rules?: unknown };
  return p.version === 1 && Array.isArray(p.rules) ? p.rules.length : 0;
}

/** Converte JSON / object policy → drafts editáveis (falha silenciosa → []). */
export function policyToDrafts(policy: unknown): RotatorRuleDraft[] {
  if (!policy || typeof policy !== "object") return [];
  const p = policy as { version?: number; rules?: unknown[] };
  if (p.version !== 1 || !Array.isArray(p.rules)) return [];
  return p.rules.map((raw) => {
    const r = (raw || {}) as {
      name?: string;
      when?: {
        countries_allow?: string[];
        countries_deny?: string[];
        device?: string;
        os_allow?: string[];
        browser_allow?: string[];
        languages_allow?: string[];
        timezone?: string;
        hour_start_utc?: number;
        hour_end_utc?: number;
        weekdays_utc?: number[];
        max_rotator_clicks_today_utc?: number;
      };
      action?: { type?: string; url?: string };
    };
    const actionType = (r.action?.type || "continue") as RotatorRuleDraft["action"];
    return {
      name: r.name || "",
      countries_allow: (r.when?.countries_allow || []).join(", "),
      countries_deny: (r.when?.countries_deny || []).join(", "),
      device: (r.when?.device as RotatorRuleDraft["device"]) || "all",
      max_rotator_clicks_today_utc:
        r.when?.max_rotator_clicks_today_utc != null ? String(r.when.max_rotator_clicks_today_utc) : "",
      action: ["continue", "block", "redirect", "use_backup"].includes(actionType) ? actionType : "continue",
      redirect_url: r.action?.url || "",
      os_allow: (r.when?.os_allow || []).filter((v): v is RotatorOsValue => OS_VALUES.has(v)),
      browser_allow: (r.when?.browser_allow || []).filter((v): v is RotatorBrowserValue => BROWSER_VALUES.has(v)),
      languages_allow: (r.when?.languages_allow || []).join(", "),
      timezone: r.when?.timezone || "",
      hour_start: r.when?.hour_start_utc != null ? String(r.when.hour_start_utc) : "",
      hour_end: r.when?.hour_end_utc != null ? String(r.when.hour_end_utc) : "",
      weekdays: (r.when?.weekdays_utc || []).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
    };
  });
}

/**
 * Primeiro erro de validação das regras (chave i18n) ou `null`.
 * Validar aqui evita guardar uma janela ou um fuso que seriam ignorados em silêncio.
 */
export function validateRuleDrafts(drafts: RotatorRuleDraft[]): MessageKey | null {
  for (const d of drafts) {
    const start = d.hour_start.trim();
    const end = d.hour_end.trim();
    if ((start || end) && (!start || !end || parseHour(start) === null || parseHour(end) === null)) {
      return "pages.rotators.toastRuleHours";
    }
    if (d.timezone.trim() && !isValidRuleTimeZone(d.timezone)) {
      return "pages.rotators.toastRuleTimezone";
    }
    const langs = splitLanguageTokens(d.languages_allow);
    if (langs.some((s) => !/^[a-z]{2}$/.test(s))) {
      return "pages.rotators.toastRuleLanguages";
    }
  }
  return null;
}

export function draftsToPolicy(drafts: RotatorRuleDraft[]): RotatorRulesPolicyV1 | null {
  if (!drafts.length) return null;
  const rules: RotatorRulesPolicyV1["rules"] = [];
  for (const d of drafts) {
    const when: RotatorRulesPolicyV1["rules"][0]["when"] = {};
    const allow = parseIsoList(d.countries_allow);
    const deny = parseIsoList(d.countries_deny);
    if (allow) when.countries_allow = allow;
    if (deny) when.countries_deny = deny;
    if (d.device && d.device !== "all") when.device = d.device;
    if (d.os_allow.length) when.os_allow = [...d.os_allow];
    if (d.browser_allow.length) when.browser_allow = [...d.browser_allow];
    const langs = parseLanguages(d.languages_allow);
    if (langs) when.languages_allow = langs;
    const tz = d.timezone.trim();
    if (tz) when.timezone = tz;
    const start = parseHour(d.hour_start);
    const end = parseHour(d.hour_end);
    if (start !== null && end !== null) {
      when.hour_start_utc = start;
      when.hour_end_utc = end;
    }
    if (d.weekdays.length) when.weekdays_utc = [...new Set(d.weekdays)].sort((a, b) => a - b);
    const cap = d.max_rotator_clicks_today_utc.trim();
    if (cap) {
      const n = parseInt(cap, 10);
      if (Number.isFinite(n) && n >= 1) when.max_rotator_clicks_today_utc = n;
    }
    let action: RotatorRulesPolicyV1["rules"][0]["action"];
    if (d.action === "block") action = { type: "block" };
    else if (d.action === "use_backup") action = { type: "use_backup" };
    else if (d.action === "redirect") {
      const url = d.redirect_url.trim();
      if (!/^https?:\/\//i.test(url)) continue;
      action = { type: "redirect", url };
    } else action = { type: "continue" };

    rules.push({
      ...(d.name.trim() ? { name: d.name.trim().slice(0, 120) } : {}),
      when,
      action,
    });
  }
  if (!rules.length) return null;
  return { version: 1, rules };
}

type Props = {
  drafts: RotatorRuleDraft[];
  onChange: (next: RotatorRuleDraft[]) => void;
  disabled?: boolean;
};

function ChipGroup<T extends string | number>({
  label,
  options,
  selected,
  onToggle,
  disabled,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  selected: readonly T[];
  onToggle: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</Label>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
        {options.map((o) => {
          const on = selected.includes(o.value);
          return (
            <Button
              key={String(o.value)}
              type="button"
              size="sm"
              variant={on ? "default" : "outline"}
              aria-pressed={on}
              className="h-7 px-2.5 text-[11px]"
              disabled={disabled}
              onClick={() => onToggle(o.value)}
            >
              {o.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * UI visual de regras do rotador — sem JSON cru.
 */
export function RotatorRulesBuilder({ drafts, onChange, disabled }: Props) {
  const update = (i: number, patch: Partial<RotatorRuleDraft>) => {
    onChange(drafts.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));
  };
  const toggle = <K extends "os_allow" | "browser_allow" | "weekdays">(
    i: number,
    key: K,
    value: RotatorRuleDraft[K][number],
  ) => {
    const current = drafts[i]?.[key] as unknown[];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    update(i, { [key]: next } as Partial<RotatorRuleDraft>);
  };

  return (
    <div className="space-y-3">
      <p className="text-[11px] text-muted-foreground leading-relaxed">
        Regras avaliadas antes dos braços, pela ordem da lista: país, dispositivo, SO, browser, idioma, janela horária
        e limite diário. Campos vazios não restringem. Acção: continuar, bloquear, redireccionar ou usar backup.
        Browsers dentro de apps e User-Agents vazios ficam como Outro. Não há regra por bot: Googlebot e visitantes
        seguem a mesma classe de dispositivo. Se o rotador for a URL final do anúncio, não use redirect para mostrar
        outra página aos revisores.
      </p>
      {drafts.map((d, i) => (
        <div key={i} className="rounded-lg border border-border/60 bg-background/80 p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Input
              value={d.name}
              onChange={(e) => update(i, { name: e.target.value })}
              placeholder={`Regra ${i + 1}`}
              className="h-8 text-xs"
              disabled={disabled}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8 shrink-0"
              disabled={disabled}
              onClick={() => onChange(drafts.filter((_, idx) => idx !== i))}
              aria-label="Remover regra"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Países OK</Label>
              <Input
                value={d.countries_allow}
                onChange={(e) => update(i, { countries_allow: e.target.value })}
                placeholder="US, CA, AU"
                className="h-8 font-mono text-xs"
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Países deny</Label>
              <Input
                value={d.countries_deny}
                onChange={(e) => update(i, { countries_deny: e.target.value })}
                placeholder="CN, RU"
                className="h-8 font-mono text-xs"
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Dispositivo</Label>
              <Select
                value={d.device}
                onValueChange={(v) => update(i, { device: v as RotatorRuleDraft["device"] })}
                disabled={disabled}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos</SelectItem>
                  <SelectItem value="mobile">Mobile</SelectItem>
                  <SelectItem value="desktop">Desktop</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Cap cliques/dia UTC</Label>
              <Input
                value={d.max_rotator_clicks_today_utc}
                onChange={(e) => update(i, { max_rotator_clicks_today_utc: e.target.value })}
                placeholder="ex. 5000"
                className="h-8 font-mono text-xs"
                disabled={disabled}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Acção</Label>
              <Select
                value={d.action}
                onValueChange={(v) => update(i, { action: v as RotatorRuleDraft["action"] })}
                disabled={disabled}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="continue">Continuar</SelectItem>
                  <SelectItem value="block">Bloquear</SelectItem>
                  <SelectItem value="redirect">Redirect URL</SelectItem>
                  <SelectItem value="use_backup">Usar backup</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {d.action === "redirect" ? (
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">URL redirect</Label>
                <Input
                  value={d.redirect_url}
                  onChange={(e) => update(i, { redirect_url: e.target.value })}
                  placeholder="https://…"
                  className="h-8 font-mono text-xs"
                  disabled={disabled}
                />
              </div>
            ) : null}
          </div>

          <div className="space-y-2.5 border-t border-border/50 pt-2.5">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Visitante e horário</p>
            <ChipGroup<RotatorOsValue>
              label="Sistema operativo"
              options={ROTATOR_OS_OPTIONS}
              selected={d.os_allow}
              onToggle={(v) => toggle(i, "os_allow", v)}
              disabled={disabled}
            />
            <ChipGroup<RotatorBrowserValue>
              label="Browser"
              options={ROTATOR_BROWSER_OPTIONS}
              selected={d.browser_allow}
              onToggle={(v) => toggle(i, "browser_allow", v)}
              disabled={disabled}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Idiomas (ISO 639-1)</Label>
                <Input
                  value={d.languages_allow}
                  onChange={(e) => update(i, { languages_allow: e.target.value })}
                  placeholder="pt, en"
                  className="h-8 font-mono text-xs"
                  disabled={disabled}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Fuso horário</Label>
                <Input
                  value={d.timezone}
                  onChange={(e) => update(i, { timezone: e.target.value })}
                  placeholder="vazio = UTC · ex. America/New_York"
                  className="h-8 font-mono text-xs"
                  disabled={disabled}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Hora início (0–23)</Label>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={23}
                  value={d.hour_start}
                  onChange={(e) => update(i, { hour_start: e.target.value })}
                  placeholder="ex. 9"
                  className="h-8 font-mono text-xs"
                  disabled={disabled}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wide text-muted-foreground">Hora fim (0–23)</Label>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={23}
                  value={d.hour_end}
                  onChange={(e) => update(i, { hour_end: e.target.value })}
                  placeholder="ex. 18"
                  className="h-8 font-mono text-xs"
                  disabled={disabled}
                />
              </div>
            </div>
            <ChipGroup<number>
              label="Dias da semana"
              options={ROTATOR_WEEKDAY_OPTIONS}
              selected={d.weekdays}
              onToggle={(v) => toggle(i, "weekdays", v)}
              disabled={disabled}
            />
          </div>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-1.5"
        disabled={disabled || drafts.length >= 50}
        onClick={() => onChange([...drafts, emptyRuleDraft()])}
      >
        <Plus className="h-3.5 w-3.5" />
        Adicionar regra
      </Button>
    </div>
  );
}
