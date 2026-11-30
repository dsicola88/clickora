import assert from "node:assert/strict";
import test from "node:test";
import { createInvalidPolicyWarner } from "./invalidPolicyWarn";

test("avisa uma vez por rotador e não repete", () => {
  const calls: Array<Record<string, unknown>> = [];
  const warn = createInvalidPolicyWarner((_m, meta) => calls.push(meta));
  assert.equal(warn("r1", "bad"), true);
  assert.equal(warn("r1", "bad"), false);
  assert.equal(warn("r2", "bad"), true);
  assert.deepEqual(
    calls.map((c) => c.rotatorId),
    ["r1", "r2"],
  );
});

test("o motivo é truncado e não inclui dados do visitante", () => {
  const calls: Array<Record<string, unknown>> = [];
  const warn = createInvalidPolicyWarner((_m, meta) => calls.push(meta));
  warn("r1", "x".repeat(1000));
  assert.equal(String(calls[0].issue).length, 200);
  assert.deepEqual(Object.keys(calls[0]).sort(), ["issue", "rotatorId"]);
});
