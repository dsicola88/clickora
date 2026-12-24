import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  isolatedHostingDnsHint,
  isolatedLanderCnameTarget,
  ISOLATED_LANDER_DEAD_RAILWAY_HOST,
  ISOLATED_LANDER_RAILWAY_HOST,
} from "./isolatedLanderEdge";

const saved = {
  cname: process.env.ISOLATED_LANDER_CNAME,
  pub: process.env.RAILWAY_PUBLIC_DOMAIN,
  stat: process.env.RAILWAY_STATIC_URL,
};

describe("isolatedLanderEdge", () => {
  beforeEach(() => {
    delete process.env.ISOLATED_LANDER_CNAME;
    delete process.env.RAILWAY_PUBLIC_DOMAIN;
    delete process.env.RAILWAY_STATIC_URL;
  });
  afterEach(() => {
    if (saved.cname === undefined) delete process.env.ISOLATED_LANDER_CNAME;
    else process.env.ISOLATED_LANDER_CNAME = saved.cname;
    if (saved.pub === undefined) delete process.env.RAILWAY_PUBLIC_DOMAIN;
    else process.env.RAILWAY_PUBLIC_DOMAIN = saved.pub;
    if (saved.stat === undefined) delete process.env.RAILWAY_STATIC_URL;
    else process.env.RAILWAY_STATIC_URL = saved.stat;
  });

  it("apex .online usa @ e alvo Railway actual (não Vercel)", () => {
    const h = isolatedHostingDnsHint("siteopenlist.online");
    assert.equal(h.host, "@");
    assert.equal(h.target, isolatedLanderCnameTarget());
    assert.ok(!h.target.includes("vercel"));
    assert.notEqual(h.target, ISOLATED_LANDER_DEAD_RAILWAY_HOST);
    assert.match(h.note, /não use|Não use/i);
  });

  it("apex com.br e subdomínio resolvem host relativo correcto", () => {
    assert.equal(isolatedHostingDnsHint("loja.com.br").host, "@");
    assert.equal(isolatedHostingDnsHint("lp.loja.com.br").host, "lp");
  });

  it("ignora o hostname Railway antigo morto", () => {
    process.env.ISOLATED_LANDER_CNAME = ISOLATED_LANDER_DEAD_RAILWAY_HOST;
    assert.equal(isolatedLanderCnameTarget(), ISOLATED_LANDER_RAILWAY_HOST);
  });

  it("com Cloudflare for SaaS configurado aponta para o edge da dclickora", () => {
    const keys = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_SAAS_CNAME_TARGET"] as const;
    const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    process.env.CLOUDFLARE_API_TOKEN = "tok";
    process.env.CLOUDFLARE_ZONE_ID = "zone";
    process.env.CLOUDFLARE_SAAS_CNAME_TARGET = "edge.dclickora.com";
    try {
      const h = isolatedHostingDnsHint("truefindlab.blog");
      assert.equal(h.host, "www");
      assert.equal(h.target, "edge.dclickora.com");
      assert.match(h.note, /https:\/\/www\.truefindlab\.blog/);
      assert.doesNotMatch(h.note, /railway/i);
    } finally {
      for (const k of keys) {
        if (prev[k] === undefined) delete process.env[k];
        else process.env[k] = prev[k];
      }
    }
  });
});
