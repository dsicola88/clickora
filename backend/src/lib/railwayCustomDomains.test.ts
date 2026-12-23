import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isRailwayDomainLimitError,
  railwayRoutingCnameTarget,
  railwayVerificationTxt,
  summarizeRailwayGoLive,
  type RailwayCustomDomainStatus,
} from "./railwayCustomDomains";

describe("railwayCustomDomains DNS", () => {
  it("extrai o CNAME único e o TXT Railway", () => {
    const domain: RailwayCustomDomainStatus = {
      id: "1",
      domain: "lp.exemplo.com",
      verified: false,
      verificationDnsHost: "_railway-verify.lp.exemplo.com",
      verificationToken: "rw-abc",
      certificateStatus: "PENDING",
      certificateErrorMessage: null,
      certificateErrorType: null,
      certificateRetryable: null,
      dnsRecords: [
        { hostlabel: "lp", requiredValue: "g05ns7.up.railway.app", currentValue: "", recordType: "", status: "PENDING" },
      ],
    };
    assert.equal(railwayRoutingCnameTarget(domain), "g05ns7.up.railway.app");
    assert.deepEqual(railwayVerificationTxt(domain), {
      name: "_railway-verify.lp.exemplo.com",
      value: "rw-abc",
    });
  });
});

function railwayDomain(partial: Partial<RailwayCustomDomainStatus>): RailwayCustomDomainStatus {
  return {
    id: "rd1",
    domain: "truefindlab.blog",
    verified: true,
    verificationDnsHost: "_railway-verify",
    verificationToken: "railway-verify=abc",
    certificateStatus: "CERTIFICATE_STATUS_TYPE_VALIDATING_OWNERSHIP",
    certificateErrorMessage: null,
    certificateErrorType: null,
    certificateRetryable: null,
    dnsRecords: [
      {
        hostlabel: "@",
        requiredValue: "fx59mdwx.up.railway.app",
        currentValue: "",
        recordType: "DNS_RECORD_TYPE_CNAME",
        status: "DNS_RECORD_STATUS_REQUIRES_UPDATE",
      },
      {
        hostlabel: "_railway-verify",
        requiredValue: "railway-verify=abc",
        currentValue: "railway-verify=abc",
        recordType: "DNS_RECORD_TYPE_TXT",
        status: "DNS_RECORD_STATUS_PROPAGATED",
      },
    ],
    ...partial,
  };
}

describe("summarizeRailwayGoLive", () => {
  it("CNAME por confirmar: diz qual registo falta e o que o Railway vê", () => {
    const s = summarizeRailwayGoLive(railwayDomain({}));
    assert.equal(s.dns_ok, false);
    assert.equal(s.certificate, "issuing");
    assert.equal(s.certificate_retryable, false);
    assert.deepEqual(
      s.records.map((r) => [r.type, r.host, r.ok]),
      [
        ["CNAME", "@", false],
        ["TXT", "_railway-verify", true],
      ],
    );
    assert.match(s.message ?? "", /CNAME «@» → fx59mdwx\.up\.railway\.app/);
    assert.match(s.message ?? "", /ainda não vê nenhum valor/);
    assert.doesNotMatch(s.message ?? "", /railway-verify=abc/);
  });

  it("DNS confirmado e certificado a emitir", () => {
    const d = railwayDomain({});
    d.dnsRecords[0]!.status = "DNS_RECORD_STATUS_PROPAGATED";
    const s = summarizeRailwayGoLive(d);
    assert.equal(s.dns_ok, true);
    assert.match(s.message ?? "", /certificado SSL está a ser emitido/);
  });

  it("emissão falhada com DNS confirmado pode repetir-se; sem DNS não", () => {
    const failed = railwayDomain({
      certificateStatus: "CERTIFICATE_STATUS_TYPE_ISSUE_FAILED",
      certificateErrorMessage: "rate limited",
      certificateRetryable: true,
    });
    assert.equal(summarizeRailwayGoLive(failed).certificate_retryable, false);
    failed.dnsRecords[0]!.status = "DNS_RECORD_STATUS_PROPAGATED";
    const s = summarizeRailwayGoLive(failed);
    assert.equal(s.certificate, "failed");
    assert.equal(s.certificate_retryable, true);
    assert.match(s.message ?? "", /falhou \(rate limited\)/);
  });

  it("tudo pronto: sem mensagem", () => {
    const d = railwayDomain({ certificateStatus: "CERTIFICATE_STATUS_TYPE_VALID" });
    d.dnsRecords[0]!.status = "DNS_RECORD_STATUS_PROPAGATED";
    const s = summarizeRailwayGoLive(d);
    assert.equal(s.certificate, "valid");
    assert.equal(s.message, null);
  });
});

describe("isRailwayDomainLimitError", () => {
  it("reconhece o limite de Custom Domains do plano", () => {
    assert.equal(isRailwayDomainLimitError("You have hit the custom domain limit for your plan. Please upgrade to add more."), true);
    assert.equal(isRailwayDomainLimitError("Domain is already in use by another project"), false);
    assert.equal(isRailwayDomainLimitError(null), false);
  });
});
