import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { affiliateWebhookMemberView } from "./affiliateWebhookMemberView";

const base = {
  sale_notify_email: "alertas@example.com",
  sale_chime: "kaching",
  fallback_account_email: "dono@example.com",
  smtp_configured: true,
};

describe("vista do webhook para membros", () => {
  it("não expõe nenhum URL com token de postback", () => {
    const view = affiliateWebhookMemberView(base);
    assert.equal(view.hook_url, null);
    assert.equal(view.funnel, null);
    assert.equal(view.buygoods_funnel_pixels, null);
    assert.equal(view.secrets_visible, false);
    assert.equal(view.hook_configured, true);
  });

  it("mantém a configuração não sensível", () => {
    const view = affiliateWebhookMemberView(base);
    assert.equal(view.sale_notify_email, "alertas@example.com");
    assert.equal(view.sale_chime, "kaching");
    assert.equal(view.fallback_account_email, "dono@example.com");
    assert.equal(view.smtp_configured, true);
  });

  it("a resposta serializada não contém 'token='", () => {
    const json = JSON.stringify(affiliateWebhookMemberView(base));
    assert.equal(json.includes("token="), false);
  });
});
