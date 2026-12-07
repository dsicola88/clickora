import assert from "node:assert/strict";
import test from "node:test";
import { timeframeSpanMonths } from "./userKeywordPlanner";

test("last_1 pede 12 meses de série para o KPI usar o último mês publicado", () => {
  assert.equal(timeframeSpanMonths("last_1"), 11);
  assert.equal(timeframeSpanMonths("last_12"), 11);
  assert.equal(timeframeSpanMonths("default"), 11);
  assert.equal(timeframeSpanMonths("last_24"), 23);
  assert.equal(timeframeSpanMonths("last_36"), 35);
  assert.equal(timeframeSpanMonths("all_available"), 47);
});
