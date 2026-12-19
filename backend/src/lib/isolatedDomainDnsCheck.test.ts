import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  checkIsolatedDnsPointer,
  isolatedHttpsResponseIsReady,
  VERCEL_SHARED_APEX_A,
} from "./isolatedDomainDnsCheck";

const TARGET = "clickora-production-f24a0a3c.up.railway.app";

describe("checkIsolatedDnsPointer", () => {
  it("aceita CNAME para o hostname Railway", async () => {
    const r = await checkIsolatedDnsPointer(
      "lp.exemplo.com",
      {
        resolveCname: async (h) => (h === "lp.exemplo.com" ? [TARGET] : []),
        resolve4: async (h) => (h === TARGET ? ["1.2.3.4"] : []),
      },
      TARGET,
    );
    assert.equal(r.ok, true);
  });

  it("rejeita A da Vercel partilhada", async () => {
    const r = await checkIsolatedDnsPointer(
      "exemplo.com",
      {
        resolveCname: async () => {
          throw Object.assign(new Error("nodata"), { code: "ENODATA" });
        },
        resolve4: async (h) => (h === "exemplo.com" ? [VERCEL_SHARED_APEX_A] : ["9.9.9.9"]),
      },
      TARGET,
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.reason, "vercel");
  });

  it("rejeita CNAME único quando o probe só conhece o host partilhado do serviço", async () => {
    const unique = "g05ns7.up.railway.app";
    const r = await checkIsolatedDnsPointer(
      "lp.exemplo.com",
      {
        resolveCname: async (h) => (h === "lp.exemplo.com" ? [unique] : []),
        resolve4: async (h) => (h === unique ? ["9.9.9.9"] : h === TARGET ? ["1.2.3.4"] : []),
      },
      TARGET,
    );
    assert.equal(r.ok, false);
  });

  it("aceita CNAME único Railway deste hostname", async () => {
    const unique = "g05ns7.up.railway.app";
    const r = await checkIsolatedDnsPointer(
      "lp.exemplo.com",
      {
        resolveCname: async (h) => (h === "lp.exemplo.com" ? [unique] : []),
        resolve4: async () => [],
      },
      TARGET,
      [unique],
    );
    assert.equal(r.ok, true);
  });

  it("HTTPS isolado recusa Vercel DEPLOYMENT_NOT_FOUND", () => {
    assert.equal(
      isolatedHttpsResponseIsReady({
        status: 404,
        server: "Vercel",
        vercelId: "cpt1::abc",
        body: "The deployment could not be found on Vercel.\nDEPLOYMENT_NOT_FOUND",
      }),
      false,
    );
  });

  it("HTTPS isolado aceita resposta Railway/Clickora", () => {
    assert.equal(
      isolatedHttpsResponseIsReady({
        status: 200,
        server: "railway-hikari",
        body: "<html>lander</html>",
      }),
      true,
    );
  });

  it("aceita apex com ALIAS quando os A coincidem com o Railway", async () => {
    const r = await checkIsolatedDnsPointer(
      "exemplo.com",
      {
        resolveCname: async () => {
          throw Object.assign(new Error("nodata"), { code: "ENODATA" });
        },
        resolve4: async () => ["8.8.4.4"],
      },
      TARGET,
    );
    assert.equal(r.ok, true);
  });
});
