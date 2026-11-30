import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { rotatorRulesPolicySchema } from "./schema";

const wrap = (when: Record<string, unknown>) => ({
  version: 1,
  rules: [{ when, action: { type: "block" } }],
});

describe("rotatorRulesPolicySchema — novas condições", () => {
  it("aceita SO, browser, idioma e fuso válidos; normaliza idioma", () => {
    const r = rotatorRulesPolicySchema.safeParse(
      wrap({ os_allow: ["ios", "android"], browser_allow: ["safari"], languages_allow: ["PT", "en"], timezone: "Europe/Lisbon" }),
    );
    assert.equal(r.success, true);
    if (r.success) assert.deepEqual(r.data.rules[0]?.when.languages_allow, ["pt", "en"]);
  });

  it("recusa SO, browser e idioma fora do conjunto", () => {
    assert.equal(rotatorRulesPolicySchema.safeParse(wrap({ os_allow: ["symbian"] })).success, false);
    assert.equal(rotatorRulesPolicySchema.safeParse(wrap({ browser_allow: ["netscape"] })).success, false);
    assert.equal(rotatorRulesPolicySchema.safeParse(wrap({ languages_allow: ["português"] })).success, false);
  });

  it("recusa fuso inválido", () => {
    assert.equal(rotatorRulesPolicySchema.safeParse(wrap({ timezone: "Mars/Olympus" })).success, false);
    assert.equal(rotatorRulesPolicySchema.safeParse(wrap({ timezone: "" })).success, false);
  });

  it("políticas antigas (sem os novos campos) continuam válidas", () => {
    const legacy = wrap({ countries_allow: ["US"], device: "mobile", hour_start_utc: 9, hour_end_utc: 17, weekdays_utc: [1, 2] });
    assert.equal(rotatorRulesPolicySchema.safeParse(legacy).success, true);
  });

  it("chaves desconhecidas continuam a ser recusadas (strict)", () => {
    assert.equal(rotatorRulesPolicySchema.safeParse(wrap({ city_allow: ["Lisbon"] })).success, false);
  });

  it("não aceita regras por bot, crawler ou user-agent", () => {
    for (const when of [{ is_bot: true }, { crawler: "googlebot" }, { user_agent: "AdsBot" }, { bot: true }]) {
      assert.equal(rotatorRulesPolicySchema.safeParse(wrap(when)).success, false);
    }
  });
});
