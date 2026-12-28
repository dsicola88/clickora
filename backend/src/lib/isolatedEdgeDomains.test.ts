import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CloudflareCustomHostname } from "./cloudflareCustomHostnames";
import {
  cloudflareCertificateHostname,
  publicDomainHostname,
  rehomeDomainUrl,
  summarizeCloudflareGoLive,
  type CloudflareDnsObservation,
} from "./isolatedEdgeDomains";

const TARGET = "edge.dclickora.com";

function hostname(over: Partial<CloudflareCustomHostname> = {}): CloudflareCustomHostname {
  return {
    id: "cf-1",
    hostname: "truefindlab.blog",
    status: "pending",
    sslStatus: "pending_validation",
    ownershipTxt: { name: "_cf-custom-hostname.truefindlab.blog", value: "uuid-1" },
    verificationErrors: [],
    sslValidationErrors: [],
    ...over,
  };
}

const NOTHING: CloudflareDnsObservation = { pointerOk: false, pointerSeen: "", txtOk: false, txtSeen: "" };
const ALL_OK: CloudflareDnsObservation = { pointerOk: true, pointerSeen: TARGET, txtOk: true, txtSeen: "uuid-1" };

describe("cloudflareCertificateHostname", () => {
  it("apex passa para www; subdomínio e www ficam", () => {
    assert.equal(cloudflareCertificateHostname("Bestoffertoday.online"), "www.bestoffertoday.online");
    assert.equal(cloudflareCertificateHostname("loja.com.br"), "www.loja.com.br");
    assert.equal(cloudflareCertificateHostname("www.loja.com"), "www.loja.com");
    assert.equal(cloudflareCertificateHostname("go.marca.com"), "go.marca.com");
  });
});

describe("publicDomainHostname", () => {
  const keys = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ZONE_ID", "CLOUDFLARE_SAAS_CNAME_TARGET"] as const;
  function withCloudflare(fn: () => void) {
    const prev = keys.map((k) => process.env[k]);
    process.env.CLOUDFLARE_API_TOKEN = "tok";
    process.env.CLOUDFLARE_ZONE_ID = "zone";
    process.env.CLOUDFLARE_SAAS_CNAME_TARGET = TARGET;
    try {
      fn();
    } finally {
      keys.forEach((k, i) => {
        if (prev[i] === undefined) delete process.env[k];
        else process.env[k] = prev[i];
      });
    }
  }
  const isolated = { hostname: "bestoffertoday.online", hostingMode: "isolated_cf", vercelDomainRegistered: false };

  it("apex isolado usa www; legado e subdomínio ficam", () => {
    withCloudflare(() => {
      assert.equal(publicDomainHostname(isolated), "www.bestoffertoday.online");
      assert.equal(publicDomainHostname({ ...isolated, hostname: "go.marca.com" }), "go.marca.com");
      assert.equal(publicDomainHostname({ ...isolated, hostingMode: "shared_edge" }), "bestoffertoday.online");
      assert.equal(publicDomainHostname({ ...isolated, vercelDomainRegistered: true }), "bestoffertoday.online");
      assert.equal(publicDomainHostname({ hostname: "bestoffertoday.online" }), "bestoffertoday.online");
    });
  });

  it("rehomeDomainUrl só troca o host do mesmo domínio", () => {
    withCloudflare(() => {
      assert.equal(
        rehomeDomainUrl("https://bestoffertoday.online/visivra?gclid=abc", isolated),
        "https://www.bestoffertoday.online/visivra?gclid=abc",
      );
      assert.equal(rehomeDomainUrl("https://outro.com/x", isolated), "https://outro.com/x");
      assert.equal(
        rehomeDomainUrl("https://www.bestoffertoday.online/x", isolated),
        "https://www.bestoffertoday.online/x",
      );
    });
  });
});

describe("summarizeCloudflareGoLive", () => {
  it("sem DNS: pede CNAME/ALIAS no apex e TXT _cf-custom-hostname", () => {
    const s = summarizeCloudflareGoLive(hostname(), TARGET, NOTHING);
    assert.equal(s.dns_ok, false);
    assert.equal(s.certificate, "pending");
    assert.deepEqual(
      s.records.map((r) => [r.type, r.host, r.required, r.ok]),
      [
        ["CNAME", "@", TARGET, false],
        ["TXT", "_cf-custom-hostname", "uuid-1", false],
      ],
    );
    assert.match(s.message ?? "", /CNAME «@» → edge\.dclickora\.com/);
    assert.doesNotMatch(s.message ?? "", /railway/i);
  });

  it("subdomínio usa o rótulo relativo no TXT", () => {
    const s = summarizeCloudflareGoLive(
      hostname({ hostname: "go.marca.com", ownershipTxt: { name: "_cf-custom-hostname.go.marca.com", value: "u" } }),
      TARGET,
      NOTHING,
    );
    assert.equal(s.records[0]!.host, "go");
    assert.equal(s.records[1]!.host, "_cf-custom-hostname.go");
  });

  it("DNS certo e certificado a ser emitido: issuing, sem retry", () => {
    const s = summarizeCloudflareGoLive(hostname({ status: "active", sslStatus: "pending_issuance" }), TARGET, ALL_OK);
    assert.equal(s.dns_ok, true);
    assert.equal(s.certificate, "issuing");
    assert.equal(s.certificate_retryable, false);
    assert.match(s.message ?? "", /certificado SSL está a ser emitido/);
  });

  it("certificado expirado na validação com DNS certo: failed e retry", () => {
    const s = summarizeCloudflareGoLive(
      hostname({ status: "active", sslStatus: "validation_timed_out", sslValidationErrors: ["DCV failed"] }),
      TARGET,
      ALL_OK,
    );
    assert.equal(s.certificate, "failed");
    assert.equal(s.certificate_retryable, true);
    assert.match(s.message ?? "", /DCV failed/);
  });

  it("tudo activo: válido mesmo quando o DNS público não resolve no servidor", () => {
    const s = summarizeCloudflareGoLive(hostname({ status: "active", sslStatus: "active" }), TARGET, NOTHING);
    assert.equal(s.dns_ok, true);
    assert.equal(s.certificate, "valid");
    assert.equal(s.message, null);
  });

  it("DNS do apex ok mas hostname ainda pendente: não diz que o SSL está a ser emitido", () => {
    const s = summarizeCloudflareGoLive(hostname({ status: "pending", sslStatus: "pending_validation" }), TARGET, ALL_OK);
    assert.equal(s.certificate, "pending");
    assert.match(s.message ?? "", /não emite SSL no domínio raiz/);
    assert.doesNotMatch(s.message ?? "", /está a ser emitido/);
  });

  it("www com DNS ok e posse activa: aí sim o SSL está a ser emitido", () => {
    const s = summarizeCloudflareGoLive(
      hostname({
        hostname: "www.truefindlab.blog",
        status: "active",
        sslStatus: "pending_issuance",
        ownershipTxt: { name: "_cf-custom-hostname.www.truefindlab.blog", value: "uuid-1" },
      }),
      TARGET,
      ALL_OK,
    );
    assert.equal(s.certificate, "issuing");
    assert.match(s.message ?? "", /está a ser emitido/);
  });

  it("hostname bloqueado no Cloudflare: mensagem própria", () => {
    const s = summarizeCloudflareGoLive(hostname({ status: "blocked" }), TARGET, ALL_OK);
    assert.match(s.message ?? "", /bloqueou/);
  });
});
