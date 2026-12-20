import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isRotatorDestinationProbeable,
  probeRotatorDestinationQuick,
} from "./rotatorDestinationHealth";

describe("rotatorDestinationHealth", () => {
  it("não sonda WhatsApp / Telegram (round-robin de atendimento)", () => {
    assert.equal(isRotatorDestinationProbeable("https://wa.me/351912345678"), false);
    assert.equal(isRotatorDestinationProbeable("https://api.whatsapp.com/send?phone=3519"), false);
    assert.equal(isRotatorDestinationProbeable("https://t.me/vendedor1"), false);
    assert.equal(isRotatorDestinationProbeable("https://offer.example/buy"), true);
  });

  it("marca 5xx / timeout como unhealthy; 200 e 404 (default) como healthy", async () => {
    const { clearRotatorDestinationHealthCache } = await import("./rotatorDestinationHealth");
    clearRotatorDestinationHealthCache();

    const ok = await probeRotatorDestinationQuick("https://ok.example/path", {
      bypassCache: true,
      fetchImpl: (async () => new Response(null, { status: 200 })) as unknown as typeof fetch,
    });
    assert.equal(ok.healthy, true);

    const soft404 = await probeRotatorDestinationQuick("https://ok.example/missing", {
      bypassCache: true,
      fetchImpl: (async () => new Response(null, { status: 404 })) as unknown as typeof fetch,
    });
    assert.equal(soft404.healthy, true);

    const bad = await probeRotatorDestinationQuick("https://down.example/", {
      bypassCache: true,
      fetchImpl: (async () => new Response(null, { status: 503 })) as unknown as typeof fetch,
    });
    assert.equal(bad.healthy, false);
    assert.equal(bad.reason, "upstream_5xx");

    const timed = await probeRotatorDestinationQuick("https://slow.example/", {
      bypassCache: true,
      timeoutMs: 20,
      fetchImpl: (async (_url, init) => {
        await new Promise((_, rej) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            rej(err);
          });
        });
        return new Response(null, { status: 200 });
      }) as unknown as typeof fetch,
    });
    assert.equal(timed.healthy, false);
    assert.equal(timed.reason, "timeout");
  });

  it("página pública maior que o tecto da sonda continua saudável (não é SSRF)", async () => {
    const { clearRotatorDestinationHealthCache } = await import("./rotatorDestinationHealth");
    clearRotatorDestinationHealthCache();
    let r = await probeRotatorDestinationQuick("https://www.wikipedia.org/", {
      timeoutMs: 12_000,
      bypassCache: true,
    });
    if (r.reason === "timeout" || r.reason === "network") {
      r = await probeRotatorDestinationQuick("https://www.wikipedia.org/", {
        timeoutMs: 12_000,
        bypassCache: true,
      });
    }
    assert.equal(r.reason === "ssrf_blocked", false);
    assert.equal(r.healthy, true);
    assert.ok(r.status !== null && r.status >= 200 && r.status < 500);
  });

  it("bloqueia destinos privados / metadata sem rede (SSRF)", async () => {
    const { clearRotatorDestinationHealthCache } = await import("./rotatorDestinationHealth");
    clearRotatorDestinationHealthCache();
    assert.equal(isRotatorDestinationProbeable("http://127.0.0.1/"), false);
    assert.equal(isRotatorDestinationProbeable("http://169.254.169.254/latest"), false);
    const blocked = await probeRotatorDestinationQuick("http://127.0.0.1/admin", { bypassCache: true });
    assert.equal(blocked.healthy, true);
    assert.equal(blocked.reason, "skipped_host");
  });
});
