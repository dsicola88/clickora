import type { User } from "@/types/api";

/** Valores estáveis alinhados com `backend/src/lib/rbac.ts`. */
export const WORKSPACE_EXTRA_PERMS = {
  rotators_write: "rotators:write",
  presells_write: "presells:write",
  integrations_write: "integrations:write",
} as const;

function extraList(user: User | null | undefined): string[] {
  return user?.workspace_permissions ?? [];
}

function hasExtra(user: User | null | undefined, perm: string): boolean {
  return extraList(user).includes(perm);
}

/** Igual a `workspaceCanWriteRotators` no servidor. */
export function userCanWriteRotators(user: User | null | undefined): boolean {
  if (!user) return false;
  if (hasExtra(user, WORKSPACE_EXTRA_PERMS.rotators_write)) return true;
  const r = user.workspace_role ?? "owner";
  return r === "owner" || r === "admin" || r === "member";
}

/** Igual a `workspaceCanWritePresells` no servidor. */
export function userCanWritePresells(user: User | null | undefined): boolean {
  if (!user) return false;
  if (hasExtra(user, WORKSPACE_EXTRA_PERMS.presells_write)) return true;
  const r = user.workspace_role ?? "owner";
  return r === "owner" || r === "admin" || r === "member";
}

/** Igual a `workspaceCanWriteIntegrations` no servidor. */
export function userCanWriteIntegrations(user: User | null | undefined): boolean {
  if (!user) return false;
  if (hasExtra(user, WORKSPACE_EXTRA_PERMS.integrations_write)) return true;
  const r = user.workspace_role ?? "owner";
  return r === "owner" || r === "admin" || r === "member";
}

/** Igual a `workspaceCanWriteCampaigns` no servidor. */
export function userCanWriteCampaigns(user: User | null | undefined): boolean {
  if (!user) return false;
  if (hasExtra(user, WORKSPACE_EXTRA_PERMS.presells_write)) return true;
  const r = user.workspace_role ?? "owner";
  return r === "owner" || r === "admin" || r === "member";
}

/** Igual a `denyRestrictedPresellHtml` no servidor: HTML personalizado só pelo dono da conta. */
export function userCanEditPresellCustomHtml(user: User | null | undefined): boolean {
  if (!user) return false;
  return !user.tenant_user_id || user.tenant_user_id === user.id;
}

/** Igual a `workspaceCanManageApiKeys` no servidor. */
export function userCanManageApiKeys(user: User | null | undefined): boolean {
  if (!user) return false;
  const r = user.workspace_role ?? "owner";
  return r === "owner" || r === "admin";
}

/** Igual a `denyIfCannotWriteDomains` no servidor: só dono/admin gerem domínios. */
export function userCanManageDomains(user: User | null | undefined): boolean {
  return userCanManageApiKeys(user);
}

/** Igual a `workspaceCanReadIntegrationSecrets` no servidor (URLs de postback com token): só dono e admin. */
export function userCanReadIntegrationSecrets(user: User | null | undefined): boolean {
  if (!user) return false;
  const r = user.workspace_role ?? "owner";
  return r === "owner" || r === "admin";
}
