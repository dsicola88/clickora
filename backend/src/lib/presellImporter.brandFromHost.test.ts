import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { brandFromHostname } from "./presellImporter.js";

describe("brandFromHostname", () => {
  it("remove prefixos de marketing de domínios de vendas", () => {
    assert.equal(brandFromHostname("tryvisivra.com"), "Visivra");
    assert.equal(brandFromHostname("www.getsightcare.com"), "Sightcare");
    assert.equal(brandFromHostname("buyprostadine-official.com"), "Prostadine");
    assert.equal(brandFromHostname("ordermitolyn.com"), "Mitolyn");
  });

  it("mantém nomes curtos ou sem prefixo", () => {
    assert.equal(brandFromHostname("melaramax.com"), "Melaramax");
    assert.equal(brandFromHostname("getty.com"), "Getty");
    assert.equal(brandFromHostname("theragun.com"), "Theragun");
    assert.equal(brandFromHostname("store.com"), "Store");
    assert.equal(brandFromHostname(""), "Produto");
  });
});
