import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { appendClickIdToAffiliateUrl, appendParentClickIdToLanderUrl } from "./appendClickIdToUrl";

describe("appendClickIdToAffiliateUrl", () => {
  const uuid = "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee";

  it("ClickBank: o tid leva o UUID sem hífens (a ClickBank descarta hífens) e clickora_click_id leva o UUID inteiro", () => {
    const real = "16CC1494-8332-4BD5-B869-B97357194F12";
    for (const url of ["https://aff.vendor.hop.clickbank.net/?x=1", "https://aff.vendor.hop.clickbank.net"]) {
      const u = new URL(appendClickIdToAffiliateUrl(url, real));
      assert.equal(u.searchParams.get("tid"), "16cc149483324bd5b869b97357194f12");
      assert.match(u.searchParams.get("tid") ?? "", /^[0-9a-z_]{1,100}$/);
      assert.equal(u.searchParams.get("clickora_click_id"), real);
    }
    const fromCb = new URL(appendClickIdToAffiliateUrl("https://offer.test/x", uuid, "ClickBank"));
    assert.equal(fromCb.searchParams.get("tid"), "aaaaaaaabbbb4cccddddeeeeeeeeeeee");
  });

  it("outras redes continuam a receber o UUID com hífens", () => {
    const u = new URL(appendClickIdToAffiliateUrl("https://x.warriorplus.com/o2/a/b/0", uuid));
    assert.equal(u.searchParams.get("tid"), uuid);
  });

  it("em domínio desconhecido escreve subid + subid1 + subid2", () => {
    const out = appendClickIdToAffiliateUrl("https://offer.test/buy?a=1", uuid);
    const u = new URL(out);
    assert.equal(u.searchParams.get("a"), "1");
    assert.equal(u.searchParams.get("clickora_click_id"), uuid);
    assert.equal(u.searchParams.get("subid"), uuid);
    assert.equal(u.searchParams.get("subid1"), uuid);
    assert.equal(u.searchParams.get("subid2"), uuid);
    assert.equal(u.searchParams.get("cid"), null);
    assert.equal(u.searchParams.get("sub3"), null);
    assert.equal(u.searchParams.get("s1"), null);
  });

  it("um hop MaxWeb num domínio próprio recebe subid e subid2", () => {
    const out = appendClickIdToAffiliateUrl("https://mwebkivo.com/go?a=1", uuid);
    const u = new URL(out);
    assert.equal(u.searchParams.get("subid"), uuid);
    assert.equal(u.searchParams.get("subid2"), uuid);
    assert.equal(u.searchParams.get("clickora_click_id"), uuid);
    assert.equal(u.searchParams.get("cid"), null);
  });

  it("MaxWeb sobrescreve subid não-UUID (id do path) e preenche subid2", () => {
    const out = appendClickIdToAffiliateUrl("https://mwebkivo.com/12679/3986/2/?subid=3986", uuid);
    const u = new URL(out);
    assert.equal(u.searchParams.get("subid"), uuid);
    assert.equal(u.searchParams.get("subid2"), uuid);
  });

  it("Digistore recebe cid e sid1, não subid", () => {
    const out = appendClickIdToAffiliateUrl("https://www.digistore24.com/redir/x/y/?a=1", uuid);
    const u = new URL(out);
    assert.equal(u.searchParams.get("cid"), uuid);
    assert.equal(u.searchParams.get("sid1"), uuid);
    assert.equal(u.searchParams.get("clickora_click_id"), uuid);
    assert.equal(u.searchParams.get("subid"), null);
    assert.equal(u.searchParams.get("sub3"), null);
  });

  it("não substitui cid já definido e ainda preenche sid1", () => {
    const out = appendClickIdToAffiliateUrl(
      "https://www.digistore24.com/redir/x/y/?cid=OTHER_TRACKER_TOKEN",
      uuid,
    );
    const u = new URL(out);
    assert.equal(u.searchParams.get("cid"), "OTHER_TRACKER_TOKEN");
    assert.equal(u.searchParams.get("sid1"), uuid);
    assert.equal(u.searchParams.get("clickora_click_id"), uuid);
  });

  it("BuyGoods recebe subid + subid2 e não cid", () => {
    const out = appendClickIdToAffiliateUrl("https://www.buygoods.com/x?cid=OTHER", uuid);
    const u = new URL(out);
    assert.equal(u.searchParams.get("cid"), "OTHER");
    assert.equal(u.searchParams.get("subid"), uuid);
    assert.equal(u.searchParams.get("subid2"), uuid);
    assert.equal(u.searchParams.get("sub3"), null);
  });

  it("platform explícita isola SmartAdv num host desconhecido", () => {
    const out = appendClickIdToAffiliateUrl("https://offer.test/go", uuid, "SmartAdv");
    const u = new URL(out);
    assert.equal(u.searchParams.get("sub3"), uuid);
    assert.equal(u.searchParams.get("cid"), null);
    assert.equal(u.searchParams.get("subid"), null);
  });

  it("platform Monetizze/Braip/AdCombo escreve macros documentadas no hoplink", () => {
    const mon = new URL(appendClickIdToAffiliateUrl("https://go.monetizze.com.br/x", uuid, "Monetizze"));
    assert.equal(mon.searchParams.get("src"), uuid);
    assert.equal(mon.searchParams.get("sck"), uuid);
    assert.equal(mon.searchParams.get("subid"), null);

    const braip = new URL(appendClickIdToAffiliateUrl("https://ev.braip.com/x", uuid, "Braip"));
    assert.equal(braip.searchParams.get("xcod"), uuid);
    assert.equal(braip.searchParams.get("subid"), null);

    const adcombo = new URL(appendClickIdToAffiliateUrl("https://ads.adcombo.com/x", uuid, "AdCombo"));
    assert.equal(adcombo.searchParams.get("clickid"), uuid);
    assert.equal(adcombo.searchParams.get("subid"), null);
  });

  it("host BR/CPA detecta rede sem platform explícita", () => {
    const mon = new URL(appendClickIdToAffiliateUrl("https://go.monetizze.com.br/check/ABC", uuid));
    assert.equal(mon.searchParams.get("src"), uuid);
    assert.equal(mon.searchParams.get("sck"), uuid);
    assert.equal(mon.searchParams.get("subid"), null);

    const braip = new URL(appendClickIdToAffiliateUrl("https://ev.braip.com/track/1", uuid));
    assert.equal(braip.searchParams.get("xcod"), uuid);

    const ever = new URL(appendClickIdToAffiliateUrl("https://www.everflow.io/aff", uuid));
    assert.equal(ever.searchParams.get("sub1"), uuid);
  });

  it("Knownwalk (Everflow) grava sub1 — a rede consome sub1 e reescreve subid/subid2", () => {
    const kw = new URL(appendClickIdToAffiliateUrl("https://www.knownwalk.com/2MSQQZ2M/254B66BB/?gclid=G1", uuid));
    assert.equal(kw.searchParams.get("sub1"), uuid);
    assert.equal(kw.searchParams.get("clickora_click_id"), uuid);
    assert.equal(kw.searchParams.get("gclid"), "G1");
    assert.equal(kw.searchParams.get("subid2"), null);
  });

  it("Hotmart escreve src e sck", () => {
    const out = appendClickIdToAffiliateUrl("https://pay.hotmart.com/ABC", uuid);
    const u = new URL(out);
    assert.equal(u.searchParams.get("src"), uuid);
    assert.equal(u.searchParams.get("sck"), uuid);
    assert.equal(u.searchParams.get("subid"), null);
  });

  it("Digistore preserva cid existente não-UUID e grava sid1", () => {
    const out = appendClickIdToAffiliateUrl(
      "https://www.digistore24.com/redir/x/y/?cid=campaign_name",
      uuid,
    );
    const u = new URL(out);
    assert.equal(u.searchParams.get("cid"), "campaign_name");
    assert.equal(u.searchParams.get("sid1"), uuid);
  });
});

describe("appendParentClickIdToLanderUrl", () => {
  it("só acrescenta clickora_click_id à lander", () => {
    const uuid = "aaaaaaaa-bbbb-4ccc-dddd-eeeeeeeeeeee";
    const u = new URL(appendParentClickIdToLanderUrl("https://www.marca.test/oferta?gclid=G1", uuid));
    assert.equal(u.searchParams.get("clickora_click_id"), uuid);
    assert.deepEqual([...u.searchParams.keys()], ["gclid", "clickora_click_id"]);
  });
});
