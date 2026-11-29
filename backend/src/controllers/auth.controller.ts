import { Request, Response } from "express";
import { OAuth2Client } from "google-auth-library";
import { systemPrisma } from "../lib/prisma";
import { signToken, verifyToken } from "../lib/jwt";
import {
  resolveWorkspaceSessionForLogin,
  resolveWorkspaceSessionFromRequest,
} from "../lib/workspaceSession";
import { evaluateSubscriptionAccess } from "../lib/subscription";
import { z } from "zod";
import { AVATAR_LOCAL_MARKER, persistUserAvatar, removeUserAvatarFiles } from "../lib/avatarUpload";
import type { PlanType, SubscriptionStatus, WorkspaceRole } from "@prisma/client";
import { resolveDefaultPlanForSignup } from "../lib/defaultPlan";
import { effectiveMaxCustomDomainsFromPlan } from "../lib/customDomainLimits";
import {
  effectiveMaxTrafficRotatorsFromPlan,
  effectiveMaxWorkspaceMembersFromPlan,
} from "../lib/planSeatRotatorLimits";
import { hashPassword, passwordBcryptRounds, verifyPassword } from "../lib/passwordCrypto";
import { isTransactionalEmailConfigured, sendTransactionalEmail } from "../lib/mailer";
import { resolveGoogleLoginClientId } from "../lib/googleLoginClientId";
import type { JwtPayload } from "../lib/jwt";
import { isTokenIssuedBeforeRevocation } from "../lib/workspaceSessionGuard";
import { findUserIdByEmail, normalizeEmail } from "../lib/userEmailLookup";

/** Invalida todos os JWT já emitidos da conta. Falha (ex.: coluna em falta) não bloqueia a operação principal. */
async function revokeUserSessions(userId: string): Promise<boolean> {
  try {
    await systemPrisma.user.update({ where: { id: userId }, data: { sessionsRevokedAt: new Date() } });
    return true;
  } catch (err) {
    console.warn("[auth] não foi possível revogar sessões:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** Senha errada numa sessão válida: 400, porque o cliente trata qualquer 401 como sessão expirada. */
export function invalidPasswordBody(error: string) {
  return { error, code: "INVALID_PASSWORD" as const };
}

/** Novo token para a sessão atual (emitido depois da revogação, por isso continua válido). */
function reissueSessionToken(user: JwtPayload): string {
  return signToken({
    userId: user.userId,
    email: user.email,
    tenantUserId: user.tenantUserId,
    workspaceId: user.workspaceId,
    workspaceRole: user.workspaceRole,
    workspacePermissions: user.workspacePermissions,
    purpose: "session",
  });
}

const loginSchema = z.object({
  email: z.string().trim().min(1).email(),
  password: z.string().min(6),
});

const googleLoginSchema = z.object({
  id_token: z.string().min(20),
});

const registerSchema = z.object({
  email: z.string().trim().min(1).email(),
  password: z.string().min(6),
  full_name: z.string().trim().min(2),
  accept_policies: z.literal(true, {
    errorMap: () => ({ message: "Tem de aceitar os Termos e a Política de Privacidade." }),
  }),
});

const deleteAccountSchema = z.object({
  password: z.string().min(1, "Senha é obrigatória."),
});

function publicAvatarUrl(req: Request, user: { id: string; avatarUrl: string | null; updatedAt: Date }): string | null {
  if (!user.avatarUrl) return null;
  if (user.avatarUrl.startsWith("http")) return user.avatarUrl;
  if (user.avatarUrl === AVATAR_LOCAL_MARKER) {
    const host = `${req.protocol}://${req.get("host")}`;
    return `${host}/api/public/avatar/${user.id}?v=${user.updatedAt.getTime()}`;
  }
  return null;
}

type SerialUser = {
  id: string;
  email: string;
  fullName: string | null;
  workspaceId: string;
  avatarUrl: string | null;
  saleNotifyEmail: string | null;
  saleChime?: string | null;
  createdAt: Date;
  updatedAt: Date;
  mfaEnabled?: boolean;
  emailVerifiedAt?: Date | null;
  roles: { role: string }[];
  subscription: {
    status: SubscriptionStatus;
    endsAt: Date | null;
    plan: {
      name: string;
      type: string;
      maxPresellPages: number | null;
      maxClicksPerMonth: number | null;
      maxCustomDomains?: number | null;
      maxWorkspaceMembers?: number | null;
      maxTrafficRotators?: number | null;
      hasBranding: boolean;
      affiliateWebhookEnabled?: boolean;
      dpilotAdsEnabled?: boolean;
    } | null;
  } | null;
};

export function serializeUser(
  user: SerialUser,
  req: Request,
  opts?: {
    tenantUserId: string;
    /** Workspace activo da sessão (JWT); senão o UUID pessoal em `users.workspace_id`. */
    workspaceId?: string;
    workspaceName?: string | null;
    workspaceRole: WorkspaceRole;
    workspacePermissions?: string[];
    /** Limites de plano da conta de faturação (ex.: dono do workspace). */
    planSource?: SerialUser;
  },
) {
  const role = user.roles[0]?.role || "user";
  const planFrom = opts?.planSource ?? user;
  const plan = planFrom.subscription?.plan;
  const workspacePermissions = opts?.workspacePermissions ?? [];
  const actorIsPlatformAdmin = user.roles.some((r) => r.role === "admin" || r.role === "super_admin");
  const subAccess = evaluateSubscriptionAccess(planFrom.subscription);
  return {
    id: user.id,
    name: user.fullName || "",
    email: user.email,
    workspace_id: opts?.workspaceId ?? user.workspaceId,
    workspace_name: opts?.workspaceName ?? null,
    tenant_user_id: opts?.tenantUserId ?? user.id,
    workspace_role: opts?.workspaceRole ?? "owner",
    workspace_permissions: workspacePermissions,
    role,
    avatar_url: publicAvatarUrl(req, user),
    created_at: user.createdAt.toISOString(),
    sale_notify_email: user.saleNotifyEmail ?? "",
    sale_chime: user.saleChime || "kaching",
    mfa_enabled: Boolean((user as { mfaEnabled?: boolean }).mfaEnabled),
    email_verified: Boolean(user.emailVerifiedAt),
    /** Espelho de `requireActiveSubscription` (admins de plataforma ignoram). */
    subscription_status: planFrom.subscription?.status ?? null,
    subscription_allowed: actorIsPlatformAdmin || subAccess.allowed,
    subscription_block_code: actorIsPlatformAdmin || subAccess.allowed ? null : subAccess.reason ?? "subscription_expired",
    plan: plan
      ? {
          plan_name: plan.name,
          plan_type: plan.type,
          max_pages: plan.maxPresellPages,
          max_clicks: plan.maxClicksPerMonth,
          max_custom_domains: effectiveMaxCustomDomainsFromPlan({
            type: plan.type as PlanType,
            maxCustomDomains:
              typeof plan.maxCustomDomains === "number" ? plan.maxCustomDomains : null,
          }),
          max_workspace_members: effectiveMaxWorkspaceMembersFromPlan({
            type: plan.type as PlanType,
            maxWorkspaceMembers:
              typeof plan.maxWorkspaceMembers === "number" ? plan.maxWorkspaceMembers : null,
          }),
          max_traffic_rotators: effectiveMaxTrafficRotatorsFromPlan({
            type: plan.type as PlanType,
            maxTrafficRotators:
              typeof plan.maxTrafficRotators === "number" ? plan.maxTrafficRotators : null,
          }),
          has_branding: plan.hasBranding,
          affiliate_webhook_enabled:
            typeof plan.affiliateWebhookEnabled === "boolean" ? plan.affiliateWebhookEnabled : false,
          dpilot_ads_enabled:
            typeof plan.dpilotAdsEnabled === "boolean" ? plan.dpilotAdsEnabled : false,
        }
      : null,
  };
}

async function serializeUserWithSession(user: SerialUser, req: Request) {
  const sess = await resolveWorkspaceSessionFromRequest(user.id, req.user?.workspaceId);
  const billing = await systemPrisma.user.findUnique({
    where: { id: sess.tenantUserId },
    include: { subscription: { include: { plan: true } }, roles: true },
  });
  const isPlatformAdmin = user.roles.some((r) => r.role === "admin" || r.role === "super_admin");
  // Em workspace alheio, o plano de UI tem de ser o do tenant de faturação (gates dPilot/webhook).
  const planSource =
    sess.tenantUserId !== user.id
      ? billing ?? user
      : isPlatformAdmin
        ? user
        : billing ?? user;
  return serializeUser(user, req, {
    tenantUserId: sess.tenantUserId,
    workspaceId: sess.workspaceId,
    workspaceName: sess.workspaceName ?? null,
    workspaceRole: sess.workspaceRole,
    workspacePermissions: sess.workspacePermissions,
    planSource,
  });
}

/**
 * Envia o link de confirmação (válido 48 h). Não bloqueia o registo: sem SMTP a conta fica
 * pendente de confirmação e o utilizador pode reenviar mais tarde.
 */
async function sendEmailVerification(user: { id: string; email: string }): Promise<{ sent: boolean; reason?: string }> {
  if (!isTransactionalEmailConfigured()) return { sent: false, reason: "not_configured" };
  const token = signToken({ userId: user.id, email: user.email, purpose: "email_verify" }, "48h");
  const frontendBase =
    process.env.PUBLIC_APP_URL?.replace(/\/$/, "") ||
    process.env.FRONTEND_URL?.replace(/\/$/, "") ||
    "http://localhost:8080";
  const url = `${frontendBase}/verify-email?token=${encodeURIComponent(token)}`;
  return sendTransactionalEmail({
    to: user.email,
    subject: "Confirme o seu e-mail — dclickora",
    text: [
      "Bem-vindo à dclickora.",
      "",
      `Confirme o seu e-mail neste link (válido por 48 horas): ${url}`,
      "",
      "Se não criou esta conta, ignore este e-mail.",
    ].join("\n"),
    html: `<p>Bem-vindo à <strong>dclickora</strong>.</p>
<p><a href="${url}">Confirmar e-mail</a> (válido por 48 horas)</p>
<p style="color:#666;font-size:13px">Se não criou esta conta, ignore este e-mail.</p>`,
  });
}

export const authController = {
  async login(req: Request, res: Response) {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });

    const { email, password } = parsed.data;
    const userId = await findUserIdByEmail(email);
    const user = userId
      ? await systemPrisma.user.findUnique({
          where: { id: userId },
          include: {
            roles: true,
            subscription: { include: { plan: true } },
          },
        })
      : null;

    if (!user || !(await verifyPassword(password, user.password))) {
      return res.status(401).json({ error: "E-mail ou senha incorretos" });
    }

    const sess = await resolveWorkspaceSessionForLogin(user.id);
    // Evita 2.ª round-trip quando o tenant de faturação é o próprio utilizador (caso comum).
    const billing =
      sess.tenantUserId === user.id
        ? user
        : await systemPrisma.user.findUnique({
            where: { id: sess.tenantUserId },
            include: { subscription: { include: { plan: true } }, roles: true },
          });
    if (!billing) {
      return res.status(401).json({ error: "Conta não encontrada" });
    }

    const isPlatformAdmin = user.roles.some((r) => r.role === "admin" || r.role === "super_admin");
    // Persistir expired se o período acabou — não bloquear o login: o FE redirecciona
    // para /planos via subscription_allowed (admins de plataforma passam sempre).
    let subRow = isPlatformAdmin ? user.subscription : billing.subscription;
    const access = evaluateSubscriptionAccess(subRow);
    if (access.shouldMarkExpired && subRow && subRow.status !== "expired") {
      await systemPrisma.subscription.update({
        where: { id: subRow.id },
        data: { status: "expired" },
      });
      subRow = await systemPrisma.subscription.findUnique({
        where: { id: subRow.id },
        include: { plan: true },
      });
      if (!isPlatformAdmin && subRow && billing.subscription) {
        billing.subscription = subRow as typeof billing.subscription;
      }
      if (isPlatformAdmin && subRow && user.subscription) {
        user.subscription = subRow as typeof user.subscription;
      }
    }

    if (user.mfaEnabled) {
      const { signMfaPendingToken } = await import("../lib/mfa");
      const mfa_token = signMfaPendingToken({
        userId: user.id,
        email: user.email,
        tenantUserId: sess.tenantUserId,
        workspaceId: sess.workspaceId,
        workspaceRole: sess.workspaceRole,
        workspacePermissions: sess.workspacePermissions,
      });
      return res.json({
        mfa_required: true,
        mfa_token,
        email: user.email,
      });
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      tenantUserId: sess.tenantUserId,
      workspaceId: sess.workspaceId,
      workspaceRole: sess.workspaceRole,
      workspacePermissions: sess.workspacePermissions,
      purpose: "session",
    });

    const wsName = (
      await systemPrisma.workspace.findUnique({
        where: { id: sess.workspaceId },
        select: { name: true },
      })
    )?.name;

    res.json({
      token,
      user: serializeUser(user, req, {
        tenantUserId: sess.tenantUserId,
        workspaceId: sess.workspaceId,
        workspaceName: wsName ?? null,
        workspaceRole: sess.workspaceRole,
        workspacePermissions: sess.workspacePermissions,
        planSource:
          sess.tenantUserId !== user.id
            ? billing
            : isPlatformAdmin
              ? user
              : billing,
      }),
    });
  },

  /**
   * Config pública do botão Google (Client ID). Sem segredos — o ID é público no GIS.
   */
  async googleConfig(_req: Request, res: Response) {
    const clientId = resolveGoogleLoginClientId();
    res.setHeader("Cache-Control", "public, max-age=60");
    return res.json({
      enabled: Boolean(clientId),
      client_id: clientId,
    });
  },

  /**
   * Login com Google (ID token). Regra comercial:
   * - Não cria conta nova nem permite “qualquer e-mail Google”.
   * - Só entra quem **já está na base de dados** com o mesmo e-mail **e** senha registada (registo/assinatura na app).
   * - O Google substitui apenas o passo de escrever a senha, desde que o e-mail coincida.
   */
  async googleLogin(req: Request, res: Response) {
    const parsed = googleLoginSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Token inválido", details: parsed.error.flatten() });

    const clientId = resolveGoogleLoginClientId();
    if (!clientId) {
      return res.status(503).json({ error: "Login com Google não está configurado no servidor." });
    }

    const oauth = new OAuth2Client(clientId);
    let ticket;
    try {
      ticket = await oauth.verifyIdToken({
        idToken: parsed.data.id_token,
        audience: clientId,
      });
    } catch {
      return res.status(401).json({ error: "Não foi possível validar o Google. Tente novamente." });
    }

    const payload = ticket.getPayload();
    if (!payload?.email || payload.email_verified !== true) {
      return res.status(401).json({ error: "O e-mail da conta Google tem de estar verificado." });
    }

    const googleSub = payload.sub;

    const existingId = await findUserIdByEmail(payload.email);
    let user = existingId
      ? await systemPrisma.user.findUnique({
          where: { id: existingId },
          include: {
            roles: true,
            subscription: { include: { plan: true } },
          },
        })
      : null;

    if (!user) {
      return res.status(403).json({
        error:
          "Não há conta comercial com este e-mail. Registe-se primeiro na plataforma (mesmo e-mail e senha) ou use a sua assinatura; depois poderá usar o Google com o mesmo e-mail.",
      });
    }

    /** Só contas com senha definida na app (registo por e-mail/senha). Sem hash válido = não entra só pelo Google. */
    const hasPasswordHash = Boolean(user.password?.trim()) && /^\$2[aby]\$/.test(user.password);
    if (!hasPasswordHash) {
      return res.status(403).json({
        error:
          "Esta conta não tem senha registada na plataforma. Entre com e-mail e senha ou conclua o registo antes de usar o Google.",
      });
    }

    if (user.googleId && user.googleId !== googleSub) {
      return res.status(403).json({
        error: "Esta conta já está associada a outro login Google.",
      });
    }

    const needsProfileSync =
      !user.googleId ||
      (!user.avatarUrl && payload.picture) ||
      (!user.fullName?.trim() && payload.name);
    if (needsProfileSync) {
      await systemPrisma.user.update({
        where: { id: user.id },
        data: {
          ...(!user.googleId ? { googleId: googleSub } : {}),
          ...(payload.picture && !user.avatarUrl ? { avatarUrl: payload.picture } : {}),
          ...(payload.name && !user.fullName?.trim() ? { fullName: payload.name } : {}),
        },
      });
      user = await systemPrisma.user.findUniqueOrThrow({
        where: { id: user.id },
        include: {
          roles: true,
          subscription: { include: { plan: true } },
        },
      });
    }

    const sess = await resolveWorkspaceSessionForLogin(user.id);
    const billing = await systemPrisma.user.findUnique({
      where: { id: sess.tenantUserId },
      include: { subscription: { include: { plan: true } }, roles: true },
    });
    if (!billing) {
      return res.status(401).json({ error: "Conta não encontrada" });
    }

    const isPlatformAdmin = user.roles.some((r) => r.role === "admin" || r.role === "super_admin");
    // Não bloquear login por assinatura — FE usa subscription_allowed → /planos.
    let subRow = isPlatformAdmin ? user.subscription : billing.subscription;
    const access = evaluateSubscriptionAccess(subRow);
    if (access.shouldMarkExpired && subRow && subRow.status !== "expired") {
      await systemPrisma.subscription.update({
        where: { id: subRow.id },
        data: { status: "expired" },
      });
      subRow = await systemPrisma.subscription.findUnique({
        where: { id: subRow.id },
        include: { plan: true },
      });
      if (!isPlatformAdmin && subRow && billing.subscription) {
        billing.subscription = subRow as typeof billing.subscription;
      }
      if (isPlatformAdmin && subRow && user.subscription) {
        user.subscription = subRow as typeof user.subscription;
      }
    }

    if (user.mfaEnabled) {
      const { signMfaPendingToken } = await import("../lib/mfa");
      const mfa_token = signMfaPendingToken({
        userId: user.id,
        email: user.email,
        tenantUserId: sess.tenantUserId,
        workspaceId: sess.workspaceId,
        workspaceRole: sess.workspaceRole,
        workspacePermissions: sess.workspacePermissions,
      });
      return res.json({
        mfa_required: true,
        mfa_token,
        email: user.email,
      });
    }

    const token = signToken({
      userId: user.id,
      email: user.email,
      tenantUserId: sess.tenantUserId,
      workspaceId: sess.workspaceId,
      workspaceRole: sess.workspaceRole,
      workspacePermissions: sess.workspacePermissions,
      purpose: "session",
    });

    const googleWsName = (
      await systemPrisma.workspace.findUnique({
        where: { id: sess.workspaceId },
        select: { name: true },
      })
    )?.name;

    res.json({
      token,
      user: serializeUser(user, req, {
        tenantUserId: sess.tenantUserId,
        workspaceId: sess.workspaceId,
        workspaceName: googleWsName ?? null,
        workspaceRole: sess.workspaceRole,
        workspacePermissions: sess.workspacePermissions,
        planSource:
          sess.tenantUserId !== user.id
            ? billing
            : isPlatformAdmin
              ? user
              : billing,
      }),
    });
  },

  async register(req: Request, res: Response) {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });

    const { password, full_name } = parsed.data;
    const email = normalizeEmail(parsed.data.email);

    if (await findUserIdByEmail(email)) return res.status(409).json({ error: "E-mail já cadastrado" });

    const hashedPassword = await hashPassword(password, passwordBcryptRounds());

    const defaultPlan = await resolveDefaultPlanForSignup();

    const user = await systemPrisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          email,
          password: hashedPassword,
          fullName: full_name,
          roles: { create: { role: "user" } },
          ...(defaultPlan && {
            subscription: {
              create: {
                planId: defaultPlan.id,
                status: "active",
              },
            },
          }),
        },
      });
      await tx.workspace.create({
        data: {
          id: u.workspaceId,
          name: full_name.trim().slice(0, 200),
          ownerUserId: u.id,
          members: { create: { userId: u.id, role: "owner" } },
        },
      });
      return tx.user.findUniqueOrThrow({
        where: { id: u.id },
        include: {
          roles: true,
          subscription: { include: { plan: true } },
        },
      });
    });

    const sess = await resolveWorkspaceSessionForLogin(user.id);
    const token = signToken({
      userId: user.id,
      email: user.email,
      tenantUserId: sess.tenantUserId,
      workspaceId: sess.workspaceId,
      workspaceRole: sess.workspaceRole,
      workspacePermissions: sess.workspacePermissions,
      purpose: "session",
    });

    const regWsName = (
      await systemPrisma.workspace.findUnique({
        where: { id: sess.workspaceId },
        select: { name: true },
      })
    )?.name;

    try {
      const mail = await sendEmailVerification({ id: user.id, email: user.email });
      if (!mail.sent && mail.reason !== "not_configured") console.warn("[auth] verificação de e-mail não enviada:", mail.reason);
    } catch (e) {
      console.error("[auth] erro ao enviar verificação de e-mail:", e);
    }

    res.status(201).json({
      token,
      user: serializeUser(user, req, {
        tenantUserId: sess.tenantUserId,
        workspaceId: sess.workspaceId,
        workspaceName: regWsName ?? null,
        workspaceRole: sess.workspaceRole,
        workspacePermissions: sess.workspacePermissions,
      }),
    });
  },

  async me(req: Request, res: Response) {
    const user = await systemPrisma.user.findUnique({
      where: { id: req.user!.userId },
      include: {
        roles: true,
        subscription: { include: { plan: true } },
      },
    });

    // Token válido de uma conta apagada não autentica: 401 faz o cliente terminar a sessão (404 não).
    if (!user) return res.status(401).json({ error: "Usuário não encontrado" });

    res.json(await serializeUserWithSession(user, req));
  },

  async patchProfile(req: Request, res: Response) {
    const userId = req.user!.userId;
    const patchSchema = z.object({
      full_name: z.string().min(1).max(120).optional(),
      avatar_url: z.union([z.string().url(), z.null()]).optional(),
    });
    const parsed = patchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    }

    const d = parsed.data;
    const data: { fullName?: string; avatarUrl?: string | null } = {};
    if (d.full_name !== undefined) data.fullName = d.full_name;
    if (d.avatar_url !== undefined) {
      removeUserAvatarFiles(userId);
      data.avatarUrl = d.avatar_url;
    }

    if (Object.keys(data).length === 0) {
      const user = await systemPrisma.user.findUniqueOrThrow({
        where: { id: userId },
        include: { roles: true, subscription: { include: { plan: true } } },
      });
      // Respeitar JWT workspace activo (não resetar para o 1.º membership).
      return res.json(await serializeUserWithSession(user, req));
    }

    const user = await systemPrisma.user.update({
      where: { id: userId },
      data,
      include: { roles: true, subscription: { include: { plan: true } } },
    });

    return res.json(await serializeUserWithSession(user, req));
  },

  async changePassword(req: Request, res: Response) {
    const schema = z.object({
      current_password: z.string().min(1),
      new_password: z.string().min(6),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    }

    const user = await systemPrisma.user.findUnique({ where: { id: req.user!.userId } });
    if (!user) return res.status(404).json({ error: "Usuário não encontrado" });
    if (!(await verifyPassword(parsed.data.current_password, user.password))) {
      return res.status(400).json(invalidPasswordBody("Senha atual incorreta"));
    }

    await systemPrisma.user.update({
      where: { id: user.id },
      data: { password: await hashPassword(parsed.data.new_password, passwordBcryptRounds()) },
    });
    const revoked = await revokeUserSessions(user.id);

    res.json({
      message: revoked
        ? "Senha alterada com sucesso. As sessões noutros dispositivos foram terminadas."
        : "Senha alterada com sucesso",
      token: reissueSessionToken(req.user!),
      other_sessions_revoked: revoked,
    });
  },

  async revokeOtherSessions(req: Request, res: Response) {
    const revoked = await revokeUserSessions(req.user!.userId);
    if (!revoked) {
      return res.status(503).json({ error: "Não foi possível terminar as outras sessões. Tente novamente." });
    }
    res.json({
      message: "Sessões noutros dispositivos terminadas.",
      token: reissueSessionToken(req.user!),
    });
  },

  async uploadAvatar(req: Request, res: Response) {
    const file = req.file;
    if (!file?.buffer?.length) {
      return res.status(400).json({ error: "Envie um ficheiro no campo avatar." });
    }
    const userId = req.user!.userId;
    try {
      const saved = await persistUserAvatar({
        userId,
        buffer: file.buffer,
        mimetype: file.mimetype,
      });
      const user = await systemPrisma.user.update({
        where: { id: userId },
        data: { avatarUrl: saved.avatarUrl },
        include: { roles: true, subscription: { include: { plan: true } } },
      });
      return res.json({ ok: true, storage: saved.storage, user: await serializeUserWithSession(user, req) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha no upload";
      return res.status(500).json({ error: msg });
    }
  },

  async deleteAvatar(req: Request, res: Response) {
    const userId = req.user!.userId;
    removeUserAvatarFiles(userId);
    const user = await systemPrisma.user.update({
      where: { id: userId },
      data: { avatarUrl: null },
      include: { roles: true, subscription: { include: { plan: true } } },
    });
    return res.json({ ok: true, user: await serializeUserWithSession(user, req) });
  },

  /** Portabilidade / acesso LGPD: cópia dos metadados da conta (sem segredos de API em claro). */
  async exportMyData(req: Request, res: Response) {
    const userId = req.user!.userId;
    const row = await systemPrisma.user.findUnique({
      where: { id: userId },
      include: {
        roles: true,
        subscription: { include: { plan: { select: { name: true, type: true } } } },
        presellPages: {
          select: {
            id: true,
            title: true,
            slug: true,
            type: true,
            status: true,
            createdAt: true,
            updatedAt: true,
          },
        },
        customDomains: {
          select: {
            hostname: true,
            status: true,
            isDefault: true,
            createdAt: true,
          },
        },
        workspaceMemberships: {
          select: {
            role: true,
            permissions: true,
            createdAt: true,
            workspace: { select: { id: true, name: true } },
          },
        },
        _count: {
          select: {
            trackingEvents: true,
            conversions: true,
            postbackLogs: true,
            trafficRotators: true,
          },
        },
      },
    });
    if (!row) return res.status(404).json({ error: "Utilizador não encontrado." });

    const maskGoogle = (gid: string | null) =>
      gid && gid.length > 6 ? `${gid.slice(0, 4)}…${gid.slice(-4)}` : null;

    res.json({
      export_version: 1,
      exported_at: new Date().toISOString(),
      profile: {
        id: row.id,
        email: row.email,
        full_name: row.fullName,
        google_id_masked: maskGoogle(row.googleId),
        sale_notify_email: row.saleNotifyEmail,
        workspace_id: row.workspaceId,
        roles: row.roles.map((r) => r.role),
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
      },
      subscription: row.subscription
        ? {
            status: row.subscription.status,
            starts_at: row.subscription.startsAt.toISOString(),
            ends_at: row.subscription.endsAt?.toISOString() ?? null,
            plan_name: row.subscription.plan.name,
            plan_type: row.subscription.plan.type,
          }
        : null,
      presells: row.presellPages.map((p) => ({
        id: p.id,
        title: p.title,
        slug: p.slug,
        type: p.type,
        status: p.status,
        created_at: p.createdAt.toISOString(),
        updated_at: p.updatedAt.toISOString(),
      })),
      custom_domains: row.customDomains.map((d) => ({
        hostname: d.hostname,
        status: d.status,
        is_default: d.isDefault,
        created_at: d.createdAt.toISOString(),
      })),
      workspace_memberships: row.workspaceMemberships.map((m) => ({
        workspace_id: m.workspace.id,
        workspace_name: m.workspace.name,
        role: m.role,
        permissions: m.permissions,
        member_since: m.createdAt.toISOString(),
      })),
      counts: {
        presell_pages: row.presellPages.length,
        tracking_events: row._count.trackingEvents,
        conversions: row._count.conversions,
        postback_logs: row._count.postbackLogs,
        traffic_rotators: row._count.trafficRotators,
      },
      integrations_summary: {
        google_ads_enabled: row.googleAdsEnabled,
        google_ads_customer_id_configured: Boolean(row.googleAdsCustomerId?.trim()),
        google_ads_refresh_token_stored: Boolean(row.googleAdsRefreshToken?.trim()),
        meta_capi_enabled: row.metaCapiEnabled,
        meta_pixel_id: row.metaPixelId,
        meta_access_token_stored: Boolean(row.metaAccessToken?.trim()),
        telegram_configured: Boolean(row.telegramBotToken?.trim() && row.telegramChatId?.trim()),
      },
    });
  },

  async deleteAccount(req: Request, res: Response) {
    const parsed = deleteAccountSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Dados inválidos", details: parsed.error.flatten() });
    }
    const userId = req.user!.userId;
    const user = await systemPrisma.user.findUnique({
      where: { id: userId },
      include: { roles: true },
    });
    if (!user) return res.status(404).json({ error: "Utilizador não encontrado." });
    if (user.roles.some((r) => r.role === "admin" || r.role === "super_admin")) {
      return res.status(403).json({
        error:
          "Contas de administrador da plataforma não podem ser eliminadas por este fluxo. Contacte outro super administrador.",
      });
    }
    if (!(await verifyPassword(parsed.data.password, user.password))) {
      return res.status(400).json(invalidPasswordBody("Senha incorreta."));
    }

    removeUserAvatarFiles(userId);
    await systemPrisma.$transaction([
      systemPrisma.blacklistedIp.deleteMany({ where: { userId } }),
      systemPrisma.user.delete({ where: { id: userId } }),
    ]);

    res.json({
      message:
        "Conta eliminada. Os seus dados foram apagados desta instalação, salvo o que a lei ou o contrato exijam conservar.",
    });
  },

  async logout(_req: Request, res: Response) {
    res.json({ message: "Logout realizado" });
  },

  /** Confirma o e-mail com o token do link. Idempotente. */
  async verifyEmail(req: Request, res: Response) {
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    if (!token) return res.status(400).json({ error: "Link de confirmação em falta." });
    let payload: JwtPayload;
    try {
      payload = verifyToken(token);
    } catch {
      return res.status(400).json({ error: "Link inválido ou expirado. Peça um novo na sua conta." });
    }
    if (payload.purpose !== "email_verify" || !payload.userId) {
      return res.status(400).json({ error: "Link inválido ou expirado. Peça um novo na sua conta." });
    }
    const user = await systemPrisma.user.findUnique({ where: { id: payload.userId }, select: { id: true, email: true, emailVerifiedAt: true } });
    if (!user || user.email !== payload.email) {
      return res.status(400).json({ error: "Link inválido ou expirado. Peça um novo na sua conta." });
    }
    if (!user.emailVerifiedAt) {
      await systemPrisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
    }
    res.json({ ok: true, email_verified: true });
  },

  /** Reenvia o link para a conta autenticada (se ainda não confirmada). */
  async resendEmailVerification(req: Request, res: Response) {
    const user = await systemPrisma.user.findUnique({
      where: { id: req.user!.userId },
      select: { id: true, email: true, emailVerifiedAt: true },
    });
    if (!user) return res.status(401).json({ error: "Usuário não encontrado" });
    if (user.emailVerifiedAt) return res.json({ ok: true, already_verified: true });
    const mail = await sendEmailVerification(user);
    if (!mail.sent) {
      return res.status(503).json({
        error:
          mail.reason === "not_configured"
            ? "Confirmação de e-mail indisponível: o servidor não tem e-mail (SMTP/Resend) configurado."
            : `Não foi possível enviar o e-mail de confirmação: ${mail.reason}`,
      });
    }
    res.json({ ok: true, sent: true });
  },

  async resetPassword(req: Request, res: Response) {
    const parsed = z
      .object({ email: z.string().trim().min(1).email() })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "E-mail é obrigatório" });
    }

    const generic = {
      message: "Se o e-mail existir, enviaremos um link de recuperação.",
    };

    if (!isTransactionalEmailConfigured()) {
      return res.status(503).json({
        error:
          "Recuperação de senha indisponível: o servidor não tem e-mail (SMTP/Resend) configurado.",
      });
    }

    const resetUserId = await findUserIdByEmail(parsed.data.email);
    const user = resetUserId ? await systemPrisma.user.findUnique({ where: { id: resetUserId } }) : null;
    if (!user) {
      return res.json(generic);
    }

    const resetToken = signToken(
      {
        userId: user.id,
        email: user.email,
        purpose: "password_reset",
      },
      "1h",
    );

    const frontendBase =
      process.env.PUBLIC_APP_URL?.replace(/\/$/, "") ||
      process.env.FRONTEND_URL?.replace(/\/$/, "") ||
      "http://localhost:8080";
    const resetUrl = `${frontendBase}/reset-password?token=${encodeURIComponent(resetToken)}`;

    const sent = await sendTransactionalEmail({
      to: user.email,
      subject: "Recuperação de senha — dclickora",
      text: [
        "Recebemos um pedido para redefinir a senha da sua conta dclickora.",
        "",
        `Abra este link (válido por 1 hora): ${resetUrl}`,
        "",
        "Se não pediu isto, ignore este e-mail. A senha actual mantém-se.",
      ].join("\n"),
      html: `<p>Recebemos um pedido para redefinir a senha da sua conta <strong>dclickora</strong>.</p>
<p><a href="${resetUrl}">Redefinir senha</a> (válido por 1 hora)</p>
<p style="color:#666;font-size:13px">Se não pediu isto, ignore este e-mail.</p>`,
    });

    if (!sent.sent) {
      return res.status(503).json({
        error: `Não foi possível enviar o e-mail de recuperação: ${sent.reason}`,
      });
    }

    return res.json(generic);
  },

  async updatePassword(req: Request, res: Response) {
    const parsed = z
      .object({
        token: z.string().min(10),
        password: z.string().min(6),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Token e senha (mín. 6 caracteres) são obrigatórios" });
    }

    let payload;
    try {
      payload = verifyToken(parsed.data.token);
    } catch {
      return res.status(400).json({ error: "Link de recuperação inválido ou expirado." });
    }
    if (payload.purpose !== "password_reset" || !payload.userId) {
      return res.status(400).json({ error: "Link de recuperação inválido ou expirado." });
    }

    const user = await systemPrisma.user.findUnique({ where: { id: payload.userId } });
    if (!user || user.email.toLowerCase() !== (payload.email || "").toLowerCase()) {
      return res.status(400).json({ error: "Link de recuperação inválido ou expirado." });
    }
    if (isTokenIssuedBeforeRevocation(payload.iat, user.sessionsRevokedAt, payload.iatMs)) {
      return res.status(400).json({ error: "Este link de recuperação já foi utilizado. Peça um novo." });
    }

    /** Usar o link enviado para o e-mail prova o controlo da caixa de correio: confirma o e-mail também. */
    await systemPrisma.user.update({
      where: { id: user.id },
      data: {
        password: await hashPassword(parsed.data.password, passwordBcryptRounds()),
        ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }),
      },
    });
    await revokeUserSessions(user.id);

    res.json({ message: "Senha atualizada com sucesso" });
  },
};
