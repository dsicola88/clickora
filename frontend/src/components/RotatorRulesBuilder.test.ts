import { describe, expect, it } from "vitest";
import {
  countPolicyRules,
  draftsToPolicy,
  emptyRuleDraft,
  isValidRuleTimeZone,
  policyToDrafts,
  validateRuleDrafts,
} from "@/components/RotatorRulesBuilder";

describe("RotatorRulesBuilder policy roundtrip", () => {
  it("draftsToPolicy → policyToDrafts preserva geo e acção", () => {
    const drafts = [
      {
        ...emptyRuleDraft(),
        name: "US only",
        countries_allow: "US, CA",
        device: "mobile" as const,
        action: "block" as const,
      },
    ];
    const policy = draftsToPolicy(drafts);
    expect(policy?.version).toBe(1);
    expect(policy?.rules[0]?.when.countries_allow).toEqual(["US", "CA"]);
    expect(policy?.rules[0]?.action).toEqual({ type: "block" });
    const back = policyToDrafts(policy);
    expect(back[0]?.countries_allow).toContain("US");
    expect(back[0]?.action).toBe("block");
  });

  it("redirect sem URL é ignorado", () => {
    const drafts = [
      {
        ...emptyRuleDraft(),
        action: "redirect" as const,
        redirect_url: "not-a-url",
      },
    ];
    expect(draftsToPolicy(drafts)).toBeNull();
  });

  it("SO, browser, idioma, fuso, janela e dias fazem roundtrip sem perda", () => {
    const drafts = [
      {
        ...emptyRuleDraft(),
        os_allow: ["ios" as const, "android" as const],
        browser_allow: ["safari" as const],
        languages_allow: "PT, en",
        timezone: "Europe/Lisbon",
        hour_start: "9",
        hour_end: "18",
        weekdays: [5, 1, 1],
        action: "redirect" as const,
        redirect_url: "https://offer.example/ios",
      },
    ];
    const policy = draftsToPolicy(drafts);
    expect(policy?.rules[0]?.when).toEqual({
      os_allow: ["ios", "android"],
      browser_allow: ["safari"],
      languages_allow: ["pt", "en"],
      timezone: "Europe/Lisbon",
      hour_start_utc: 9,
      hour_end_utc: 18,
      weekdays_utc: [1, 5],
    });
    const back = policyToDrafts(policy)[0];
    expect(back?.os_allow).toEqual(["ios", "android"]);
    expect(back?.browser_allow).toEqual(["safari"]);
    expect(back?.languages_allow).toBe("pt, en");
    expect(back?.timezone).toBe("Europe/Lisbon");
    expect(back?.hour_start).toBe("9");
    expect(back?.hour_end).toBe("18");
    expect(back?.weekdays).toEqual([1, 5]);
  });

  it("uma política antiga com horas e dias não os perde ao reabrir no visual", () => {
    const legacy = {
      version: 1,
      rules: [
        {
          when: { hour_start_utc: 22, hour_end_utc: 6, weekdays_utc: [0, 6] },
          action: { type: "block" },
        },
      ],
    };
    const back = policyToDrafts(legacy);
    expect(back[0]?.hour_start).toBe("22");
    expect(back[0]?.hour_end).toBe("6");
    expect(back[0]?.weekdays).toEqual([0, 6]);
    expect(draftsToPolicy(back)?.rules[0]?.when).toEqual(legacy.rules[0]?.when);
  });

  it("ignora valores de SO e browser fora do conjunto ao ler", () => {
    const back = policyToDrafts({
      version: 1,
      rules: [{ when: { os_allow: ["ios", "symbian"], browser_allow: ["netscape"] }, action: { type: "continue" } }],
    });
    expect(back[0]?.os_allow).toEqual(["ios"]);
    expect(back[0]?.browser_allow).toEqual([]);
  });

  it("valida janela incompleta, fuso inválido e idioma mal formado", () => {
    const base = emptyRuleDraft();
    expect(validateRuleDrafts([{ ...base, hour_start: "9" }])).toBe("pages.rotators.toastRuleHours");
    expect(validateRuleDrafts([{ ...base, hour_start: "9", hour_end: "25" }])).toBe("pages.rotators.toastRuleHours");
    expect(validateRuleDrafts([{ ...base, timezone: "Mars/Olympus" }])).toBe("pages.rotators.toastRuleTimezone");
    expect(validateRuleDrafts([{ ...base, languages_allow: "pt, português" }])).toBe("pages.rotators.toastRuleLanguages");
    expect(validateRuleDrafts([{ ...base, hour_start: "0", hour_end: "23", timezone: "America/New_York", languages_allow: "pt" }])).toBeNull();
    expect(validateRuleDrafts([emptyRuleDraft()])).toBeNull();
  });

  it("isValidRuleTimeZone aceita IANA e recusa nomes inventados", () => {
    expect(isValidRuleTimeZone("America/New_York")).toBe(true);
    expect(isValidRuleTimeZone("UTC")).toBe(true);
    expect(isValidRuleTimeZone("Mars/Olympus")).toBe(false);
    expect(isValidRuleTimeZone("")).toBe(false);
  });

  it("countPolicyRules conta regras e devolve 0 para valores ausentes ou desconhecidos", () => {
    expect(countPolicyRules(null)).toBe(0);
    expect(countPolicyRules(undefined)).toBe(0);
    expect(countPolicyRules("x")).toBe(0);
    expect(countPolicyRules({ version: 2, rules: [{}] })).toBe(0);
    expect(countPolicyRules({ version: 1, rules: "no" })).toBe(0);
    expect(countPolicyRules({ version: 1, rules: [] })).toBe(0);
    expect(countPolicyRules({ version: 1, rules: [{}, {}] })).toBe(2);
  });
});
