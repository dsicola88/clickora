import test from "node:test";
import assert from "node:assert/strict";
import { storedConversionStatus } from "./conversionStoredStatus";

test("venda real mantém o estado de origem", () => {
  assert.equal(storedConversionStatus("approved", false), "approved");
  assert.equal(storedConversionStatus("pending", false), "pending");
});

test("venda de teste nunca fica approved nem pending (fora dos totais)", () => {
  assert.equal(storedConversionStatus("approved", true), "test_sale");
  assert.equal(storedConversionStatus("pending", true), "test_sale");
});
