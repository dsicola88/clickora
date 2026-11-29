import assert from "node:assert/strict";
import { test } from "node:test";
import type { Request, Response } from "express";
import { errorHandler } from "./errorHandler";

function run(err: Error) {
  let status = 0;
  let body: unknown;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(b: unknown) {
      body = b;
      return this;
    },
  } as unknown as Response;
  const req = { headers: {}, method: "POST", originalUrl: "/api/track/postback" } as unknown as Request;
  const origError = console.error;
  console.error = () => {};
  try {
    errorHandler(err, req, res, () => {});
  } finally {
    console.error = origError;
  }
  return { status, body };
}

test("JSON malformado (body-parser) devolve 400, não 500", () => {
  const err = Object.assign(new SyntaxError("Unexpected token"), { status: 400, expose: true, type: "entity.parse.failed" });
  assert.equal(run(err).status, 400);
});

test("erro interno com status não exposto continua 500", () => {
  const err = Object.assign(new Error("boom"), { status: 400 });
  assert.equal(run(err).status, 500);
});

test("corpo demasiado grande continua 413", () => {
  const err = Object.assign(new Error("too large"), { status: 413, expose: true, type: "entity.too.large" });
  assert.equal(run(err).status, 413);
});
