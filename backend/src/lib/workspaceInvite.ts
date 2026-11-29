/** Convites de workspace: regras puras (sem BD) para validar resposta do convidado. */

export const WORKSPACE_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function normalizeInviteEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function inviteExpiresAt(now: Date): Date {
  return new Date(now.getTime() + WORKSPACE_INVITE_TTL_MS);
}

export type InviteRecord = { email: string; status: string; expiresAt: Date };

export type InviteRespondBlock = "not_found" | "already_responded" | "expired";

/**
 * Verifica se o utilizador autenticado pode responder ao convite.
 * Convite de outro e-mail devolve `not_found` para não revelar que existe.
 */
export function inviteRespondBlock(input: {
  invite: InviteRecord | null;
  userEmail: string;
  now: Date;
}): InviteRespondBlock | null {
  const { invite, userEmail, now } = input;
  if (!invite || normalizeInviteEmail(invite.email) !== normalizeInviteEmail(userEmail)) {
    return "not_found";
  }
  if (invite.status !== "pending") return "already_responded";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  return null;
}

/** Convite pendente ainda válido (usado em listagens e no bloqueio de convites duplicados). */
export function isInviteActive(invite: InviteRecord, now: Date): boolean {
  return invite.status === "pending" && invite.expiresAt.getTime() > now.getTime();
}
