import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isolatedLanderLookupFromPathname,
  isolatedPathKeyFromPathname,
  rehomeSnapshotTrackUrls,
} from "./isolatedLanderService";
import { pickPresellHeroImage } from "./presellHeroImage";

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

describe("rehomeSnapshotTrackUrls", () => {
  it("move o tracking da variante apex para o host servido", () => {
    const html = `<a href="https://marca.online/api/track/r/${ID}?gclid=1"></a><img src="https://marca.online/api/track/pixel/${ID}.gif"><a href="https://outro.com/api/track/r/x">`;
    const out = rehomeSnapshotTrackUrls(html, "www.marca.online");
    assert.ok(out.includes(`https://www.marca.online/api/track/r/${ID}?gclid=1`));
    assert.ok(out.includes(`https://www.marca.online/api/track/pixel/${ID}.gif`));
    assert.ok(out.includes("https://outro.com/api/track/r/x"));
    assert.equal(rehomeSnapshotTrackUrls(out, "www.marca.online"), out);
  });
});

describe("pickPresellHeroImage", () => {
  it("ignora URLs sem domínio real", () => {
    assert.equal(
      pickPresellHeroImage({ productImages: ["https://assets/social-default.png", "https://cdn.test/p.webp"] }),
      "https://cdn.test/p.webp",
    );
  });
});
