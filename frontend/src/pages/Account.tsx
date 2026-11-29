import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { authService } from "@/services/authService";
import { workspaceService, type WorkspaceMemberRow, type WorkspaceMineRow } from "@/services/workspaceService";
import { WORKSPACE_EXTRA_PERMS } from "@/lib/workspaceCapabilities";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { PageHeader } from "@/components/PageHeader";
import { DASHBOARD_USER_GUIDE_DISMISSED_KEY } from "@/components/DashboardUserGuide";
import { SupportContactsCard } from "@/components/SupportContactsCard";
import { APP_PAGE_SHELL } from "@/lib/appPageLayout";
import { toast } from "sonner";
import { AccountMfaSection } from "@/components/account/AccountMfaSection";
import { Camera, ChevronDown, ChevronUp, Download, Loader2, Shield, Trash2, User, Users } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import { fill, numberLocaleFor } from "@/i18n";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

function initials(name: string, email: string) {
  const n = name.trim();
  if (n.length >= 2) return n.slice(0, 2).toUpperCase();
  const e = email.slice(0, 2);
  return e.toUpperCase();
}

function roleLabel(t: ReturnType<typeof useAppLocale>["t"], role: string) {
  if (role === "owner") return t("pages.account.roleOwner");
  if (role === "admin") return t("pages.account.roleAdmin");
  if (role === "member") return t("pages.account.roleMember");
  if (role === "viewer") return t("pages.account.roleViewer");
  return role;
}

/** Convites ainda por aceitar neste workspace (dono/admin). Monta só com o cartão aberto. */
function WorkspacePendingInvites({ workspaceId }: { workspaceId: string }) {
  const { t, locale } = useAppLocale();
  const qc = useQueryClient();
  const { data: invites = [], isPending } = useQuery({
    queryKey: ["workspace-invites", workspaceId],
    queryFn: async () => {
      const { data, error } = await workspaceService.listInvites(workspaceId);
      if (error) throw new Error(error);
      return data ?? [];
    },
  });
  const revokeMut = useMutation({
    mutationFn: async (inviteId: string) => {
      const { error } = await workspaceService.revokeInvite(workspaceId, inviteId);
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      toast.success(t("pages.account.inviteRevoked"));
      void qc.invalidateQueries({ queryKey: ["workspace-invites", workspaceId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="rounded-md border border-border/50 p-3 text-sm space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{t("pages.account.pendingInvitesTitle")}</p>
      {isPending ? (
        <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
      ) : invites.length === 0 ? (
        <p className="text-xs text-muted-foreground">{t("pages.account.noPendingInvites")}</p>
      ) : (
        invites.map((inv) => (
          <div key={inv.invite_id} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              {inv.email} · {roleLabel(t, inv.role)} ·{" "}
              {fill(t("pages.account.expiresOn"), { date: new Date(inv.expires_at).toLocaleDateString(locale) })}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 shrink-0 text-xs"
              disabled={revokeMut.isPending}
              onClick={() => revokeMut.mutate(inv.invite_id)}
            >
              {t("pages.account.revokeInvite")}
            </Button>
          </div>
        ))
      )}
    </div>
  );
}

/** Convites dirigidos ao utilizador. Aceitar cria o acesso; recusar ou ignorar não dá acesso. */
function MyInvitesCard({ userId }: { userId?: string }) {
  const { t, locale } = useAppLocale();
  const qc = useQueryClient();
  const { data: invites = [] } = useQuery({
    queryKey: ["workspace-invites-mine", userId],
    queryFn: async () => {
      const { data, error } = await workspaceService.listMyInvites();
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: Boolean(userId),
  });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["workspace-invites-mine"] });
    void qc.invalidateQueries({ queryKey: ["workspaces-mine"] });
    void qc.invalidateQueries({ queryKey: ["workspaces"] });
  };
  const acceptMut = useMutation({
    mutationFn: async (inviteId: string) => {
      const { error } = await workspaceService.acceptInvite(inviteId);
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      toast.success(t("pages.account.inviteAccepted"));
      refresh();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      refresh();
    },
  });
  const declineMut = useMutation({
    mutationFn: async (inviteId: string) => {
      const { error } = await workspaceService.declineInvite(inviteId);
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      toast.success(t("pages.account.inviteDeclined"));
      refresh();
    },
    onError: (e: Error) => {
      toast.error(e.message);
      refresh();
    },
  });
  if (invites.length === 0) return null;
  return (
    <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-3">
      <div>
        <p className="text-sm font-medium">{t("pages.account.invitesForYouTitle")}</p>
        <p className="text-xs text-muted-foreground">{t("pages.account.invitesForYouDesc")}</p>
      </div>
      {invites.map((inv) => (
        <div key={inv.invite_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <div className="min-w-0">
            <p className="truncate font-medium">{inv.workspace_name}</p>
            <p className="text-xs text-muted-foreground">
              {roleLabel(t, inv.role)}
              {inv.invited_by_email ? ` · ${fill(t("pages.account.invitedBy"), { email: inv.invited_by_email })}` : ""}
              {` · ${fill(t("pages.account.expiresOn"), { date: new Date(inv.expires_at).toLocaleDateString(locale) })}`}
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              size="sm"
              className="h-7 text-xs"
              disabled={acceptMut.isPending || declineMut.isPending}
              onClick={() => acceptMut.mutate(inv.invite_id)}
            >
              {t("pages.account.acceptInvite")}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 text-xs"
              disabled={acceptMut.isPending || declineMut.isPending}
              onClick={() => declineMut.mutate(inv.invite_id)}
            >
              {t("pages.account.declineInvite")}
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}

function WorkspaceTeamCard({ row }: { row: WorkspaceMineRow }) {
  const { t, locale } = useAppLocale();
  const qc = useQueryClient();
  const { applySession } = useAuth();
  const [open, setOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "member" | "viewer">("member");

  const canManage = row.role === "owner" || row.role === "admin";
  const isActive = Boolean(row.is_active);

  const switchMut = useMutation({
    mutationFn: async () => {
      const { data, error } = await workspaceService.switchWorkspace(row.workspace_id);
      if (error) throw new Error(error);
      if (!data?.token || !data.user) throw new Error(t("pages.account.switchInvalid"));
      return data;
    },
    onSuccess: (data) => {
      applySession(data.token, data.user);
      qc.clear();
      void qc.invalidateQueries({ queryKey: ["workspaces", "mine"] });
      toast.success(fill(t("pages.account.workspaceActive"), { name: data.user.workspace_name || row.name }));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { data: members = [], isPending: loadingMembers } = useQuery({
    queryKey: ["workspace-members", row.workspace_id],
    queryFn: async () => {
      const { data, error } = await workspaceService.listMembers(row.workspace_id);
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: open,
  });

  const { data: audit = [], isFetching: loadingAudit } = useQuery({
    queryKey: ["workspace-audit", row.workspace_id],
    queryFn: async () => {
      const { data, error } = await workspaceService.audit(row.workspace_id, 30);
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: auditOpen,
  });

  const addMut = useMutation({
    mutationFn: async () => {
      const email = inviteEmail.trim();
      if (!email) throw new Error(t("pages.account.emailRequired"));
      const { error } = await workspaceService.addMember(row.workspace_id, { email, role: inviteRole });
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      toast.success(t("pages.account.inviteSent"));
      setInviteEmail("");
      void qc.invalidateQueries({ queryKey: ["workspace-invites", row.workspace_id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeMut = useMutation({
    mutationFn: async (userId: string) => {
      const { error } = await workspaceService.removeMember(row.workspace_id, userId);
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      toast.success(t("pages.account.memberRemoved"));
      qc.invalidateQueries({ queryKey: ["workspace-members", row.workspace_id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const patchPermsMut = useMutation({
    mutationFn: async ({ userId, permissions }: { userId: string; permissions: string[] | null }) => {
      const { error } = await workspaceService.patchMemberPermissions(row.workspace_id, userId, { permissions });
      if (error) throw new Error(error);
    },
    onSuccess: () => {
      toast.success(t("pages.account.permsUpdated"));
      qc.invalidateQueries({ queryKey: ["workspace-members", row.workspace_id] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const setExtraPerm = (m: WorkspaceMemberRow, perm: string, on: boolean) => {
    const cur = new Set(m.permissions ?? []);
    if (on) cur.add(perm);
    else cur.delete(perm);
    const next = [...cur];
    patchPermsMut.mutate({ userId: m.user_id, permissions: next.length ? next : null });
  };

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border border-border/60 bg-muted/10">
      <div className="flex flex-wrap items-center gap-2 px-2 py-1">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="min-w-0 flex-1 h-auto py-3 px-2 flex items-center justify-between gap-2 text-left font-normal hover:bg-muted/30"
          >
            <div className="min-w-0 flex-1">
              <p className="font-medium text-foreground flex flex-wrap items-center gap-2">
                <span className="truncate">{row.name}</span>
                {isActive ? (
                  <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                    {t("common.active")}
                  </span>
                ) : null}
              </p>
              <p className="text-xs text-muted-foreground">
                {fill(t("pages.account.yourRole"), { role: roleLabel(t, row.role) })}
              </p>
            </div>
            {open ? <ChevronUp className="h-4 w-4 shrink-0 opacity-70" /> : <ChevronDown className="h-4 w-4 shrink-0 opacity-70" />}
          </Button>
        </CollapsibleTrigger>
        {!isActive ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 shrink-0 text-xs mr-2"
            disabled={switchMut.isPending}
            onClick={() => switchMut.mutate()}
          >
            {switchMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : t("pages.account.enterWorkspace")}
          </Button>
        ) : null}
      </div>
      <CollapsibleContent className="px-4 pb-4 space-y-4">
        {canManage ? <WorkspacePendingInvites workspaceId={row.workspace_id} /> : null}
        {loadingMembers ? (
          <div className="flex justify-center py-6 text-muted-foreground">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <>
            <div className="rounded-md border border-border/50 overflow-hidden text-sm">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-muted/40 text-xs text-muted-foreground">
                    <th className="py-2 px-3 font-medium">{t("pages.account.colEmail")}</th>
                    <th className="py-2 px-3 font-medium">{t("pages.account.colName")}</th>
                    <th className="py-2 px-3 font-medium">{t("pages.account.colRole")}</th>
                    <th className="py-2 px-3 font-medium text-[10px] max-w-[200px]">
                      {t("pages.account.extraWrite")}
                      <span className="block font-normal text-muted-foreground normal-case">{t("pages.account.extraWriteHint")}</span>
                    </th>
                    {canManage ? <th className="py-2 px-3 font-medium w-[100px]" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => (
                    <tr key={m.user_id} className="border-t border-border/50">
                      <td className="py-2 px-3 text-xs break-all">{m.email}</td>
                      <td className="py-2 px-3 text-xs">{m.name?.trim() || "—"}</td>
                      <td className="py-2 px-3 text-xs">{roleLabel(t, m.role)}</td>
                      <td className="py-2 px-3 text-xs align-top">
                        {m.role === "owner" ? (
                          <span className="text-muted-foreground">—</span>
                        ) : m.role === "viewer" && canManage ? (
                          <div className="flex flex-col gap-2 min-w-[140px]">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] text-muted-foreground">{t("pages.account.integrations")}</span>
                              <Switch
                                checked={(m.permissions ?? []).includes(WORKSPACE_EXTRA_PERMS.integrations_write)}
                                disabled={patchPermsMut.isPending}
                                onCheckedChange={(c) => setExtraPerm(m, WORKSPACE_EXTRA_PERMS.integrations_write, c)}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] text-muted-foreground">{t("pages.account.rotators")}</span>
                              <Switch
                                checked={(m.permissions ?? []).includes(WORKSPACE_EXTRA_PERMS.rotators_write)}
                                disabled={patchPermsMut.isPending}
                                onCheckedChange={(c) => setExtraPerm(m, WORKSPACE_EXTRA_PERMS.rotators_write, c)}
                              />
                            </div>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] text-muted-foreground">{t("pages.account.presells")}</span>
                              <Switch
                                checked={(m.permissions ?? []).includes(WORKSPACE_EXTRA_PERMS.presells_write)}
                                disabled={patchPermsMut.isPending}
                                onCheckedChange={(c) => setExtraPerm(m, WORKSPACE_EXTRA_PERMS.presells_write, c)}
                              />
                            </div>
                          </div>
                        ) : m.role === "viewer" ? (
                          <span className="text-[10px] text-muted-foreground">
                            {(m.permissions ?? []).length ? (m.permissions ?? []).join(", ") : "—"}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      {canManage ? (
                        <td className="py-2 px-3 text-right">
                          {m.role !== "owner" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-destructive"
                              disabled={removeMut.isPending}
                              onClick={() => {
                                if (confirm(fill(t("pages.account.removeConfirm"), { email: m.email }))) removeMut.mutate(m.user_id);
                              }}
                            >
                              {t("pages.account.removeMember")}
                            </Button>
                          ) : null}
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canManage ? (
              <div className="space-y-2 rounded-md border border-border/50 p-3 bg-background/50">
                <Label className="text-xs text-muted-foreground">{t("pages.account.inviteByEmail")}</Label>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <Input
                    type="email"
                    placeholder={t("pages.account.invitePlaceholder")}
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    className="flex-1"
                  />
                  <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as "admin" | "member" | "viewer")}>
                    <SelectTrigger className="w-full sm:w-[160px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="admin">{t("pages.account.roleAdmin")}</SelectItem>
                      <SelectItem value="member">{t("pages.account.roleMember")}</SelectItem>
                      <SelectItem value="viewer">{t("pages.account.roleViewer")}</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button type="button" size="sm" disabled={addMut.isPending} onClick={() => addMut.mutate()}>
                    {addMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("pages.account.invite")}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("pages.account.inviteHint")}
                </p>
              </div>
            ) : null}

            <Collapsible open={auditOpen} onOpenChange={setAuditOpen} className="rounded-md border border-border/40">
              <CollapsibleTrigger asChild>
                <Button type="button" variant="ghost" size="sm" className="w-full justify-between h-9 px-3 text-xs">
                  <span>{t("pages.account.recentAudit")}</span>
                  {auditOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="px-3 pb-3 max-h-48 overflow-y-auto text-[11px] font-mono text-muted-foreground space-y-1">
                {loadingAudit ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : audit.length === 0 ? (
                  <p>{t("pages.account.noEvents")}</p>
                ) : (
                  audit.map((a) => (
                    <div key={a.id} className="border-b border-border/30 pb-1 last:border-0">
                      <span className="text-foreground/80">{a.action}</span> ·{" "}
                      {new Date(a.created_at).toLocaleString(numberLocaleFor(locale), { dateStyle: "short", timeStyle: "short" })}
                    </div>
                  ))
                )}
              </CollapsibleContent>
            </Collapsible>
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Aviso enquanto o e-mail não está confirmado (não bloqueia o uso; bloqueia só aceitar convites). */
function EmailVerificationNotice({ email }: { email: string }) {
  const { t } = useAppLocale();
  const resendMut = useMutation({
    mutationFn: async () => {
      const { error } = await authService.resendVerification();
      if (error) throw new Error(error);
    },
    onSuccess: () => toast.success(t("pages.account.verificationSent")),
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="max-w-3xl rounded-md border border-amber-500/40 bg-amber-500/10 p-4 text-sm flex flex-wrap items-center justify-between gap-3">
      <div>
        <p className="font-medium">{t("pages.account.emailNotVerifiedTitle")}</p>
        <p className="text-xs text-muted-foreground">{fill(t("pages.account.emailNotVerifiedBody"), { email })}</p>
      </div>
      <Button type="button" variant="outline" size="sm" disabled={resendMut.isPending} onClick={() => resendMut.mutate()}>
        {resendMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : t("pages.account.resendVerification")}
      </Button>
    </div>
  );
}

export default function Account() {
  const { t } = useAppLocale();
  const { user, refreshUser, signOut, isAdmin } = useAuth();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState("");
  const [avatarUrlInput, setAvatarUrlInput] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [savingUrl, setSavingUrl] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [changingPw, setChangingPw] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);
  const [exportingJson, setExportingJson] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);

  const { data: workspaces = [], isLoading: workspacesLoading } = useQuery({
    queryKey: ["workspaces-mine", user?.id],
    queryFn: async () => {
      const { data, error } = await workspaceService.listMine();
      if (error) throw new Error(error);
      return data ?? [];
    },
    enabled: !!user?.id,
  });

  useEffect(() => {
    if (user) {
      setFullName(user.name || "");
      setAvatarUrlInput(user.avatar_url?.startsWith("http") ? user.avatar_url : "");
    }
  }, [user]);

  if (!user) return null;

  const saveName = async () => {
    const name = fullName.trim();
    if (!name) {
      toast.error(t("pages.account.nameRequired"));
      return;
    }
    setSavingName(true);
    try {
      const { error } = await authService.patchProfile({ full_name: name });
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(t("pages.account.nameUpdated"));
      await refreshUser();
    } finally {
      setSavingName(false);
    }
  };

  const saveAvatarUrl = async () => {
    const url = avatarUrlInput.trim();
    if (url && !/^https?:\/\//i.test(url)) {
      toast.error(t("pages.account.urlInvalid"));
      return;
    }
    setSavingUrl(true);
    try {
      const { error } = await authService.patchProfile({
        avatar_url: url === "" ? null : url,
      });
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(url ? t("pages.account.photoUrlSaved") : t("pages.account.photoRemoved"));
      await refreshUser();
    } finally {
      setSavingUrl(false);
    }
  };

  const onPickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploading(true);
    try {
      const { error } = await authService.uploadAvatar(file);
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(t("pages.account.photoUpdated"));
      setAvatarUrlInput("");
      await refreshUser();
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    setRemoving(true);
    try {
      const { error } = await authService.deleteAvatar();
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(t("pages.account.photoRemoved"));
      setAvatarUrlInput("");
      await refreshUser();
    } finally {
      setRemoving(false);
    }
  };

  const changePassword = async () => {
    if (newPassword.length < 6) {
      toast.error(t("pages.account.passwordShort"));
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(t("pages.account.passwordMismatch"));
      return;
    }
    setChangingPw(true);
    try {
      const { data, error } = await authService.changePassword(currentPassword, newPassword);
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(
        t(data?.other_sessions_revoked ? "pages.account.passwordChangedOthersRevoked" : "pages.account.passwordChanged"),
      );
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } finally {
      setChangingPw(false);
    }
  };

  const revokeOtherSessions = async () => {
    setRevokingSessions(true);
    try {
      const { error } = await authService.revokeOtherSessions();
      if (error) {
        toast.error(error);
        return;
      }
      toast.success(t("pages.account.otherSessionsRevoked"));
    } finally {
      setRevokingSessions(false);
    }
  };

  const displayAvatar = user.avatar_url ?? undefined;

  return (
    <div className={APP_PAGE_SHELL}>
      <PageHeader
        title={t("pages.account.title")}
        description={
          <>
            {t("pages.account.descLead")}{" "}
            <Link to="/privacidade" className="text-primary underline underline-offset-2">
              {t("pages.account.privacy")}
            </Link>
            {" · "}
            <Link to="/termos" className="text-primary underline underline-offset-2">
              {t("pages.account.terms")}
            </Link>
            {" · "}
            <Link to="/ajuda#suporte" className="text-primary underline underline-offset-2">
              {t("pages.account.support")}
            </Link>
          </>
        }
      />

      {user.email_verified === false ? <EmailVerificationNotice email={user.email} /> : null}

      <SupportContactsCard className="max-w-3xl" compact title={t("pages.account.needHelp")} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-border/80">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Camera className="h-5 w-5 text-primary" />
              {t("pages.account.photoTitle")}
            </CardTitle>
            <CardDescription>{t("pages.account.photoDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <Avatar className="h-24 w-24 border-2 border-border">
                {displayAvatar ? <AvatarImage src={displayAvatar} alt="" className="object-cover" /> : null}
                <AvatarFallback className="text-lg">{initials(user.name, user.email)}</AvatarFallback>
              </Avatar>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  className="hidden"
                  onChange={onPickFile}
                />
                <Button type="button" variant="secondary" size="sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                  {uploading ? t("pages.account.uploading") : t("pages.account.uploadImage")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1 text-destructive hover:text-destructive"
                  disabled={!user.avatar_url || removing}
                  onClick={() => removeAvatar()}
                >
                  <Trash2 className="h-4 w-4" />
                  {t("pages.account.removePhoto")}
                </Button>
              </div>
            </div>

            <Separator />

            <div className="space-y-2">
              <Label htmlFor="avatar-url">{t("pages.account.avatarUrl")}</Label>
              <p className="text-xs text-muted-foreground">{t("pages.account.avatarUrlHint")}</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="avatar-url"
                  type="url"
                  placeholder="https://…"
                  value={avatarUrlInput}
                  onChange={(e) => setAvatarUrlInput(e.target.value)}
                  className="flex-1"
                />
                <Button type="button" variant="secondary" disabled={savingUrl} onClick={() => saveAvatarUrl()}>
                  {savingUrl ? t("common.saving") : t("pages.account.saveUrl")}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card className="border-border/80">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <User className="h-5 w-5 text-primary" />
                {t("pages.account.nameTitle")}
              </CardTitle>
              <CardDescription>{t("pages.account.nameDesc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="full-name">{t("pages.account.fullName")}</Label>
                <Input id="full-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} />
              </div>
              <p className="text-xs text-muted-foreground">{fill(t("pages.account.emailLine"), { email: user.email })}</p>
              <Button type="button" onClick={() => saveName()} disabled={savingName}>
                {savingName ? t("common.saving") : t("pages.account.saveName")}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-border/80">
            <CardHeader>
              <CardTitle className="text-lg">{t("pages.account.passwordTitle")}</CardTitle>
              <CardDescription>{t("pages.account.passwordDesc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="cur-pw">{t("pages.account.currentPassword")}</Label>
                <Input
                  id="cur-pw"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="new-pw">{t("pages.account.newPassword")}</Label>
                <Input
                  id="new-pw"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="cf-pw">{t("pages.account.confirmNewPassword")}</Label>
                <Input
                  id="cf-pw"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <Button type="button" onClick={() => changePassword()} disabled={changingPw}>
                {changingPw ? t("pages.account.changing") : t("pages.account.changePassword")}
              </Button>
              <div className="space-y-2 border-t border-border/60 pt-4">
                <p className="text-sm font-medium">{t("pages.account.sessionsTitle")}</p>
                <p className="text-sm text-muted-foreground">{t("pages.account.sessionsDesc")}</p>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void revokeOtherSessions()}
                  disabled={revokingSessions}
                >
                  {revokingSessions ? t("pages.account.revokingSessions") : t("pages.account.revokeOtherSessions")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        <AccountMfaSection />

        <Card className="border-border/80 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Shield className="h-5 w-5 text-primary" />
              {t("pages.account.privacyTitle")}
            </CardTitle>
            <CardDescription>{t("pages.account.privacyDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button
                type="button"
                variant="secondary"
                className="gap-2"
                disabled={exportingJson}
                onClick={async () => {
                  setExportingJson(true);
                  try {
                    const { data, error } = await authService.exportMyDataJson();
                    if (error || !data) throw new Error(error || t("pages.account.exportEmpty"));
                    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `clickora-dados-${new Date().toISOString().slice(0, 10)}.json`;
                    a.click();
                    URL.revokeObjectURL(url);
                    toast.success(t("pages.account.exportDone"));
                  } catch (e: unknown) {
                    toast.error(e instanceof Error ? e.message : t("pages.account.exportFailed"));
                  } finally {
                    setExportingJson(false);
                  }
                }}
              >
                {exportingJson ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
                {t("pages.account.exportJson")}
              </Button>
              {isAdmin ? (
                <p className="text-sm text-muted-foreground sm:flex-1 sm:min-w-[240px]">
                  {t("pages.account.adminNoDelete")}
                </p>
              ) : (
                <Button
                  type="button"
                  variant="destructive"
                  className="sm:ml-auto"
                  onClick={() => {
                    setDeletePassword("");
                    setDeleteDialogOpen(true);
                  }}
                >
                  {t("pages.account.deleteAccount")}
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("pages.account.exportNote")}
            </p>
          </CardContent>
        </Card>

        <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{t("pages.account.deleteTitle")}</DialogTitle>
              <DialogDescription>{t("pages.account.deleteDesc")}</DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-2">
              <Label htmlFor="delete-acct-pw">{t("pages.account.currentPassword")}</Label>
              <Input
                id="delete-acct-pw"
                type="password"
                autoComplete="current-password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
              />
            </div>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button type="button" variant="outline" onClick={() => setDeleteDialogOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={deleteLoading}
                onClick={async () => {
                  if (!deletePassword.trim()) {
                    toast.error(t("pages.account.passwordRequired"));
                    return;
                  }
                  setDeleteLoading(true);
                  try {
                    const { error, data } = await authService.deleteAccount(deletePassword);
                    if (error) throw new Error(error);
                    toast.success(data?.message ?? t("pages.account.accountDeleted"));
                    setDeleteDialogOpen(false);
                    setDeletePassword("");
                    await signOut();
                    navigate("/", { replace: true });
                  } catch (e: unknown) {
                    toast.error(e instanceof Error ? e.message : t("pages.account.deleteFailed"));
                  } finally {
                    setDeleteLoading(false);
                  }
                }}
              >
                {deleteLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {t("pages.account.confirmDelete")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Card className="border-border/80 lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-lg">{t("pages.account.helpTitle")}</CardTitle>
            <CardDescription>
              {t("pages.account.helpBefore")}{" "}
              <Link to="/ajuda" className="font-medium text-primary underline underline-offset-2">
                {t("pages.account.learn")}
              </Link>
              . {t("pages.account.helpMid")}{" "}
              <span className="text-foreground/90">{t("pages.account.trackingDash")}</span>. {t("pages.account.helpMacros")}{" "}
              <Link to="/tracking/links" className="font-medium text-primary underline underline-offset-2">
                {t("pages.account.links")}
              </Link>{" "}
              {t("pages.account.helpAnd")}{" "}
              <Link to="/tracking/url-builder" className="font-medium text-primary underline underline-offset-2">
                {t("pages.account.urlBuilder")}
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                try {
                  localStorage.removeItem(DASHBOARD_USER_GUIDE_DISMISSED_KEY);
                } catch {
                  /* ignore */
                }
                toast.success(t("pages.account.guideToast"));
              }}
            >
              {t("pages.account.showGuide")}
            </Button>
          </CardContent>
        </Card>

        <Card className="border-border/80 lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Users className="h-5 w-5 text-primary" />
              {t("pages.account.teamTitle")}
            </CardTitle>
            <CardDescription>{t("pages.account.teamDesc")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <MyInvitesCard userId={user?.id} />
            {workspacesLoading ? (
              <div className="flex justify-center py-8 text-muted-foreground">
                <Loader2 className="h-8 w-8 animate-spin" />
              </div>
            ) : workspaces.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("pages.account.teamLoadError")}</p>
            ) : (
              workspaces.map((w) => <WorkspaceTeamCard key={w.workspace_id} row={w} />)
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
