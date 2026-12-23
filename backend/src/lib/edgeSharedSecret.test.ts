import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Request } from "express";
import { extractClientIp } from "./clientIp";
import {
  edgeSecretMatches,
  requestFromTrustedEdge,
  trustedEdgeOriginalHost,
  trustedEdgeVisitorCountry,
} from "./edgeSharedSecret";
import { getRequestHostname } from "./requestHost";

const SECRET = "edge-secret-test";

function req(headers: Record<string, string>, remote = "162.158.1.10"): Request {
  return {
    headers,
    hostname: "clickora-production-f24a0a3c.up.railway.app",
    socket: { remoteAddress: remote },
  } as unknown as Request;
}

function fromWorker(extra: Record<string, string>): Request {
  return req({
    host: "clickora-production-f24a0a3c.up.railway.app",
    "x-forwarded-for": "162.158.1.10",
    "x-clickora-edge-secret": SECRET,
    ...extra,
  });
}

describe("edgeSharedSecret", () => {
  let prev: string | undefined;
  beforeEach(() => {
    prev = process.env.TRACK_EDGE_SHARED_SECRET;
    process.env.TRACK_EDGE_SHARED_SECRET = SECRET;
  });
  afterEach(() => {
    if (prev === undefined) delete process.env.TRACK_EDGE_SHARED_SECRET;
    else process.env.TRACK_EDGE_SHARED_SECRET = prev;
  });

  it("compara o segredo sem aceitar vazio nem valores diferentes", () => {
    assert.equal(edgeSecretMatches(SECRET, SECRET), true);
    assert.equal(edgeSecretMatches("edge-secret-tes", SECRET), false);
    assert.equal(edgeSecretMatches("", SECRET), false);
    assert.equal(edgeSecretMatches(SECRET, ""), false);
  });

  it("só confia nos headers do Worker com o segredo certo", () => {
    assert.equal(requestFromTrustedEdge(fromWorker({})), true);
    const forged = req({
      "x-clickora-edge-secret": "wrong",
      "x-clickora-visitor-ip": "8.8.8.8",
      "x-clickora-original-host": "vitima.com",
      "x-clickora-visitor-country": "US",
    });
    assert.equal(requestFromTrustedEdge(forged), false);
    assert.equal(trustedEdgeOriginalHost(forged), null);
    assert.equal(trustedEdgeVisitorCountry(forged), null);
    assert.notEqual(extractClientIp(forged), "8.8.8.8");
  });

  it("IP do visitante vem do Worker autenticado, não do hop Cloudflare", () => {
    assert.equal(extractClientIp(fromWorker({ "x-clickora-visitor-ip": "41.222.10.20" })), "41.222.10.20");
    assert.equal(
      extractClientIp(fromWorker({ "x-clickora-visitor-ip": "2001:db8::1" })),
      "2001:db8::1",
    );
  });

  it("ignora IP privado ou inválido enviado pelo Worker", () => {
    assert.notEqual(extractClientIp(fromWorker({ "x-clickora-visitor-ip": "10.0.0.5" })), "10.0.0.5");
    assert.notEqual(extractClientIp(fromWorker({ "x-clickora-visitor-ip": "nope" })), "nope");
  });

  it("hostname e país do visitante vêm do Worker autenticado", () => {
    const r = fromWorker({ "x-clickora-original-host": "Loja.Marca.com.", "x-clickora-visitor-country": "pt" });
    assert.equal(trustedEdgeOriginalHost(r), "loja.marca.com");
    assert.equal(getRequestHostname(r), "loja.marca.com");
    assert.equal(trustedEdgeVisitorCountry(r), "PT");
    assert.equal(trustedEdgeVisitorCountry(fromWorker({ "x-clickora-visitor-country": "XX" })), null);
  });
});
