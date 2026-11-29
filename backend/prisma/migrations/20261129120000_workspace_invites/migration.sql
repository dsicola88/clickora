-- Convites de workspace com aceitação explícita (aditivo).
-- Membros já existentes não são alterados.
CREATE TYPE "WorkspaceInviteStatus" AS ENUM ('pending', 'accepted', 'declined', 'revoked');

CREATE TABLE "workspace_invites" (
    "id" TEXT NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "WorkspaceRole" NOT NULL,
    "status" "WorkspaceInviteStatus" NOT NULL DEFAULT 'pending',
    "invited_by_user_id" TEXT NOT NULL,
    "responded_by_user_id" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "responded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_invites_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "workspace_invites_workspace_id_status_idx" ON "workspace_invites"("workspace_id", "status");
CREATE INDEX "workspace_invites_email_status_idx" ON "workspace_invites"("email", "status");

ALTER TABLE "workspace_invites" ADD CONSTRAINT "workspace_invites_workspace_id_fkey"
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
