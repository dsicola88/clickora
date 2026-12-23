import { describe, expect, it } from "vitest";
import {
  VERCEL_APEX_A_RECORD,
  buildVercelCnameHint,
  dnsRecordNameForHostname,
  mergeCustomDomainDto,
  resolveHostingDnsHint,
  resolvePendingDnsForDisplay,
} from "./customDomainDnsDisplay";
import type { CustomDomainDto } from "@/types/api";

describe("buildVercelCnameHint — domínio registável com sufixos de dois níveis", () => {
  it("apex .com.br / .co.uk → A que a Vercel pede em @", () => {
    for (const h of ["meusite.com.br", "shop.co.uk", "loja.com.au", "promo.co.za", "z.com.pt"]) {
      const hint = buildVercelCnameHint(h);
      expect(hint.host, h).toBe("@");
      expect(hint.target, h).toBe(VERCEL_APEX_A_RECORD);
      expect(hint.target, h).toBe("216.198.79.1");
    }
    expect(buildVercelCnameHint("example.com").host).toBe("@");
  });

  it("subdomínio de vários níveis → CNAME com o nome relativo completo", () => {
    const hint = buildVercelCnameHint("promo.lp.example.com");
    expect(hint.host).toBe("promo.lp");
    expect(hint.target).toBe("cname.vercel-dns.com");
    expect(buildVercelCnameHint("www.meusite.com.br").host).toBe("www");
    expect(dnsRecordNameForHostname("a.b.meusite.com.br")).toBe("a.b");
    expect(dnsRecordNameForHostname("lp.marca.co.uk")).toBe("lp");
  });
});

const basePending = {
  id: "d1",
  hostname: "loja.marca.com",
  verification_token: "tok123",
  status: "pending",
  verified_at: null,
  is_default: false,
  hosting_mode: "isolated_cf",
  vercel_domain_registered: false,
  hosting_legacy_vercel: false,
} as unknown as CustomDomainDto;

describe("resolvePendingDnsForDisplay — isolate-only", () => {
  it("domínio isolado com pending_dns da API devolve modo isolated_cf", () => {
    const p = resolvePendingDnsForDisplay({
      ...basePending,
      pending_dns: {
        mode: "isolated_cf",
        cname: {
          host: "loja",
          target: "clickora-production-f24a0a3c.up.railway.app",
          note: "",
        },
        txt_name: "_dclickora-verify.loja.marca.com",
        txt_value: "dclickora-verification=tok123",
        edge_target: "clickora-production-f24a0a3c.up.railway.app",
        note: "Hosting isolado",
      },
    });
    expect(p?.mode).toBe("isolated_cf");
    expect(p && "cname" in p ? p.cname.target : null).toBe("clickora-production-f24a0a3c.up.railway.app");
  });

  it("sem pending_dns mas hosting_mode isolated_cf → fallback Railway + TXT", () => {
    const p = resolvePendingDnsForDisplay({ ...basePending });
    expect(p?.mode).toBe("isolated_cf");
    expect(p && "cname" in p ? p.cname.target : null).toBe("clickora-production-f24a0a3c.up.railway.app");
    expect(p && "txt_value" in p ? p.txt_value : null).toBe("dclickora-verification=tok123");
  });

  it("legado Vercel (pending) → null (migrar antes de ver DNS)", () => {
    const p = resolvePendingDnsForDisplay({
      ...basePending,
      hosting_mode: "shared_edge",
      vercel_domain_registered: true,
      hosting_legacy_vercel: true,
      pending_dns: {
        mode: "vercel",
        cname: { host: "loja", target: "cname.vercel-dns.com", note: "" },
        vercel_txt: [],
        txt_name: "_dclickora-verify.loja.marca.com",
        txt_value: "dclickora-verification=tok123",
        vercel_verified_immediately: false,
        note: "",
      },
    } as CustomDomainDto);
    expect(p).toBeNull();
  });

  it("resposta vercel antiga sem flag legacy → ignora e usa isolated se hosting_mode isolated", () => {
    const p = resolvePendingDnsForDisplay({
      ...basePending,
      pending_dns: {
        mode: "vercel",
        cname: { host: "loja", target: "cname.vercel-dns.com", note: "" },
        vercel_txt: [],
        txt_name: "_dclickora-verify.loja.marca.com",
        txt_value: "dclickora-verification=tok123",
        vercel_verified_immediately: false,
        note: "",
      },
    });
    expect(p?.mode).toBe("isolated_cf");
    expect(p && "cname" in p ? p.cname.target : null).not.toContain("vercel");
  });

  it("domínio já verificado e HTTPS pronto não mostra cartão pendente", () => {
    expect(
      resolvePendingDnsForDisplay({
        ...basePending,
        status: "verified",
        https_ready: true,
      } as CustomDomainDto),
    ).toBeNull();
  });

  it("domínio isolado verificado sem HTTPS continua a mostrar CNAME único e TXT", () => {
    const p = resolvePendingDnsForDisplay({
      ...basePending,
      status: "verified",
      https_ready: false,
      pending_dns: {
        mode: "isolated_cf",
        cname: { host: "loja", target: "g05ns7.up.railway.app", note: "" },
        txt_name: "_dclickora-verify.loja.marca.com",
        txt_value: "dclickora-verification=tok123",
        railway_txt_name: "_railway-verify.loja",
        railway_txt_value: "railway-verify=abc",
        edge_target: "g05ns7.up.railway.app",
        note: "Hosting isolado",
      },
    } as CustomDomainDto);
    expect(p?.mode).toBe("isolated_cf");
    expect(p && "cname" in p ? p.cname.target : null).toBe("g05ns7.up.railway.app");
    expect(p && "railway_txt_name" in p ? p.railway_txt_name : null).toBe("_railway-verify.loja");
  });

  it("Cloudflare for SaaS: mantém alvo edge e TXT _cf-custom-hostname", () => {
    const p = resolvePendingDnsForDisplay({
      ...basePending,
      pending_dns: {
        mode: "isolated_cf",
        cname: { host: "@", target: "edge.dclickora.com", note: "" },
        txt_name: "_dclickora-verify.loja.marca.com",
        txt_value: "dclickora-verification=tok123",
        edge_txt_name: "_cf-custom-hostname.loja.marca.com",
        edge_txt_value: "uuid-1",
        edge_target: "edge.dclickora.com",
        note: "Hosting isolado",
      },
    } as CustomDomainDto);
    expect(p && "cname" in p ? p.cname.target : null).toBe("edge.dclickora.com");
    expect(p && "edge_txt_name" in p ? p.edge_txt_name : null).toBe("_cf-custom-hostname.loja.marca.com");
  });
});

describe("resolveHostingDnsHint — isolate-only", () => {
  it("verificado isolado → hint Railway", () => {
    const h = resolveHostingDnsHint({
      ...basePending,
      status: "verified",
      hosting_mode: "isolated_cf",
    } as CustomDomainDto);
    expect(h?.target).toBe("clickora-production-f24a0a3c.up.railway.app");
  });

  it("verificado isolado prefere o CNAME único devolvido pela API", () => {
    const h = resolveHostingDnsHint({
      ...basePending,
      status: "verified",
      hosting_mode: "isolated_cf",
      hosting_dns_hint: {
        host: "loja",
        target: "g05ns7.up.railway.app",
        note: "único",
      },
    } as CustomDomainDto);
    expect(h?.target).toBe("g05ns7.up.railway.app");
  });

  it("go-live sem hint não apaga o CNAME único já carregado", () => {
    const merged = mergeCustomDomainDto(
      {
        ...basePending,
        status: "verified",
        hosting_dns_hint: { host: "loja", target: "g05ns7.up.railway.app", note: "único" },
      } as CustomDomainDto,
      {
        ...basePending,
        status: "verified",
        ssl_state: "ssl_provisioning",
      } as CustomDomainDto,
    );
    expect(merged.hosting_dns_hint?.target).toBe("g05ns7.up.railway.app");
  });

  it("legado Vercel verificado → null", () => {
    expect(
      resolveHostingDnsHint({
        ...basePending,
        status: "verified",
        hosting_mode: "shared_edge",
        hosting_legacy_vercel: true,
        vercel_domain_registered: true,
      } as CustomDomainDto),
    ).toBeNull();
  });
});
