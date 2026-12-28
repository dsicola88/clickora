import { describe, expect, it } from "vitest";
import {
  getLanderApiBaseForAccountDomains,
  getTrackApiBaseForAccountDomains,
  getTrackApiBaseForPublicPresell,
  normalizeToApiBaseUrl,
  resolveTrackApiBaseForExport,
  resolveTrackApiBaseForPanelEmbed,
} from "./publicApiUrl";

describe("getTrackApiBaseForPublicPresell", () => {
  it("uses presell host for absolute track base", () => {
    expect(
      getTrackApiBaseForPublicPresell(
        "https://bestbuyhere.sbs/p/84ceef7a-0257-4890-b155-314348347d36",
      ),
    ).toBe("https://bestbuyhere.sbs/api");
  });
});

describe("getTrackApiBaseForAccountDomains", () => {
  it("prefers default tracking host", () => {
    expect(
      getTrackApiBaseForAccountDomains([
        { hostname: "www.marca.com", status: "verified", purpose: "hosting" },
        { hostname: "go.marca.com", status: "verified", purpose: "tracking", is_default_tracking: true },
        { hostname: "clk.marca.com", status: "verified", purpose: "both" },
      ]),
    ).toBe("https://go.marca.com/api");
  });

  it("returns null when no tracking-capable verified domain", () => {
    expect(
      getTrackApiBaseForAccountDomains([
        { hostname: "www.marca.com", status: "verified", purpose: "hosting" },
        { hostname: "go.marca.com", status: "pending", purpose: "tracking" },
      ]),
    ).toBeNull();
  });

  it("prefers purpose=tracking over both when no default", () => {
    expect(
      getTrackApiBaseForAccountDomains([
        { hostname: "clk.marca.com", status: "verified", purpose: "both", is_default: true },
        { hostname: "go.marca.com", status: "verified", purpose: "tracking" },
      ]),
    ).toBe("https://go.marca.com/api");
  });

  it("among tracking-only without default, prefers oldest created_at", () => {
    expect(
      getTrackApiBaseForAccountDomains([
        {
          hostname: "z.marca.com",
          status: "verified",
          purpose: "tracking",
          created_at: "2026-06-01T00:00:00.000Z",
        },
        {
          hostname: "a.marca.com",
          status: "verified",
          purpose: "tracking",
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ]),
    ).toBe("https://a.marca.com/api");
  });
});

describe("resolveTrackApiBaseForExport", () => {
  it("falls back to public presell host", () => {
    expect(
      resolveTrackApiBaseForExport([], "https://lander.example/p/abc"),
    ).toBe("https://lander.example/api");
  });

  it("prefers account tracking over lander host", () => {
    expect(
      resolveTrackApiBaseForExport(
        [{ hostname: "go.marca.com", status: "verified", purpose: "tracking", is_default_tracking: true }],
        "https://lander.example/p/abc",
      ),
    ).toBe("https://go.marca.com/api");
  });
});

describe("resolveTrackApiBaseForPanelEmbed", () => {
  it("uses lander hosting when no tracking domain", () => {
    expect(
      resolveTrackApiBaseForPanelEmbed([
        { hostname: "www.marca.com", status: "verified", purpose: "hosting", is_default: true },
      ]),
    ).toBe("https://www.marca.com/api");
  });

  it("uses account tracking when present", () => {
    expect(
      resolveTrackApiBaseForPanelEmbed(
        [
          { hostname: "www.marca.com", status: "verified", purpose: "hosting", is_default: true },
          { hostname: "go.marca.com", status: "verified", purpose: "tracking", is_default_tracking: true },
        ],
        "https://www.marca.com/p/x",
      ),
    ).toBe("https://go.marca.com/api");
  });
});

describe("getLanderApiBaseForAccountDomains", () => {
  it("ignores tracking-only domains", () => {
    expect(
      getLanderApiBaseForAccountDomains([
        { hostname: "go.marca.com", status: "verified", purpose: "tracking" },
        { hostname: "www.marca.com", status: "verified", purpose: "hosting", is_default: true },
      ]),
    ).toBe("https://www.marca.com/api");
  });
});

describe("normalizeToApiBaseUrl", () => {
  it("appends /api to origin", () => {
    expect(normalizeToApiBaseUrl("https://example.com")).toBe("https://example.com/api");
  });
});

describe("account tracking on the public hostname", () => {
  const apex = {
    hostname: "marca.online",
    public_hostname: "www.marca.online",
    status: "verified",
    purpose: "both",
    is_default: true,
  };

  it("uses public_hostname for tracking and lander bases", () => {
    expect(getTrackApiBaseForAccountDomains([apex])).toBe("https://www.marca.online/api");
    expect(getLanderApiBaseForAccountDomains([apex])).toBe("https://www.marca.online/api");
  });

  it("falls back to the www DNS hint when public_hostname is absent", () => {
    const rest = { ...apex, public_hostname: null };
    expect(
      getTrackApiBaseForAccountDomains([
        { ...rest, hosting_dns_hint: { host: "www", target: "edge.dclickora.com", note: "" } },
      ]),
    ).toBe("https://www.marca.online/api");
  });
});

describe("account tracking domain eligibility", () => {
  const live = { status: "verified", purpose: "both", live_at: "2026-12-01T00:00:00.000Z" };

  it("skips paused, down and not-yet-live domains like the backend", () => {
    expect(
      getTrackApiBaseForAccountDomains([
        { ...live, hostname: "paused.test", is_default_tracking: true, is_active: false },
        { ...live, hostname: "down.test", health_status: "down", is_default: true },
        { ...live, hostname: "new.test", live_at: null, purpose: "tracking" },
        { ...live, hostname: "ok.test" },
      ]),
    ).toBe("https://ok.test/api");
    expect(getTrackApiBaseForAccountDomains([{ ...live, hostname: "new.test", live_at: null }])).toBeNull();
  });

  it("respects routing priority", () => {
    expect(
      getTrackApiBaseForAccountDomains([
        { ...live, hostname: "b.test", purpose: "tracking", routing_priority: 50 },
        { ...live, hostname: "a.test", purpose: "tracking", routing_priority: 10 },
      ]),
    ).toBe("https://a.test/api");
  });
});
