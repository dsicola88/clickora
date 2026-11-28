import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { txtVerificationFromResolvers, type TxtResolver } from "./customDomainDns.js";

const NAME = "_dclickora-verify.wellvora.blog";
const EXPECTED = "dclickora-verification=abc123";

function answers(value: string[][] | Error): TxtResolver {
  return {
    async resolveTxt() {
      if (value instanceof Error) throw value;
      return value;
    },
  };
}

function err(code: string): Error {
  return Object.assign(new Error(code), { code });
}

describe("txtVerificationFromResolvers", () => {
  it("resolver do sistema com cache negativa antiga → servidor público encontra o TXT", async () => {
    const r = await txtVerificationFromResolvers(NAME, EXPECTED, [
      answers(err("ENODATA")),
      answers([[EXPECTED]]),
    ]);
    assert.equal(r, "match");
  });

  it("aceita TXT com aspas à volta", async () => {
    const r = await txtVerificationFromResolvers(NAME, EXPECTED, [answers([[`"${EXPECTED}"`]])]);
    assert.equal(r, "match");
  });

  it("registo realmente ausente em todos os resolvers → no_match", async () => {
    const r = await txtVerificationFromResolvers(NAME, EXPECTED, [
      answers(err("ENODATA")),
      answers(err("ENOTFOUND")),
    ]);
    assert.equal(r, "no_match");
  });

  it("TXT com outro valor → no_match", async () => {
    const r = await txtVerificationFromResolvers(NAME, EXPECTED, [answers([["dclickora-verification=outro"]])]);
    assert.equal(r, "no_match");
  });

  it("falha do resolver (SERVFAIL) em todos → resolver_error, não 'falta o registo'", async () => {
    const r = await txtVerificationFromResolvers(NAME, EXPECTED, [
      answers(err("ESERVFAIL")),
      answers(err("ETIMEOUT")),
    ]);
    assert.equal(r, "resolver_error");
  });

  it("um resolver responde sem o registo e o outro falha → no_match (há resposta válida)", async () => {
    const r = await txtVerificationFromResolvers(NAME, EXPECTED, [
      answers(err("ENODATA")),
      answers(err("ETIMEOUT")),
    ]);
    assert.equal(r, "no_match");
  });
});
