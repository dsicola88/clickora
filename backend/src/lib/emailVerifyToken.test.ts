import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { isApiSessionToken } from "./jwt";

describe("confirmação de e-mail", () => {
  it("token email_verify nunca autentica a API", () => {
    assert.equal(isApiSessionToken({ purpose: "email_verify", exp: 9999999999 }), false);
    assert.equal(isApiSessionToken({ purpose: "session", exp: 9999999999 }), true);
  });

  it("verify-email exige purpose email_verify e e-mail igual ao do token", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "controllers", "auth.controller.ts"), "utf8");
    assert.match(src, /payload\.purpose !== "email_verify"/);
    assert.match(src, /user\.email !== payload\.email/);
  });
});
