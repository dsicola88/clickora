import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isolatedHostingDnsHint, isolatedLanderCnameTarget } from "./isolatedLanderEdge";

describe("isolatedLanderEdge", () => {
  it("apex .online usa @ e alvo Cloudflare (não Vercel)", () => {
    const h = isolatedHostingDnsHint("siteopenlist.online");
    assert.equal(h.host, "@");
    assert.equal(h.target, isolatedLanderCnameTarget());
    assert.ok(!h.target.includes("vercel"));
    assert.ok(!h.note.includes("216.198.79.1") || h.note.includes("não use"));
  });

  it("apex com.br e subdomínio resolvem host relativo correcto", () => {
    assert.equal(isolatedHostingDnsHint("loja.com.br").host, "@");
    assert.equal(isolatedHostingDnsHint("lp.loja.com.br").host, "lp");
  });
});
