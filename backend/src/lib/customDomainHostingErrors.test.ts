import test from "node:test";
import assert from "node:assert/strict";
import { friendlyHostingError } from "./customDomainHostingErrors";

const LEAKS = /VERCEL|TOKEN|PROJECT_ID|HTTP \d{3}|undefined|\[object/i;

test("nunca expõe variáveis de ambiente, códigos HTTP nem texto cru em nenhuma ação", () => {
  const raws = [
    "Vercel HTTP 403",
    "Invalid token. Confirme VERCEL_TOKEN",
    "Error: fetch failed",
    undefined,
    null,
    "",
    "Cannot read properties of undefined",
  ];
  for (const action of ["add", "verify", "remove"] as const) {
    for (const raw of raws) {
      const msg = friendlyHostingError(raw, action);
      assert.ok(msg.length > 20, `mensagem vazia (${action}/${String(raw)})`);
      assert.doesNotMatch(msg, LEAKS, `${action}/${String(raw)}: ${msg}`);
    }
  }
});

test("timeout é traduzido para pedir nova tentativa", () => {
  for (const raw of ["Pedido à Vercel expirou (timeout). Tente de novo.", "request timed out", "AbortError"]) {
    assert.match(friendlyHostingError(raw, "add"), /demorou a responder/);
  }
});

test("domínio já usado noutro projeto: orienta o subscritor (adicionar/verificar), não na remoção", () => {
  const raw = "Domain is already in use by another project";
  assert.match(friendlyHostingError(raw, "add"), /outro projeto de alojamento/);
  assert.match(friendlyHostingError(raw, "verify"), /outro projeto de alojamento/);
  assert.doesNotMatch(friendlyHostingError(raw, "remove"), /outro projeto/);
});

test("hostname inválido só é interpretado ao adicionar", () => {
  assert.match(friendlyHostingError("Invalid domain name", "add"), /não foi aceite/);
  assert.doesNotMatch(friendlyHostingError("Invalid domain name", "verify"), /não foi aceite/);
});

test("mensagens genéricas por ação são distintas e acionáveis", () => {
  const add = friendlyHostingError("boom", "add");
  const verify = friendlyHostingError("boom", "verify");
  const remove = friendlyHostingError("boom", "remove");
  assert.notEqual(add, verify);
  assert.notEqual(verify, remove);
  assert.match(verify, /DNS/);
  assert.match(add, /suporte/);
});
