import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hotmartActivationDecision, hotmartNonActiveDecision, hotmartTokenMatches } from "./webhook.controller";

describe("hotmartNonActiveDecision", () => {
  const base = { mapMissWithConfiguredMap: false, eventPlanId: "plan_monthly" };

  it("cancelamento do mensal antigo após upgrade para anual não toca a assinatura", () => {
    const d = hotmartNonActiveDecision({ ...base, current: { planId: "plan_annual", status: "active" } });
    assert.deepEqual(d, { apply: false, reason: "plan_mismatch" });
  });

  it("reembolso de produto fora do mapa é ignorado", () => {
    const d = hotmartNonActiveDecision({
      ...base,
      mapMissWithConfiguredMap: true,
      current: { planId: "plan_monthly", status: "active" },
    });
    assert.deepEqual(d, { apply: false, reason: "plan_map_miss" });
  });

  it("mesmo plano → aplica", () => {
    const d = hotmartNonActiveDecision({ ...base, current: { planId: "plan_monthly", status: "active" } });
    assert.deepEqual(d, { apply: true });
  });

  it("sem assinatura ou conta suspensa → ignora", () => {
    assert.deepEqual(hotmartNonActiveDecision({ ...base, current: null }), {
      apply: false,
      reason: "no_subscription",
    });
    assert.deepEqual(
      hotmartNonActiveDecision({ ...base, current: { planId: "plan_monthly", status: "suspended" } }),
      { apply: false, reason: "subscription_suspended" },
    );
  });
});

describe("hotmartTokenMatches", () => {
  it("compara em tempo constante e recusa comprimentos diferentes / ausente", () => {
    assert.equal(hotmartTokenMatches("segredo-123", "segredo-123"), true);
    assert.equal(hotmartTokenMatches("segredo-124", "segredo-123"), false);
    assert.equal(hotmartTokenMatches("segredo", "segredo-123"), false);
    assert.equal(hotmartTokenMatches(null, "segredo-123"), false);
  });
});

describe("hotmartActivationDecision", () => {
  const monthlyEnd = new Date("2026-12-29T00:00:00Z");
  const annualEnd = new Date("2027-11-29T00:00:00Z");
  const incomingMonthly = { planId: "plan_monthly", planType: "monthly", endsAt: monthlyEnd };

  it("conta suspensa pelo admin não é reactivada por compra aprovada", () => {
    const d = hotmartActivationDecision({
      current: { planId: "plan_monthly", planType: "monthly", status: "suspended", endsAt: null },
      incoming: incomingMonthly,
    });
    assert.deepEqual(d, { apply: false, reason: "subscription_suspended" });
  });

  it("recorrência do mensal após upgrade para anual não baixa o plano", () => {
    const d = hotmartActivationDecision({
      current: { planId: "plan_annual", planType: "annual", status: "active", endsAt: annualEnd },
      incoming: incomingMonthly,
    });
    assert.equal(d.apply, true);
    if (d.apply) {
      assert.equal(d.planId, "plan_annual");
      assert.equal(d.endsAt?.getTime(), annualEnd.getTime());
      assert.equal(d.kept_current_plan, true);
    }
  });

  it("compra de plano inferior com fim mais tarde aplica-se (cliente pagou esse plano)", () => {
    const d = hotmartActivationDecision({
      current: {
        planId: "plan_annual",
        planType: "annual",
        status: "active",
        endsAt: new Date("2026-12-01T00:00:00Z"),
      },
      incoming: incomingMonthly,
    });
    assert.equal(d.apply && d.planId, "plan_monthly");
  });

  it("assinatura cancelada ou expirada é reactivada pela compra", () => {
    const d = hotmartActivationDecision({
      current: { planId: "plan_annual", planType: "annual", status: "canceled", endsAt: annualEnd },
      incoming: incomingMonthly,
    });
    assert.equal(d.apply && d.planId, "plan_monthly");
  });

  it("primeira compra cria o plano comprado", () => {
    const d = hotmartActivationDecision({ current: null, incoming: incomingMonthly });
    assert.equal(d.apply && d.planId, "plan_monthly");
  });
});
