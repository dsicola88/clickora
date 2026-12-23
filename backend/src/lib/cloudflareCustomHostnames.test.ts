import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  cloudflareEnsureCustomHostname,
  cloudflareOwnershipTxtName,
  isCloudflareHostnameLimitError,
  isCloudflareSaasConfigured,
  mapCloudflareCustomHostname,
} from "./cloudflareCustomHostnames";

const ENV_KEYS = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_SAAS_CNAME_TARGET"] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realFetch = globalThis.fetch;

function configure() {
  process.env.CLOUDFLARE_API_TOKEN = "tok";
  process.env.CLOUDFLARE_ZONE_ID = "zone-1";
  process.env.CLOUDFLARE_SAAS_CNAME_TARGET = "Edge.Dclickora.com.";
}

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  globalThis.fetch = realFetch;
});

describe("cloudflareCustomHostnames", () => {
  it("só fica configurado com token, zona e alvo", () => {
    for (const k of ENV_KEYS) delete process.env[k];
    assert.equal(isCloudflareSaasConfigured(), false);
    configure();
    assert.equal(isCloudflareSaasConfigured(), true);
  });

  it("mapeia estado, TXT de posse e erros de validação", () => {
    const d = mapCloudflareCustomHostname({
      id: "abc",
      hostname: "TrueFindLab.blog.",
      status: "Pending",
      ssl: { status: "pending_validation", validation_errors: [{ message: "CAA blocks issuance" }] },
      ownership_verification: { type: "txt", name: "_cf-custom-hostname.truefindlab.blog", value: "uuid-1" },
      verification_errors: ["custom hostname does not CNAME to this zone."],
    });
    assert.equal(d.hostname, "truefindlab.blog");
    assert.equal(d.status, "pending");
    assert.equal(d.sslStatus, "pending_validation");
    assert.deepEqual(d.ownershipTxt, { name: "_cf-custom-hostname.truefindlab.blog", value: "uuid-1" });
    assert.deepEqual(d.sslValidationErrors, ["CAA blocks issuance"]);
    assert.equal(d.verificationErrors.length, 1);
    assert.equal(cloudflareOwnershipTxtName("Go.Marca.com"), "_cf-custom-hostname.go.marca.com");
  });

  it("reconhece erro de quota de hostnames", () => {
    assert.equal(isCloudflareHostnameLimitError("1411: You have exceeded the maximum number of custom hostnames"), true);
    assert.equal(isCloudflareHostnameLimitError("1406: Duplicate custom hostname found"), false);
  });

  it("ensure cria com SSL http/dv quando ainda não existe", async () => {
    configure();
    const calls: Array<{ method: string; url: string; body: unknown }> = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(String(init.body)) : null });
      const result =
        init?.method === "POST"
          ? { id: "new-1", hostname: "loja.marca.com", status: "pending", ssl: { status: "initializing" } }
          : [];
      return new Response(JSON.stringify({ success: true, result }), { status: 200 });
    }) as typeof fetch;

    const out = await cloudflareEnsureCustomHostname("Loja.Marca.com");
    assert.equal(out.ok, true);
    if (out.ok) {
      assert.equal(out.created, true);
      assert.equal(out.domain.id, "new-1");
    }
    assert.equal(calls[0]!.method, "GET");
    assert.match(calls[0]!.url, /zones\/zone-1\/custom_hostnames\?hostname=loja\.marca\.com$/);
    assert.equal(calls[1]!.method, "POST");
    assert.deepEqual(calls[1]!.body, {
      hostname: "loja.marca.com",
      ssl: { method: "http", type: "dv", settings: { min_tls_version: "1.2" } },
    });
  });

  it("ensure devolve erro de limite sem rebentar", async () => {
    configure();
    globalThis.fetch = (async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        return new Response(
          JSON.stringify({ success: false, errors: [{ code: 1411, message: "exceeded the maximum number of custom hostnames" }] }),
          { status: 400 },
        );
      }
      return new Response(JSON.stringify({ success: true, result: [] }), { status: 200 });
    }) as typeof fetch;
    const out = await cloudflareEnsureCustomHostname("loja.marca.com");
    assert.equal(out.ok, false);
    if (!out.ok) assert.equal(out.limitReached, true);
  });
});
