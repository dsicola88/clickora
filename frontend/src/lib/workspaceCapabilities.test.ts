import { describe, expect, it } from "vitest";
import type { User } from "@/types/api";
import { userCanEditPresellCustomHtml, userCanWritePresells } from "./workspaceCapabilities";

const base = { id: "owner-1", email: "o@x.test", full_name: "O" } as unknown as User;

describe("userCanEditPresellCustomHtml", () => {
  it("dono na própria conta pode", () => {
    expect(userCanEditPresellCustomHtml({ ...base, tenant_user_id: "owner-1", workspace_role: "owner" })).toBe(true);
  });

  it("sessão antiga sem tenant_user_id é a própria conta", () => {
    expect(userCanEditPresellCustomHtml(base)).toBe(true);
  });

  it("admin e membro no workspace de outro dono não podem, mesmo podendo escrever presells", () => {
    for (const role of ["admin", "member"] as const) {
      const u = { ...base, id: "m-1", tenant_user_id: "owner-1", workspace_role: role } as User;
      expect(userCanWritePresells(u)).toBe(true);
      expect(userCanEditPresellCustomHtml(u)).toBe(false);
    }
  });

  it("membro com permissão extra presells:write continua sem HTML personalizado", () => {
    const u = {
      ...base,
      id: "v-1",
      tenant_user_id: "owner-1",
      workspace_role: "viewer",
      workspace_permissions: ["presells:write"],
    } as User;
    expect(userCanWritePresells(u)).toBe(true);
    expect(userCanEditPresellCustomHtml(u)).toBe(false);
  });

  it("sem utilizador não pode", () => {
    expect(userCanEditPresellCustomHtml(null)).toBe(false);
  });
});
