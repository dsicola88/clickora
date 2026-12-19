import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isolatedLanderLookupFromPathname,
  isolatedPathKeyFromPathname,
} from "./isolatedLanderService";

const ID = "5f481f91-493a-46c8-9eaa-f1c29bfda675";

describe("isolatedLanderLookupFromPathname", () => {
  it("raiz, slug, /p/:id e /l/:id resolvem a mesma presell", () => {
    assert.deepEqual(isolatedLanderLookupFromPathname("/"), { kind: "root" });
    assert.deepEqual(isolatedLanderLookupFromPathname("/e2e-apex-715217"), {
      kind: "slug",
      slug: "e2e-apex-715217",
      pathKey: "e2e-apex-715217",
    });
    assert.deepEqual(isolatedLanderLookupFromPathname(`/p/${ID}`), {
      kind: "id",
      id: ID,
      pathKey: ID,
    });
    assert.deepEqual(isolatedLanderLookupFromPathname(`/l/${ID}?gclid=abc`), {
      kind: "id",
      id: ID,
      pathKey: ID,
    });
    assert.equal(isolatedPathKeyFromPathname(`/p/${ID}`), ID);
  });

  it("caminho desconhecido não vira slug da raiz", () => {
    assert.equal(isolatedLanderLookupFromPathname("/p/").kind, "slug");
    assert.equal(isolatedLanderLookupFromPathname("/foo/bar").kind, "none");
  });
});
