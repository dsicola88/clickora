import { apiClient } from "@/lib/apiClient";

export type WorkspaceMineRow = {
  workspace_id: string;
  name: string;
  owner_user_id: string;
  role: "owner" | "admin" | "member" | "viewer";
  is_active?: boolean;
  created_at: string;
};

export type WorkspaceMemberRow = {
  user_id: string;
  email: string;
  name: string | null;
  role: "owner" | "admin" | "member" | "viewer";
  permissions?: string[];
  created_at: string;
};

export type WorkspaceInviteMine = {
  invite_id: string;
  workspace_id: string;
  workspace_name: string;
  role: "admin" | "member" | "viewer";
  invited_by_email: string | null;
  created_at: string;
  expires_at: string;
};

export type WorkspaceInvitePending = {
  invite_id: string;
  email: string;
  role: "admin" | "member" | "viewer";
  created_at: string;
  expires_at: string;
};

export type WorkspaceAuditRow = {
  id: string;
  action: string;
  resource_type: string | null;
  resource_id: string | null;
  actor_user_id: string;
  metadata: unknown;
  created_at: string;
};

export const workspaceService = {
  listMine() {
    return apiClient.get<WorkspaceMineRow[]>("/workspaces");
  },

  switchWorkspace(workspaceId: string) {
    return apiClient.post<{ token: string; user: import("@/types/api").User }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/switch`,
      {},
    );
  },

  listMembers(workspaceId: string) {
    return apiClient.get<WorkspaceMemberRow[]>(`/workspaces/${encodeURIComponent(workspaceId)}/members`);
  },

  /** Cria um convite pendente; a pessoa só entra ao aceitar. */
  addMember(workspaceId: string, body: { email: string; role: "admin" | "member" | "viewer" }) {
    return apiClient.post<{ ok: boolean; status: "pending"; invite_id: string; user_id: string; role: string; expires_at: string }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members`,
      body,
    );
  },

  listMyInvites() {
    return apiClient.get<WorkspaceInviteMine[]>("/workspaces/invites/mine");
  },

  acceptInvite(inviteId: string) {
    return apiClient.post<{ ok: boolean; status: "accepted"; workspace_id: string; role: string }>(
      `/workspaces/invites/${encodeURIComponent(inviteId)}/accept`,
      {},
    );
  },

  declineInvite(inviteId: string) {
    return apiClient.post<{ ok: boolean; status: "declined" }>(`/workspaces/invites/${encodeURIComponent(inviteId)}/decline`, {});
  },

  listInvites(workspaceId: string) {
    return apiClient.get<WorkspaceInvitePending[]>(`/workspaces/${encodeURIComponent(workspaceId)}/invites`);
  },

  revokeInvite(workspaceId: string, inviteId: string) {
    return apiClient.delete<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/invites/${encodeURIComponent(inviteId)}`,
    );
  },

  removeMember(workspaceId: string, userId: string) {
    return apiClient.delete<unknown>(`/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`);
  },

  patchMemberPermissions(workspaceId: string, userId: string, body: { permissions: string[] | null }) {
    return apiClient.patch<{ ok: boolean; user_id: string; permissions: string[] }>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(userId)}`,
      body,
    );
  },

  audit(workspaceId: string, limit?: number) {
    const q = limit != null ? `?limit=${limit}` : "";
    return apiClient.get<WorkspaceAuditRow[]>(`/workspaces/${encodeURIComponent(workspaceId)}/audit${q}`);
  },
};
