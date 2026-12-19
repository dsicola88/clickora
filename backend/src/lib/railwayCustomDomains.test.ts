import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { railwayRoutingCnameTarget, railwayVerificationTxt } from "./railwayCustomDomains";

describe("railwayCustomDomains DNS", () => {
  it("extrai o CNAME único e o TXT Railway", () => {
    const domain = {
      id: "1",
      domain: "lp.exemplo.com",
      verified: false,
      verificationDnsHost: "_railway-verify.lp.exemplo.com",
      verificationToken: "rw-abc",
      certificateStatus: "PENDING",
      dnsRecords: [{ hostlabel: "lp", requiredValue: "g05ns7.up.railway.app", status: "PENDING" }],
    };
    assert.equal(railwayRoutingCnameTarget(domain), "g05ns7.up.railway.app");
    assert.deepEqual(railwayVerificationTxt(domain), {
      name: "_railway-verify.lp.exemplo.com",
      value: "rw-abc",
    });
  });
});
