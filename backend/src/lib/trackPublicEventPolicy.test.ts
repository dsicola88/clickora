import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isForbiddenPublicTrackEventType } from "./trackPublicEventPolicy";

describe("POST /track/event público", () => {
  it("bloqueia conversion, sale, lead e click (CORS aberto)", () => {
    assert.equal(isForbiddenPublicTrackEventType("conversion"), true);
    assert.equal(isForbiddenPublicTrackEventType("sale"), true);
  });

  it("permite só pageview e impression", () => {
    assert.equal(isForbiddenPublicTrackEventType("pageview"), false);
    assert.equal(isForbiddenPublicTrackEventType("impression"), false);
    assert.equal(isForbiddenPublicTrackEventType("lead"), true);
    assert.equal(isForbiddenPublicTrackEventType("click"), true);
  });
});
