import type { Request, Response } from "express";
import { z } from "zod";
import { Prisma, WorkspaceRole } from "@prisma/client";
import { systemPrisma } from "../lib/prisma";
import { actorUserId, billingUserId } from "../lib/requestContext";
import { findRestrictedHtmlChanges, type RestrictedHtmlBlobs } from "../lib/presellHtmlPolicy";
import { appendWorkspaceAuditLog } from "../lib/workspaceAudit";
import {
  parseExtraPermissions,
  workspaceCanManageApiKeys,
  workspaceCanManageMembers,
  workspaceCanReadIntegrationSecrets,
  workspaceCanWriteCampaigns,
  workspaceCanWriteIntegrations,
  workspaceCanWritePresells,
  workspaceCanWriteRotators,
} from "../lib/rbac";
import { resolveWorkspaceIdForRequest, loadActorWorkspaceMember } from "../lib/workspaceRequest";
import { resolveWorkspaceSessionForSwitch } from "../lib/workspaceSession";
import { signToken } from "../lib/jwt";
import {
  effectiveMaxWorkspaceMembersFromPlan,
  fallbackMaxWorkspaceMembers,
} from "../lib/planSeatRotatorLimits";
import { findUserIdByEmail } from "../lib/userEmailLookup";
import { serializeUser } from "./auth.controller";
import { inviteExpiresAt, isInviteActive, normalizeInviteEmail } from "../lib/workspaceInvite";

export function workspaceSeatGate(
  maxMembers: number | null,
  used: number,
): { ok: true } | { ok: false; status: 403; body: Record<string, unknown> } {
  if (maxMembers == null || used < maxMembers) return { ok: true };
  return {
    ok: false,
    status: 403,
    body: {
      error: `Limite de ${maxMembers} membro(s) no plano atingido. Faça upgrade para convidar a equipa.`,
      code: "WORKSPACE_MEMBER_LIMIT",
      max_members: maxMembers,
      used,
    },
  };
}

/**
 * Quota do dono do workspace `:workspaceId`, não do tenant activo de quem convida.
 * systemPrisma: o cliente tenant-safe só vê o tenant da sessão.
 */
/** Limite de membros do plano do dono (null = ilimitado). */
export async function workspaceMaxMembersForOwner(ownerUserId: string): Promise<number | null> {
  const sub = await systemPrisma.subscription.findUnique({
    where: { userId: ownerUserId },
    select: { plan: { select: { type: true, maxWorkspaceMembers: true } } },
  });
  return sub?.plan
    ? effectiveMaxWorkspaceMembersFromPlan(sub.plan)
    : fallbackMaxWorkspaceMembers(null);
}

export async function assertWorkspaceSeatAvailable(workspaceId: string, ownerUserId: string) {
  const maxMembers = await workspaceMaxMembersForOwner(ownerUserId);
  const used = await systemPrisma.workspaceMember.count({ where: { workspaceId } });
  return workspaceSeatGate(maxMembers, used);
}

const addMemberSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(["admin", "member", "viewer"]),
});

const extraPermEnum = z.enum(["integrations:write", "rotators:write", "presells:write"]);

const patchMemberPermissionsSchema = z.object({
  permissions: z.union([z.array(extraPermEnum), z.null()]),
});

export const workspaceController = {
  async listMembers(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    if (!wid) return res.status(400).json({ error: "workspaceId em falta" });
    const actor = actorUserId(req);
    const access = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: actor } },
    });
    if (!access) return res.status(403).json({ error: "Sem acesso a este workspace." });

    const rows = await systemPrisma.workspaceMember.findMany({
      where: { workspaceId: wid },
      include: { user: { select: { id: true, email: true, fullName: true } } },
      orderBy: { createdAt: "asc" },
    });
    res.json(
      rows.map((r) => ({
        user_id: r.userId,
        email: r.user.email,
        name: r.user.fullName,
        role: r.role,
        permissions: parseExtraPermissions(r.permissions),
        created_at: r.createdAt.toISOString(),
      })),
    );
  },

  async listMine(req: Request, res: Response) {
    const actor = actorUserId(req);
    const activeId = req.user?.workspaceId ?? null;
    const rows = await systemPrisma.workspaceMember.findMany({
      where: { userId: actor },
      include: {
        workspace: { select: { id: true, name: true, ownerUserId: true, createdAt: true } },
      },
      orderBy: { createdAt: "asc" },
    });
    res.json(
      rows.map((r) => ({
        workspace_id: r.workspace.id,
        name: r.workspace.name,
        owner_user_id: r.workspace.ownerUserId,
        role: r.role,
        is_active: activeId != null && r.workspace.id === activeId,
        created_at: r.workspace.createdAt.toISOString(),
      })),
    );
  },

  /**
   * Troca o workspace activo e reemite JWT (tenant = dono do workspace).
   * Só membros; sem criar workspaces extra (ownerUserId continua único).
   */
  async switchWorkspace(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    if (!wid) return res.status(400).json({ error: "workspaceId em falta" });
    const actor = actorUserId(req);
    const sess = await resolveWorkspaceSessionForSwitch(actor, wid);
    if (!sess) {
      return res.status(403).json({ error: "Sem acesso a este workspace.", code: "workspace_forbidden" });
    }

    const user = await systemPrisma.user.findUnique({
      where: { id: actor },
      include: { roles: true, subscription: { include: { plan: true } } },
    });
    if (!user) return res.status(401).json({ error: "Utilizador não encontrado" });

    const billing = await systemPrisma.user.findUnique({
      where: { id: sess.tenantUserId },
      include: { subscription: { include: { plan: true } }, roles: true },
    });
    const ws = await systemPrisma.workspace.findUnique({
      where: { id: sess.workspaceId },
      select: { name: true },
    });

    const isPlatformAdmin = user.roles.some((r) => r.role === "admin" || r.role === "super_admin");
    const token = signToken({
      userId: user.id,
      email: user.email,
      tenantUserId: sess.tenantUserId,
      workspaceId: sess.workspaceId,
      workspaceRole: sess.workspaceRole,
      workspacePermissions: sess.workspacePermissions,
      purpose: "session",
    });

    await appendWorkspaceAuditLog({
      workspaceId: sess.workspaceId,
      actorUserId: actor,
      action: "workspace.switched",
      resourceType: "workspace",
      resourceId: sess.workspaceId,
    });

    res.json({
      token,
      user: serializeUser(user, req, {
        tenantUserId: sess.tenantUserId,
        workspaceId: sess.workspaceId,
        workspaceName: ws?.name ?? null,
        workspaceRole: sess.workspaceRole,
        workspacePermissions: sess.workspacePermissions,
        planSource:
          sess.tenantUserId !== user.id
            ? billing ?? user
            : isPlatformAdmin
              ? user
              : billing ?? user,
      }),
    });
  },

  async audit(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    if (!wid) return res.status(400).json({ error: "workspaceId em falta" });
    const take = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const member = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: actorUserId(req) } },
    });
    if (!member) return res.status(403).json({ error: "Sem acesso a este workspace." });

    const rows = await systemPrisma.workspaceAuditLog.findMany({
      where: { workspaceId: wid },
      orderBy: { createdAt: "desc" },
      take,
    });
    res.json(
      rows.map((r) => ({
        id: r.id,
        action: r.action,
        resource_type: r.resourceType,
        resource_id: r.resourceId,
        actor_user_id: r.actorUserId,
        metadata: r.metadata,
        created_at: r.createdAt.toISOString(),
      })),
    );
  },

  async addMember(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    if (!wid) return res.status(400).json({ error: "workspaceId em falta" });
    const parsed = addMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    }

    const { role, email } = parsed.data;
    const actor = actorUserId(req);
    const m = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: actor } },
    });
    if (!m || !workspaceCanManageMembers(m.role)) {
      return res.status(403).json({ error: "Sem permissão para gerir membros." });
    }

    const workspace = await systemPrisma.workspace.findUnique({
      where: { id: wid },
      select: { ownerUserId: true },
    });
    if (!workspace) return res.status(404).json({ error: "Workspace não encontrado." });

    const targetId = await findUserIdByEmail(email);
    const target = targetId ? await systemPrisma.user.findUnique({ where: { id: targetId } }) : null;
    if (!target) {
      return res.status(404).json({ error: "Não existe utilizador com este e-mail. A conta tem de estar registada primeiro." });
    }

    if (target.id === workspace.ownerUserId) {
      return res.status(400).json({ error: "O dono da conta já é membro implícito." });
    }

    const dup = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: target.id } },
    });
    if (dup) return res.status(409).json({ error: "Este utilizador já pertence ao workspace." });

    const pendingInvite = await systemPrisma.workspaceInvite.findFirst({
      where: { workspaceId: wid, email: normalizeInviteEmail(target.email), status: "pending" },
      orderBy: { createdAt: "desc" },
    });
    if (pendingInvite && isInviteActive(pendingInvite, new Date())) {
      return res.status(409).json({ error: "Já existe um convite pendente para este e-mail.", code: "invite_pending" });
    }

    const seatGate = await assertWorkspaceSeatAvailable(wid, workspace.ownerUserId);
    if (!seatGate.ok) {
      return res.status(seatGate.status).json(seatGate.body);
    }

    /**
     * Convite com aceitação: o utilizador só entra quando aceitar (ver workspaceInvite.controller).
     * A quota é revalidada no aceite, porque um convite pendente não ocupa lugar.
     */
    const now = new Date();
    const invite = await systemPrisma.workspaceInvite.create({
      data: {
        workspaceId: wid,
        email: normalizeInviteEmail(target.email),
        role: role as WorkspaceRole,
        invitedByUserId: actor,
        expiresAt: inviteExpiresAt(now),
      },
    });

    await appendWorkspaceAuditLog({
      workspaceId: wid,
      actorUserId: actor,
      action: "workspace.member_invited",
      resourceType: "workspace_invite",
      resourceId: invite.id,
      metadata: { email: target.email, role },
    });

    res.status(201).json({
      ok: true,
      status: "pending",
      invite_id: invite.id,
      user_id: target.id,
      role,
      expires_at: invite.expiresAt.toISOString(),
    });
  },

  async removeMember(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    const uid = req.params.userId?.trim();
    if (!wid || !uid) return res.status(400).json({ error: "Parâmetros em falta" });

    const actor = actorUserId(req);
    const m = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: actor } },
    });
    if (!m || !workspaceCanManageMembers(m.role)) {
      return res.status(403).json({ error: "Sem permissão para gerir membros." });
    }

    const victim = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: uid } },
    });
    if (!victim) return res.status(404).json({ error: "Membro não encontrado." });
    if (victim.role === "owner") {
      return res.status(400).json({ error: "Não é possível remover o dono do workspace." });
    }

    await systemPrisma.workspaceMember.delete({
      where: { workspaceId_userId: { workspaceId: wid, userId: uid } },
    });

    await appendWorkspaceAuditLog({
      workspaceId: wid,
      actorUserId: actor,
      action: "workspace.member_removed",
      resourceType: "user",
      resourceId: uid,
    });

    res.status(204).end();
  },

  async patchMemberPermissions(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    const uid = req.params.userId?.trim();
    if (!wid || !uid) return res.status(400).json({ error: "Parâmetros em falta" });

    const parsed = patchMemberPermissionsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    }
    const { permissions } = parsed.data;

    const actor = actorUserId(req);
    const actorRow = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: actor } },
    });
    if (!actorRow || !workspaceCanManageMembers(actorRow.role)) {
      return res.status(403).json({ error: "Sem permissão para gerir membros." });
    }

    const victim = await systemPrisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: wid, userId: uid } },
    });
    if (!victim) return res.status(404).json({ error: "Membro não encontrado." });
    if (victim.role === "owner") {
      return res.status(400).json({ error: "Não é possível alterar permissões extra do dono." });
    }

    const jsonVal = permissions === null ? Prisma.JsonNull : permissions;

    await systemPrisma.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId: wid, userId: uid } },
      data: { permissions: jsonVal },
    });

    await appendWorkspaceAuditLog({
      workspaceId: wid,
      actorUserId: actor,
      action: "workspace.member_permissions_updated",
      resourceType: "user",
      resourceId: uid,
      metadata: { permissions },
    });

    res.json({ ok: true, user_id: uid, permissions: permissions === null ? [] : permissions });
  },
};

/** Para controladores: nega escrita em rotadores se o papel não permitir. */
export async function denyIfCannotWriteRotators(req: Request, res: Response): Promise<boolean> {
  const wid = await resolveWorkspaceIdForRequest(req);
  if (!wid) return false;
  const { role, permissions } = await loadActorWorkspaceMember(req);
  if (!workspaceCanWriteRotators(role, permissions)) {
    res.status(403).json({ error: "Sem permissão para alterar rotadores neste workspace." });
    return true;
  }
  return false;
}

export async function denyIfCannotWritePresells(req: Request, res: Response): Promise<boolean> {
  const wid = await resolveWorkspaceIdForRequest(req);
  if (!wid) return false;
  const { role, permissions } = await loadActorWorkspaceMember(req);
  if (!workspaceCanWritePresells(role, permissions)) {
    res.status(403).json({ error: "Sem permissão para alterar presells neste workspace." });
    return true;
  }
  return false;
}

/**
 * HTML personalizado em presells (widgets HTML, código personalizado, espelhos, conteúdo ativo) só pelo
 * dono da conta. Admins e membros com permissão de presells mantêm o que existe, mas não o introduzem
 * nem alteram. Chamar depois de `denyIfCannotWritePresells`.
 */
/**
 * API key autentica sempre como o dono; conta como dono só se foi o dono a criá-la.
 * Chaves sem criador registado só podiam ser criadas pelo dono ou por admins → dono se não houver admins.
 */
async function requestActsAsAccountOwner(req: Request): Promise<boolean> {
  const owner = billingUserId(req);
  if (actorUserId(req) !== owner) return false;
  if (!req.apiKeyId) return true;
  if (req.apiKeyCreatedByUserId) return req.apiKeyCreatedByUserId === owner;
  const admins = await systemPrisma.workspaceMember.count({
    where: { role: "admin", userId: { not: owner }, workspace: { ownerUserId: owner } },
  });
  return admins === 0;
}

export async function denyRestrictedPresellHtml(
  req: Request,
  res: Response,
  args: {
    operation: "create" | "update" | "duplicate" | "variant_pack";
    presellId?: string | null;
    next: RestrictedHtmlBlobs;
    previous: RestrictedHtmlBlobs | null;
  },
): Promise<boolean> {
  if (await requestActsAsAccountOwner(req)) return false;
  const violations = findRestrictedHtmlChanges(args.next, args.previous);
  if (violations.length === 0) return false;

  const viaApiKey = Boolean(req.apiKeyId);
  const actor = (viaApiKey && req.apiKeyCreatedByUserId) || actorUserId(req);
  const kinds = [...new Set(violations.map((v) => v.kind))];
  const { workspaceId, role } = viaApiKey
    ? { workspaceId: await resolveWorkspaceIdForRequest(req), role: "api_key" }
    : await loadActorWorkspaceMember(req);
  if (workspaceId) {
    await appendWorkspaceAuditLog({
      workspaceId,
      actorUserId: actor,
      action: "presell.restricted_html_denied",
      resourceType: "presell",
      resourceId: args.presellId ?? null,
      metadata: {
        operation: args.operation,
        role,
        kinds,
        count: violations.length,
        ...(viaApiKey ? { api_key_id: req.apiKeyId } : {}),
      },
    });
  }
  console.warn(
    "[presell-html-policy] denied",
    JSON.stringify({ operation: args.operation, actor, role, kinds, presell_id: args.presellId ?? null }),
  );
  res.status(403).json({
    error:
      "Só o dono da conta pode criar ou alterar HTML personalizado (widgets HTML, código personalizado e páginas espelhadas).",
    code: "presell_html_owner_only",
    kinds,
  });
  return true;
}

export async function denyIfCannotWriteIntegrations(req: Request, res: Response): Promise<boolean> {
  const wid = await resolveWorkspaceIdForRequest(req);
  if (!wid) return false;
  const { role, permissions } = await loadActorWorkspaceMember(req);
  if (!workspaceCanWriteIntegrations(role, permissions)) {
    res.status(403).json({ error: "Sem permissão para alterar integrações neste workspace." });
    return true;
  }
  return false;
}

export async function denyIfCannotWriteCampaigns(req: Request, res: Response): Promise<boolean> {
  const wid = await resolveWorkspaceIdForRequest(req);
  if (!wid) return false;
  const { role, permissions } = await loadActorWorkspaceMember(req);
  if (!workspaceCanWriteCampaigns(role, permissions)) {
    res.status(403).json({ error: "Sem permissão para alterar campanhas neste workspace." });
    return true;
  }
  return false;
}

/** Domínios servem as Final URLs do Ads: apagar/promover um domínio parte campanhas ao vivo. */
export async function denyIfCannotWriteDomains(req: Request, res: Response): Promise<boolean> {
  const wid = await resolveWorkspaceIdForRequest(req);
  if (!wid) return false;
  const { role } = await loadActorWorkspaceMember(req);
  if (!workspaceCanManageApiKeys(role)) {
    res.status(403).json({ error: "Só o dono ou admin do workspace pode alterar domínios." });
    return true;
  }
  return false;
}

export async function denyIfCannotManageApiKeys(req: Request, res: Response): Promise<boolean> {
  const wid = await resolveWorkspaceIdForRequest(req);
  if (!wid) return false;
  const { role } = await loadActorWorkspaceMember(req);
  if (!workspaceCanManageApiKeys(role)) {
    res.status(403).json({ error: "Só o dono ou admin do workspace pode gerir API keys." });
    return true;
  }
  return false;
}

/** Dono/admin (ou sem workspace partilhado) pode ver segredos de integração. */
export async function actorCanReadIntegrationSecrets(req: Request): Promise<boolean> {
  const wid = await resolveWorkspaceIdForRequest(req);
  if (!wid) return true;
  const { role } = await loadActorWorkspaceMember(req);
  return workspaceCanReadIntegrationSecrets(role);
}

export async function denyIfCannotReadIntegrationSecrets(req: Request, res: Response): Promise<boolean> {
  if (!(await actorCanReadIntegrationSecrets(req))) {
    res.status(403).json({
      error: "Sem permissão para ver URLs de postback com token neste workspace.",
      code: "INTEGRATION_SECRETS_DENIED",
    });
    return true;
  }
  return false;
}
