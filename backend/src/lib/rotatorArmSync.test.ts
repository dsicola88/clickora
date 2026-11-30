import assert from "node:assert/strict";
import test from "node:test";
import { planArmSync } from "./rotatorArmSync";

const arm = (destinationUrl: string, orderIndex = 0) => ({ destinationUrl, orderIndex });

test("mesmos destinos: mantém todos, não cria nem apaga", () => {
  const plan = planArmSync(
    [
      { id: "1", destinationUrl: "https://o.test/a" },
      { id: "2", destinationUrl: "https://o.test/b" },
    ],
    [arm("https://o.test/b", 0), arm("https://o.test/a", 1)],
  );
  assert.deepEqual(
    plan.keep.map((k) => [k.id, k.data.orderIndex]),
    [
      ["2", 0],
      ["1", 1],
    ],
  );
  assert.equal(plan.create.length, 0);
  assert.equal(plan.deleteIds.length, 0);
});

test("destino novo cria; destino removido apaga; outro continua", () => {
  const plan = planArmSync(
    [
      { id: "1", destinationUrl: "https://o.test/a" },
      { id: "2", destinationUrl: "https://o.test/b" },
    ],
    [arm("https://o.test/a"), arm("https://o.test/c", 1)],
  );
  assert.deepEqual(plan.keep.map((k) => k.id), ["1"]);
  assert.deepEqual(plan.create.map((c) => c.destinationUrl), ["https://o.test/c"]);
  assert.deepEqual(plan.deleteIds, ["2"]);
});

test("URLs repetidos casam um a um, pela ordem", () => {
  const plan = planArmSync(
    [
      { id: "1", destinationUrl: "https://o.test/a" },
      { id: "2", destinationUrl: "https://o.test/a" },
    ],
    [arm("https://o.test/a"), arm("https://o.test/a", 1), arm("https://o.test/a", 2)],
  );
  assert.deepEqual(plan.keep.map((k) => k.id), ["1", "2"]);
  assert.equal(plan.create.length, 1);
  assert.equal(plan.deleteIds.length, 0);
});

test("espaços nas pontas do URL não quebram a identidade", () => {
  const plan = planArmSync([{ id: "1", destinationUrl: " https://o.test/a " }], [arm("https://o.test/a")]);
  assert.deepEqual(plan.keep.map((k) => k.id), ["1"]);
});

test("lista vazia de existentes: tudo é criado", () => {
  const plan = planArmSync([], [arm("https://o.test/a"), arm("https://o.test/b", 1)]);
  assert.equal(plan.keep.length, 0);
  assert.equal(plan.create.length, 2);
});
