import test from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import type { Response } from "express";
import { respondSessionAuthError } from "./authenticate";
import { SessionRevokedError, SessionUserGoneError } from "../lib/workspaceSessionGuard";

function fakeRes() {
  const out: { status?: number; body?: { code?: string } } = {};
  const res = {
    status(code: number) {
      out.status = code;
      return res;
    },
    json(body: { code?: string }) {
      out.body = body;
      return res;
    },
  } as unknown as Response;
  return { res, out };
}

test("respondSessionAuthError: token inválido/expirado e sessão revogada → 401", () => {
  for (const err of [
    new jwt.JsonWebTokenError("invalid signature"),
    new jwt.TokenExpiredError("jwt expired", new Date()),
    new SessionUserGoneError(),
  ]) {
    const { res, out } = fakeRes();
    respondSessionAuthError(err, res);
    assert.equal(out.status, 401);
  }
  const { res, out } = fakeRes();
  respondSessionAuthError(new SessionRevokedError(), res);
  assert.equal(out.status, 401);
  assert.equal(out.body?.code, "SESSION_REVOKED");
});

test("respondSessionAuthError: falha de BD → 503 sem terminar a sessão", () => {
  const original = console.error;
  console.error = () => {};
  try {
    const { res, out } = fakeRes();
    respondSessionAuthError(new Error("Can't reach database server"), res);
    assert.equal(out.status, 503);
    assert.equal(out.body?.code, "AUTH_UNAVAILABLE");
  } finally {
    console.error = original;
  }
});

test("token de postback (URL colada nas redes) nunca autentica a API", async () => {
  const { createPostbackToken } = await import("../lib/postbackToken");
  const { authenticate } = await import("./authenticate");
  const token = createPostbackToken("00000000-0000-4000-8000-000000000001");
  assert.ok(token);
  const { res, out } = fakeRes();
  let nextCalled = false;
  await authenticate(
    { headers: { authorization: `Bearer ${token}` } } as never,
    res,
    () => {
      nextCalled = true;
    },
  );
  assert.equal(nextCalled, false);
  assert.equal(out.status, 401);
});

test("isApiSessionToken: sessão ou legado com exp", async () => {
  const { isApiSessionToken } = await import("../lib/jwt");
  assert.equal(isApiSessionToken({ purpose: "session" }), true);
  assert.equal(isApiSessionToken({ exp: 1_900_000_000 }), true);
  assert.equal(isApiSessionToken({ purpose: "postback" }), false);
  assert.equal(isApiSessionToken({}), false);
});
