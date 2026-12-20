import { describe, expect, it } from "vitest";
import { cleanImportedSalesPageUrl, looksLikeAffiliateHopOnlyUrl } from "./presellAffiliateHop";

describe("looksLikeAffiliateHopOnlyUrl", () => {
  it("flags Knownwalk hop that does not generate a product page", () => {
    expect(looksLikeAffiliateHopOnlyUrl("https://www.knownwalk.com/2MSQQZ2M/22JQ9DB7/")).toBe(true);
  });

  it("flags MaxWeb numeric hop (mwzenith) and not the sales page", () => {
    expect(looksLikeAffiliateHopOnlyUrl("https://mwzenith.com/11806/19298/15/?")).toBe(true);
    expect(looksLikeAffiliateHopOnlyUrl("https://denta-vive.com/ecom246")).toBe(false);
  });

  it("allows real sales pages", () => {
    expect(looksLikeAffiliateHopOnlyUrl("https://melaramax.com/")).toBe(false);
  });
});

describe("cleanImportedSalesPageUrl", () => {
  it("strips hop session ids and keeps affiliate params", () => {
    expect(
      cleanImportedSalesPageUrl(
        "https://denta-vive.com/ecom246?aff_id=63&subid2=11806_sessid20261220082713383&subid=19298",
      ),
    ).toBe("https://denta-vive.com/ecom246?aff_id=63&subid=19298");
  });
});
