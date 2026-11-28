import { describe, expect, it } from "vitest";
import { domainFailoverReadiness } from "./domainFailoverReadiness";

const v = (extra: Record<string, unknown> = {}) => ({ status: "verified", purpose: "both", ...extra });

describe("domainFailoverReadiness", () => {
  it("sem domínios verificados não mostra nada", () => {
    expect(domainFailoverReadiness([], { can_add: true })).toBe("none");
    expect(domainFailoverReadiness([{ status: "pending", purpose: "both" }], { can_add: true })).toBe("none");
  });

  it("um domínio e plano com espaço: sugere adicionar o segundo", () => {
    expect(domainFailoverReadiness([v({ routing_role: "primary" })], { can_add: true })).toBe("needs_second_domain");
    expect(domainFailoverReadiness([v()], undefined)).toBe("needs_second_domain");
  });

  it("um domínio e quota esgotada: limite do plano", () => {
    expect(domainFailoverReadiness([v({ routing_role: "primary" })], { can_add: false })).toBe("plan_single_domain");
  });

  it("dois domínios sem Backup: pede para definir o papel", () => {
    const list = [v({ routing_role: "primary" }), v({ routing_role: "standby" })];
    expect(domainFailoverReadiness(list, { can_add: true })).toBe("needs_backup_role");
  });

  it("dois domínios com Backup: pronto", () => {
    const list = [v({ routing_role: "primary" }), v({ routing_role: "backup" })];
    expect(domainFailoverReadiness(list, { can_add: false })).toBe("ready");
  });

  it("domínios só de tracking ou pausados não contam como destino de páginas", () => {
    const list = [v({ routing_role: "primary" }), v({ purpose: "tracking", routing_role: "backup" })];
    expect(domainFailoverReadiness(list, { can_add: true })).toBe("needs_second_domain");
    const paused = [v({ routing_role: "primary" }), v({ routing_role: "backup", is_active: false })];
    expect(domainFailoverReadiness(paused, { can_add: true })).toBe("needs_second_domain");
  });
});
