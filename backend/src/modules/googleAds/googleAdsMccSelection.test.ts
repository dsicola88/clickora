import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assembleVisibleGoogleAdsAccounts,
  chooseAdsAccount,
  clientAccountFromCustomerClientRow,
  resolveMccCustomerSelection,
  savedCustomerBelongsToAuthorization,
} from "./googleAdsMccSelection";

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

  it("conta gravada que o login novo não vê deixa de ser a conta escolhida", () => {
    assert.equal(
      savedCustomerBelongsToAuthorization({
        savedCustomerId: "1608280409",
        accessibleIds: ["4594388705"],
        probedKind: "unknown",
      }),
      false,
    );
  });

  it("conta que o Google listou mantém-se mesmo se o probe ainda não a descreveu", () => {
    assert.equal(
      savedCustomerBelongsToAuthorization({
        savedCustomerId: "1608280409",
        accessibleIds: ["4594388705", "1608280409"],
        probedKind: "unknown",
      }),
      true,
    );
  });

  it("conta directa já lida por esta autorização mantém-se", () => {
    assert.equal(
      savedCustomerBelongsToAuthorization({
        savedCustomerId: "1608280409",
        accessibleIds: ["4594388705"],
        probedKind: "direct",
      }),
      true,
    );
  });

  it("lê a conta filha pelo id numérico e ignora a própria MCC", () => {
    assert.equal(clientAccountFromCustomerClientRow({ customer_client: { id: 4594388705, level: 0, manager: true } }, "4594388705"), null);
    assert.deepEqual(
      clientAccountFromCustomerClientRow(
        { customerClient: { id: "1112223333", descriptiveName: "Loja", level: 1, manager: false } },
        "4594388705",
      ),
      { id: "1112223333", name: "Loja", managerId: "4594388705" },
    );
  });

  it("mostra a MCC e as contas de anúncios vinculadas, sem repetir a própria MCC", () => {
    const accounts = assembleVisibleGoogleAdsAccounts({
      probed: [
        { id: "4594388705", name: "Gestora", kind: "manager" },
        { id: "1608280409", name: "1608280409", kind: "unknown" },
      ],
      children: [
        { id: "1112223333", name: "Loja", managerId: "4594388705" },
        { id: "4594388705", name: "Gestora", managerId: "4594388705" },
        { id: "4445556666", name: "Outra", managerId: "4594388705" },
      ],
    });
    assert.deepEqual(accounts, [
      { id: "4594388705", name: "Gestora", role: "manager", manager_id: null },
      { id: "1112223333", name: "Loja", role: "client", manager_id: "4594388705" },
      { id: "4445556666", name: "Outra", role: "client", manager_id: "4594388705" },
    ]);
  });

  it("várias contas ficam para o afiliado escolher", () => {
    const out = chooseAdsAccount({
      savedCustomerId: null,
      clientIds: ["111", "222"],
      managerId: "4594388705",
    });
    assert.equal(out.action, "ask");
    if (out.action === "ask") assert.deepEqual(out.customerIds, ["111", "222"]);
  });

  it("uma só conta pode ser integrada sem pergunta", () => {
    assert.deepEqual(
      chooseAdsAccount({ savedCustomerId: null, clientIds: ["111"], managerId: "4594388705" }),
      { action: "use", customerId: "111", loginCustomerId: "4594388705" },
    );
  });

  it("a conta já escolhida mantém-se mesmo que existam outras", () => {
    assert.deepEqual(
      chooseAdsAccount({ savedCustomerId: "222", clientIds: ["111", "222"], managerId: null }),
      { action: "use", customerId: "222", loginCustomerId: null },
    );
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
