import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import worker, { buildOriginHeaders, rewriteOriginResponse } from "./index.js";

const ENV = {
  ORIGIN_URL: "https://clickora-production-f24a0a3c.up.railway.app",
  EDGE_HOST: "edge.dclickora.com",
  PLATFORM_ZONE: "dclickora.com",
  EDGE_SHARED_SECRET: "s3cret",
};
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function visitorRequest(url, headers = {}, cf = { country: "PT" }) {
  const r = new Request(url, { headers: { "cf-connecting-ip": "41.222.10.20", ...headers } });
  Object.defineProperty(r, "cf", { value: cf });
  return r;
}

describe("buildOriginHeaders", () => {
  it("recalcula host/IP/país e descarta headers forjados pelo visitante", () => {
    const req = visitorRequest("https://truefindlab.blog/", {
      "x-clickora-edge-secret": "forjado",
      "x-clickora-visitor-ip": "8.8.8.8",
      "x-forwarded-for": "1.1.1.1, 2.2.2.2, 3.3.3.3",
      "x-forwarded-host": "outro.com",
      "user-agent": "Mozilla/5.0",
    });
    const h = buildOriginHeaders(req, "truefindlab.blog", "s3cret");
    assert.equal(h.get("x-clickora-edge-secret"), "s3cret");
    assert.equal(h.get("x-clickora-visitor-ip"), "41.222.10.20");
    assert.equal(h.get("x-clickora-visitor-country"), "PT");
    assert.equal(h.get("x-clickora-original-host"), "truefindlab.blog");
    assert.equal(h.get("x-forwarded-host"), "truefindlab.blog");
    assert.equal(h.get("x-forwarded-proto"), "https");
    assert.equal(h.get("x-forwarded-for"), null);
    assert.equal(h.get("user-agent"), "Mozilla/5.0");
  });
});

describe("rewriteOriginResponse", () => {
  it("redirect absoluto para o origin volta ao domínio do afiliado; externos ficam", () => {
    const origin = "clickora-production-f24a0a3c.up.railway.app";
    const toOrigin = rewriteOriginResponse(
      new Response(null, { status: 302, headers: { location: `https://${origin}/p/x?gclid=abc` } }),
      origin,
      "truefindlab.blog",
    );
    assert.equal(toOrigin.headers.get("location"), "https://truefindlab.blog/p/x?gclid=abc");
    const hop = rewriteOriginResponse(
      new Response(null, { status: 302, headers: { location: "https://hop.clickbank.net/?x=1" } }),
      origin,
      "truefindlab.blog",
    );
    assert.equal(hop.headers.get("location"), "https://hop.clickbank.net/?x=1");
  });
});

describe("fetch handler", () => {
  it("encaminha o domínio do afiliado para o origin com caminho e query intactos", async () => {
    let seen;
    globalThis.fetch = async (url, init) => {
      seen = { url, init };
      return new Response("<html>lander</html>", { status: 200, headers: { "content-type": "text/html" } });
    };
    const res = await worker.fetch(
      visitorRequest("https://truefindlab.blog/track/r/abc?gclid=G1&gbraid=B2&utm_source=google"),
      ENV,
    );
    assert.equal(res.status, 200);
    assert.equal(
      seen.url,
      "https://clickora-production-f24a0a3c.up.railway.app/track/r/abc?gclid=G1&gbraid=B2&utm_source=google",
    );
    assert.equal(seen.init.redirect, "manual");
    assert.equal(seen.init.headers.get("x-clickora-original-host"), "truefindlab.blog");
  });

  it("mesmo pedido para Googlebot/AdsBot: sem tratamento por user-agent", async () => {
    const urls = [];
    globalThis.fetch = async (url) => {
      urls.push(url);
      return new Response("ok");
    };
    await worker.fetch(visitorRequest("https://truefindlab.blog/", { "user-agent": "AdsBot-Google" }), ENV);
    await worker.fetch(visitorRequest("https://truefindlab.blog/", { "user-agent": "Mozilla/5.0" }), ENV);
    assert.equal(urls[0], urls[1]);
  });

  it("health responde sem ir ao origin; edge.dclickora.com sem página", async () => {
    globalThis.fetch = async () => {
      throw new Error("não devia chamar o origin");
    };
    assert.equal((await worker.fetch(visitorRequest("https://truefindlab.blog/__clickora_edge/health"), ENV)).status, 200);
    assert.equal((await worker.fetch(visitorRequest("https://edge.dclickora.com/"), ENV)).status, 404);
  });

  it("sem segredo configurado não encaminha (503)", async () => {
    const res = await worker.fetch(visitorRequest("https://truefindlab.blog/"), { ...ENV, EDGE_SHARED_SECRET: "" });
    assert.equal(res.status, 503);
  });

  it("origin em baixo devolve 502", async () => {
    globalThis.fetch = async () => {
      throw new Error("down");
    };
    const res = await worker.fetch(visitorRequest("https://truefindlab.blog/"), ENV);
    assert.equal(res.status, 502);
  });
});
