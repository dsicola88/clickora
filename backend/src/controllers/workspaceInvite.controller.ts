import type { Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { systemPrisma } from "../lib/prisma";
import { actorUserId } from "../lib/requestContext";
import { appendWorkspaceAuditLog } from "../lib/workspaceAudit";
import { workspaceCanManageMembers } from "../lib/rbac";
import { inviteRespondBlock } from "../lib/workspaceInvite";
import { workspaceMaxMembersForOwner, workspaceSeatGate } from "./workspace.controller";

class InviteAlreadyHandledError extends Error {}

class SeatLimitError extends Error {
  constructor(readonly body: Record<string, unknown>) {
    super("workspace member limit");
  }
}

async function actorEmail(userId: string): Promise<string | null> {
  const u = await systemPrisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  return u?.email ?? null;
}

async function actorMembership(workspaceId: string, userId: string) {
  return systemPrisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
}

export const workspaceInviteController = {
  /** Convites pendentes dirigidos ao utilizador autenticado. */
  async listMine(req: Request, res: Response) {
    const actor = actorUserId(req);
    const email = await actorEmail(actor);
    if (!email) return res.status(401).json({ error: "Sessão inválida." });
    const now = new Date();
    const rows = await systemPrisma.workspaceInvite.findMany({
      where: { email, status: "pending", expiresAt: { gt: now } },
      include: { workspace: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
    });
    const inviterIds = [...new Set(rows.map((r) => r.invitedByUserId))];
    const inviters = inviterIds.length
      ? await systemPrisma.user.findMany({ where: { id: { in: inviterIds } }, select: { id: true, email: true } })
      : [];
    const inviterEmail = new Map(inviters.map((u) => [u.id, u.email]));
    res.json(
      rows.map((r) => ({
        invite_id: r.id,
        workspace_id: r.workspace.id,
        workspace_name: r.workspace.name,
        role: r.role,
        invited_by_email: inviterEmail.get(r.invitedByUserId) ?? null,
        created_at: r.createdAt.toISOString(),
        expires_at: r.expiresAt.toISOString(),
      })),
    );
  },

  /** Aceitar: cria a membership só agora, com quota revalidada e confirmação única. Exige e-mail confirmado. */
  async accept(req: Request, res: Response) {
    const inviteId = req.params.inviteId?.trim();
    if (!inviteId) return res.status(400).json({ error: "Convite em falta." });
    const actor = actorUserId(req);
    const me = await systemPrisma.user.findUnique({
      where: { id: actor },
      select: { email: true, emailVerifiedAt: true },
    });
    if (!me) return res.status(401).json({ error: "Sessão inválida." });
    if (!me.emailVerifiedAt) {
      return res.status(403).json({ error: "Confirme o seu e-mail antes de aceitar convites.", code: "email_not_verified" });
    }
    const email = me.email;

    const invite = await systemPrisma.workspaceInvite.findUnique({ where: { id: inviteId } });
    const now = new Date();
    const block = inviteRespondBlock({ invite, userEmail: email, now });
    if (block === "not_found") return res.status(404).json({ error: "Convite não encontrado." });
    if (block === "already_responded") return res.status(409).json({ error: "Este convite já foi respondido.", code: "invite_closed" });
    if (block === "expired") return res.status(410).json({ error: "Este convite expirou. Peça um novo convite.", code: "invite_expired" });
    if (!invite) return res.status(404).json({ error: "Convite não encontrado." });

    const workspace = await systemPrisma.workspace.findUnique({
      where: { id: invite.workspaceId },
      select: { id: true, ownerUserId: true },
    });
    if (!workspace) return res.status(404).json({ error: "Workspace não encontrado." });

    const maxMembers = await workspaceMaxMembersForOwner(workspace.ownerUserId);

    try {
      await systemPrisma.$transaction(async (tx) => {
        /**
         * Lock por workspace antes de contar: dois aceites simultâneos não passam os dois
         * pelo mesmo último lugar (a contagem fora da transação deixava essa corrida aberta).
         */
        await tx.$queryRaw`SELECT id FROM "workspaces" WHERE id = ${workspace.id} FOR UPDATE`;
        const already = await tx.workspaceMember.findUnique({
          where: { workspaceId_userId: { workspaceId: workspace.id, userId: actor } },
          select: { userId: true },
        });
        if (!already) {
          const used = await tx.workspaceMember.count({ where: { workspaceId: workspace.id } });
          const seatGate = workspaceSeatGate(maxMembers, used);
          if (!seatGate.ok) {
            /** Quem aceita não é o dono: a mensagem não lhe pede upgrade. */
            throw new SeatLimitError({
              error: "O workspace atingiu o limite de membros do plano. Peça ao dono para libertar um lugar.",
              code: "WORKSPACE_MEMBER_LIMIT",
              max_members: maxMembers,
              used,
            });
          }
        }
        const claimed = await tx.workspaceInvite.updateMany({
          where: { id: invite.id, status: "pending" },
          data: { status: "accepted", respondedAt: now, respondedByUserId: actor },
        });
        if (claimed.count !== 1) throw new InviteAlreadyHandledError();
        if (!already) {
          await tx.workspaceMember.create({
            data: { workspaceId: workspace.id, userId: actor, role: invite.role },
          });
        }
      });
    } catch (e) {
      if (e instanceof SeatLimitError) {
        return res.status(403).json(e.body);
      }
      if (e instanceof InviteAlreadyHandledError) {
        return res.status(409).json({ error: "Este convite já foi respondido.", code: "invite_closed" });
      }
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
        return res.status(409).json({ error: "Já pertence a este workspace.", code: "already_member" });
      }
      throw e;
    }

    await appendWorkspaceAuditLog({
      workspaceId: workspace.id,
      actorUserId: actor,
      action: "workspace.invite_accepted",
      resourceType: "workspace_invite",
      resourceId: invite.id,
      metadata: { role: invite.role },
    });

    res.json({ ok: true, status: "accepted", workspace_id: workspace.id, role: invite.role });
  },

  async decline(req: Request, res: Response) {
    const inviteId = req.params.inviteId?.trim();
    if (!inviteId) return res.status(400).json({ error: "Convite em falta." });
    const actor = actorUserId(req);
    const email = await actorEmail(actor);
    if (!email) return res.status(401).json({ error: "Sessão inválida." });

    const invite = await systemPrisma.workspaceInvite.findUnique({ where: { id: inviteId } });
    const now = new Date();
    const block = inviteRespondBlock({ invite, userEmail: email, now });
    if (block === "not_found" || !invite) return res.status(404).json({ error: "Convite não encontrado." });
    if (block === "already_responded") return res.status(409).json({ error: "Este convite já foi respondido.", code: "invite_closed" });
    if (block === "expired") return res.status(410).json({ error: "Este convite expirou.", code: "invite_expired" });

    const claimed = await systemPrisma.workspaceInvite.updateMany({
      where: { id: invite.id, status: "pending" },
      data: { status: "declined", respondedAt: now, respondedByUserId: actor },
    });
    if (claimed.count !== 1) {
      return res.status(409).json({ error: "Este convite já foi respondido.", code: "invite_closed" });
    }

    await appendWorkspaceAuditLog({
      workspaceId: invite.workspaceId,
      actorUserId: actor,
      action: "workspace.invite_declined",
      resourceType: "workspace_invite",
      resourceId: invite.id,
    });

    res.json({ ok: true, status: "declined" });
  },

  /** Convites pendentes do workspace (dono/admin). */
  async listForWorkspace(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    if (!wid) return res.status(400).json({ error: "workspaceId em falta" });
    const actor = actorUserId(req);
    const m = await actorMembership(wid, actor);
    if (!m || !workspaceCanManageMembers(m.role)) {
      return res.status(403).json({ error: "Sem permissão para ver convites." });
    }
    const now = new Date();
    const rows = await systemPrisma.workspaceInvite.findMany({
      where: { workspaceId: wid, status: "pending", expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });
    res.json(
      rows.map((r) => ({
        invite_id: r.id,
        email: r.email,
        role: r.role,
        created_at: r.createdAt.toISOString(),
        expires_at: r.expiresAt.toISOString(),
      })),
    );
  },

  async revoke(req: Request, res: Response) {
    const wid = req.params.workspaceId?.trim();
    const inviteId = req.params.inviteId?.trim();
    if (!wid || !inviteId) return res.status(400).json({ error: "Parâmetros em falta" });
    const actor = actorUserId(req);
    const m = await actorMembership(wid, actor);
    if (!m || !workspaceCanManageMembers(m.role)) {
      return res.status(403).json({ error: "Sem permissão para gerir convites." });
    }
    const claimed = await systemPrisma.workspaceInvite.updateMany({
      where: { id: inviteId, workspaceId: wid, status: "pending" },
      data: { status: "revoked", respondedAt: new Date(), respondedByUserId: actor },
    });
    if (claimed.count !== 1) return res.status(404).json({ error: "Convite pendente não encontrado." });

    await appendWorkspaceAuditLog({
      workspaceId: wid,
      actorUserId: actor,
      action: "workspace.invite_revoked",
      resourceType: "workspace_invite",
      resourceId: inviteId,
    });
    res.status(204).end();
  },
};
