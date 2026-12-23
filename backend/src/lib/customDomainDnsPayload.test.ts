import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildPendingDnsPayload } from "./customDomainDnsPayload";
import { verificationTxtRecordName, verificationTxtValue } from "./customDomainDns";

const HOST = "loja.marca.com";
const TOKEN = "abc123";

describe("buildPendingDnsPayload — prova de posse obrigatória", () => {
  it("modo dclickora devolve o TXT de posse", () => {
    const p = buildPendingDnsPayload(HOST, TOKEN, { vercel: false, vercelVerification: [], vercelVerifiedImmediately: false });
    assert.equal(p.mode, "dclickora");
    assert.equal((p as { txt_name: string }).txt_name, verificationTxtRecordName(HOST));
    assert.equal((p as { txt_value: string }).txt_value, verificationTxtValue(TOKEN));
  });

  it("modo vercel devolve TAMBÉM o TXT de posse, mesmo que a Vercel já tenha validado o DNS", () => {
    const p = buildPendingDnsPayload(HOST, TOKEN, { vercel: true, vercelVerification: [], vercelVerifiedImmediately: true });
    assert.equal(p.mode, "vercel");
    assert.equal((p as { txt_name: string }).txt_name, "_dclickora-verify.loja.marca.com");
    assert.equal((p as { txt_value: string }).txt_value, "dclickora-verification=abc123");
  });

  it("modo vercel mantém os registos da Vercel e o CNAME", () => {
    const p = buildPendingDnsPayload(HOST, TOKEN, {
      vercel: true,
      vercelVerification: [{ type: "TXT", domain: "_vercel.loja.marca.com", value: "vc-x", reason: "ownership" }] as never,
      vercelVerifiedImmediately: false,
    });
    assert.equal((p as { vercel_txt: unknown[] }).vercel_txt.length, 1);
    assert.ok((p as { cname: { target: string } }).cname.target);
  });

  it("modo isolated_cf aponta CNAME para Railway / edge isolado, não Vercel", () => {
    const p = buildPendingDnsPayload(HOST, TOKEN, {
      vercel: false,
      vercelVerification: [],
      vercelVerifiedImmediately: false,
      isolated: true,
    });
    assert.equal(p.mode, "isolated_cf");
    assert.equal((p as { txt_name: string }).txt_name, verificationTxtRecordName(HOST));
    assert.ok(!(p as { cname: { target: string } }).cname.target.includes("vercel"));
    assert.ok(!(p as { cname: { target: string } }).cname.target.includes("clickora-production.up.railway.app"));
  });

  it("modo isolated_cf inclui o TXT do alojamento quando o domínio já foi criado lá", () => {
    const p = buildPendingDnsPayload(HOST, TOKEN, {
      vercel: false,
      vercelVerification: [],
      vercelVerifiedImmediately: false,
      isolated: true,
      edgeTxt: { name: "_railway-verify.loja.marca.com", value: "rw-token" },
    });
    assert.equal((p as { edge_txt_name?: string }).edge_txt_name, "_railway-verify.loja.marca.com");
    assert.equal((p as { edge_txt_value?: string }).edge_txt_value, "rw-token");
    assert.equal((p as { railway_txt_name?: string }).railway_txt_name, "_railway-verify.loja.marca.com");
    assert.equal((p as { railway_txt_value?: string }).railway_txt_value, "rw-token");
  });

  it("modo isolated_cf usa o alvo devolvido pelo alojamento quando existir", () => {
    const p = buildPendingDnsPayload(HOST, TOKEN, {
      vercel: false,
      vercelVerification: [],
      vercelVerifiedImmediately: false,
      isolated: true,
      edgeCnameTarget: "g05ns7.up.railway.app",
      edgeTxt: { name: "_railway-verify.loja.marca.com", value: "rw-token" },
    });
    assert.equal((p as { cname: { target: string } }).cname.target, "g05ns7.up.railway.app");
    assert.equal((p as { edge_target: string }).edge_target, "g05ns7.up.railway.app");
  });

  it("modo isolated_cf com Cloudflare for SaaS: alvo edge e TXT _cf-custom-hostname", () => {
    const p = buildPendingDnsPayload(HOST, TOKEN, {
      vercel: false,
      vercelVerification: [],
      vercelVerifiedImmediately: false,
      isolated: true,
      edgeCnameTarget: "edge.dclickora.com",
      edgeTxt: { name: "_cf-custom-hostname.loja.marca.com", value: "cf-uuid" },
    });
    assert.equal((p as { cname: { target: string } }).cname.target, "edge.dclickora.com");
    assert.equal((p as { edge_txt_name?: string }).edge_txt_name, "_cf-custom-hostname.loja.marca.com");
    assert.ok(!/railway/i.test((p as { note: string }).note));
  });
});
