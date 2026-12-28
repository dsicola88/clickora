import { describe, expect, it } from "vitest";
import {
  buildTrackingQueryString,
  campaignSlugForUrlBuilder,
  campaignSlugFromPresellUrl,
  filterClickIdsFromParamRows,
} from "./UrlBuilder";
import { cleanPresellUrlForGoogleFinalBase } from "@/lib/googleAdsPresellUrl";

describe("UrlBuilder Google/Bing split", () => {
  it("remove gclid do sufixo", () => {
    const out = filterClickIdsFromParamRows([
      { key: "utm_source", value: "google" },
      { key: "gclid", value: "{gclid}" },
    ]);
    expect(out.map((r) => r.key)).toEqual(["utm_source"]);
  });

  it("base limpa para Final URL", () => {
    const base = "https://x.blog/p/id?utm=1&gclid=abc";
    expect(cleanPresellUrlForGoogleFinalBase(base)).toBe("https://x.blog/p/id");
  });

  it("não cola utm_campaign vazio no sufixo", () => {
    expect(
      buildTrackingQueryString([
        { key: "utm_source", value: "google_ads" },
        { key: "utm_campaign", value: "" },
        { key: "utm_term", value: "{keyword}" },
      ]),
    ).toBe("utm_source=google_ads&utm_term={keyword}");
  });

  it("preenche a campanha a partir do slug público", () => {
    expect(campaignSlugFromPresellUrl("https://www.bestoffertoday.online/natron-prime-3t9w")).toBe(
      "natron-prime-3t9w",
    );
  });

  it("usa o mesmo slug da ficha quando a presell é conhecida", () => {
    expect(
      campaignSlugForUrlBuilder("https://www.bestoffertoday.online/natron-prime-3t9w", [
        { title: "Natron Prime", slug: "natron-prime-3t9w" },
      ]),
    ).toBe("natron-prime");
  });
});
