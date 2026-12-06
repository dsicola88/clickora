import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveMccCustomerSelection } from "./googleAdsMccSelection";

describe("resolveMccCustomerSelection", () => {
  it("MCC sem contas vinculadas explica que falta ligar a conta de anúncios", () => {
    const out = resolveMccCustomerSelection({
      selectedId: "4594388705",
      selectedKind: "manager",
      childIds: [],
    });
    assert.equal(out.ok, false);
    if (!out.ok) {
      assert.match(out.detail, /não tem nenhuma conta de anúncios vinculada/);
      assert.equal(out.loginCustomerId, "4594388705");
    }
  });

  it("MCC com uma conta cliente passa a ler essa conta", () => {
    const out = resolveMccCustomerSelection({
      selectedId: "4594388705",
      selectedKind: "manager",
      childIds: ["1112223333"],
    });
    assert.deepEqual(out, {
      ok: true,
      customerId: "1112223333",
      loginCustomerId: "4594388705",
    });
  });

  it("MCC com várias contas não escolhe a primeira em silêncio", () => {
    const out = resolveMccCustomerSelection({
      selectedId: "4594388705",
      selectedKind: "manager",
      childIds: ["111", "222"],
    });
    assert.equal(out.ok, false);
    if (!out.ok) assert.match(out.detail, /várias contas/);
  });

  it("conta directa não é tratada como MCC", () => {
    const out = resolveMccCustomerSelection({
      selectedId: "111",
      selectedKind: "direct",
      childIds: [],
    });
    assert.deepEqual(out, { ok: true, customerId: "111", loginCustomerId: null });
  });
});
