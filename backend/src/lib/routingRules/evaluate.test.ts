import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateRotatorRulesPolicy,
  ruleWhenMatches,
  utcHourInWindow,
  type RuleEvaluationContext,
} from "./evaluate";
import type { RotatorRulesPolicy } from "./schema";

describe("utcHourInWindow", () => {
  it("intervalo normal inclusivo", () => {
    assert.equal(utcHourInWindow(9, 9, 17), true);
    assert.equal(utcHourInWindow(17, 9, 17), true);
    assert.equal(utcHourInWindow(8, 9, 17), false);
    assert.equal(utcHourInWindow(18, 9, 17), false);
  });
  it("atravessa meia-noite", () => {
    assert.equal(utcHourInWindow(23, 22, 6), true);
    assert.equal(utcHourInWindow(3, 22, 6), true);
    assert.equal(utcHourInWindow(10, 22, 6), false);
  });
});

describe("ruleWhenMatches", () => {
  const baseCtx = (over: Partial<RuleEvaluationContext> = {}): RuleEvaluationContext => ({
    country: "PT",
    device: "mobile",
    now: new Date("2026-06-15T14:30:00.000Z"),
    ...over,
  });

  it("país allow/deny", () => {
    assert.equal(
      ruleWhenMatches({ countries_allow: ["PT"] }, baseCtx({ country: "PT" })),
      true,
    );
    assert.equal(
      ruleWhenMatches({ countries_allow: ["US"] }, baseCtx({ country: "PT" })),
      false,
    );
    assert.equal(
      ruleWhenMatches({ countries_deny: ["PT"] }, baseCtx({ country: "PT" })),
      true,
    );
    assert.equal(
      ruleWhenMatches({ countries_deny: ["PT"] }, baseCtx({ country: "US" })),
      false,
    );
  });

  it("dispositivo", () => {
    assert.equal(ruleWhenMatches({ device: "mobile" }, baseCtx({ device: "mobile" })), true);
    assert.equal(ruleWhenMatches({ device: "mobile" }, baseCtx({ device: "tablet" })), true);
    assert.equal(ruleWhenMatches({ device: "desktop" }, baseCtx({ device: "mobile" })), false);
  });

  it("weekday UTC", () => {
    // 2026-06-15 é segunda (1)
    assert.equal(ruleWhenMatches({ weekdays_utc: [1] }, baseCtx()), true);
    assert.equal(ruleWhenMatches({ weekdays_utc: [0] }, baseCtx()), false);
  });

  it("cap cliques diários", () => {
    assert.equal(
      ruleWhenMatches({ max_rotator_clicks_today_utc: 100 }, baseCtx({ rotatorClicksTodayUtc: 50 })),
      true,
    );
    assert.equal(
      ruleWhenMatches({ max_rotator_clicks_today_utc: 100 }, baseCtx({ rotatorClicksTodayUtc: 100 })),
      false,
    );
  });
});

describe("evaluateRotatorRulesPolicy", () => {
  const ctx: RuleEvaluationContext = {
    country: "BR",
    device: "desktop",
    now: new Date("2026-01-10T12:00:00.000Z"),
  };

  it("primeira regra ganha — block", () => {
    const p: RotatorRulesPolicy = {
      version: 1,
      rules: [
        { when: { countries_deny: ["BR"] }, action: { type: "block" } },
        { when: {}, action: { type: "continue" } },
      ],
    };
    assert.deepEqual(evaluateRotatorRulesPolicy(p, ctx), { effect: "block" });
  });

  it("redirect", () => {
    const p: RotatorRulesPolicy = {
      version: 1,
      rules: [{ when: { device: "desktop" }, action: { type: "redirect", url: "https://exemplo.test/off" } }],
    };
    assert.deepEqual(evaluateRotatorRulesPolicy(p, ctx), {
      effect: "redirect",
      url: "https://exemplo.test/off",
    });
  });

  it("use_backup", () => {
    const p: RotatorRulesPolicy = {
      version: 1,
      rules: [{ when: {}, action: { type: "use_backup" } }],
    };
    assert.deepEqual(evaluateRotatorRulesPolicy(p, ctx), { effect: "use_backup" });
  });

  it("null policy → continue", () => {
    assert.deepEqual(evaluateRotatorRulesPolicy(null, ctx), { effect: "continue" });
  });
});

describe("regras de SO, browser, idioma e fuso", () => {
  const ctxBase: RuleEvaluationContext = {
    country: "US",
    device: "desktop",
    now: new Date("2026-06-15T14:30:00.000Z"), // segunda-feira, 14:30 UTC
    os: "ios",
    browser: "safari",
    language: "en",
  };
  const pol = (when: RotatorRulesPolicy["rules"][number]["when"]): RotatorRulesPolicy => ({
    version: 1,
    rules: [{ when, action: { type: "redirect", url: "https://offer.example/ios" } }],
  });
  const redirects = (p: RotatorRulesPolicy, c: Partial<RuleEvaluationContext> = {}) =>
    evaluateRotatorRulesPolicy(p, { ...ctxBase, ...c }).effect === "redirect";

  it("os_allow: coincide só com o SO da lista", () => {
    assert.equal(redirects(pol({ os_allow: ["ios", "macos"] })), true);
    assert.equal(redirects(pol({ os_allow: ["android"] })), false);
  });

  it("browser_allow e languages_allow", () => {
    assert.equal(redirects(pol({ browser_allow: ["chrome"] })), false);
    assert.equal(redirects(pol({ browser_allow: ["safari", "chrome"] })), true);
    assert.equal(redirects(pol({ languages_allow: ["pt", "es"] })), false);
    assert.equal(redirects(pol({ languages_allow: ["en"] })), true);
  });

  it("valor desconhecido não coincide com uma lista preenchida", () => {
    assert.equal(redirects(pol({ os_allow: ["ios"] }), { os: null }), false);
    assert.equal(redirects(pol({ browser_allow: ["chrome"] }), { browser: null }), false);
    assert.equal(redirects(pol({ languages_allow: ["en"] }), { language: null }), false);
  });

  it("listas vazias ou ausentes não restringem (compatível com regras antigas)", () => {
    assert.equal(redirects(pol({ os_allow: [] })), true);
    assert.equal(redirects(pol({ os_allow: [] }), { os: null, browser: null, language: null }), true);
    assert.equal(redirects(pol({ device: "desktop" }), { os: null }), true);
  });

  it("regras combinam em AND", () => {
    assert.equal(redirects(pol({ os_allow: ["ios"], languages_allow: ["pt"] })), false);
    assert.equal(redirects(pol({ os_allow: ["ios"], languages_allow: ["en"] })), true);
  });

  it("fuso horário: a janela local é aplicada (Nova Iorque 10:30 = 14:30 UTC)", () => {
    const window = pol({ hour_start_utc: 9, hour_end_utc: 11, timezone: "America/New_York" });
    assert.equal(redirects(window), true);
    const utcOnly = pol({ hour_start_utc: 9, hour_end_utc: 11 });
    assert.equal(redirects(utcOnly), false);
  });

  it("fuso e dias da semana: segunda-feira local (UTC+10 Sydney já é terça às 00:30)", () => {
    const monday = pol({ weekdays_utc: [1], timezone: "Australia/Sydney" });
    // 2026-06-15T14:30Z = 2026-06-16 00:30 em Sydney (terça)
    assert.equal(redirects(monday), false);
    const tuesday = pol({ weekdays_utc: [2], timezone: "Australia/Sydney" });
    assert.equal(redirects(tuesday), true);
  });

  it("janela que atravessa meia-noite no fuso local", () => {
    const night = pol({ hour_start_utc: 22, hour_end_utc: 6, timezone: "Europe/Lisbon" });
    // 14:30Z = 15:30 em Lisboa (verão) → fora da janela noturna
    assert.equal(redirects(night), false);
    const day = pol({ hour_start_utc: 9, hour_end_utc: 17, timezone: "Europe/Lisbon" });
    assert.equal(redirects(day), true);
  });

  it("sem fuso mantém UTC (regras antigas inalteradas)", () => {
    assert.equal(redirects(pol({ hour_start_utc: 14, hour_end_utc: 14 })), true);
    assert.equal(redirects(pol({ weekdays_utc: [1] })), true);
  });
});
