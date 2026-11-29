import { apiClient } from "@/lib/apiClient";
import { getApiBaseUrl } from "@/lib/apiOrigin";
import type {
  AuthResponse,
  LoginPayload,
  LoginResult,
  RegisterPayload,
  User,
} from "@/types/api";

function persistSession(data: AuthResponse) {
  apiClient.setToken(data.token);
  localStorage.setItem("clickora_user", JSON.stringify(data.user));
}

function persistTokenAndUser(token: string, user: User) {
  apiClient.setToken(token);
  localStorage.setItem("clickora_user", JSON.stringify(user));
}

export const authService = {
  persistTokenAndUser,

  /** Client ID público para o botão GIS (Vercel pode omitir VITE_GOOGLE_CLIENT_ID). */
  async getGoogleConfig(): Promise<{ enabled: boolean; client_id: string | null }> {
    try {
      const res = await fetch(`${getApiBaseUrl().replace(/\/$/, "")}/auth/google-config`, {
        credentials: "omit",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) return { enabled: false, client_id: null };
      const j = (await res.json()) as { enabled?: boolean; client_id?: string | null };
      const client_id = typeof j.client_id === "string" && j.client_id.trim() ? j.client_id.trim() : null;
      return { enabled: Boolean(j.enabled && client_id), client_id };
    } catch {
      return { enabled: false, client_id: null };
    }
  },

  async loginWithGoogle(idToken: string) {
    const result = await apiClient.post<LoginResult>("/auth/google", { id_token: idToken });
    if (result.data && "token" in result.data && result.data.token) {
      persistSession(result.data);
    }
    return result;
  },

  /** Após redirect OIDC (`#oidc_token=…`): grava JWT e carrega `/auth/me`. */
  async completeOidcLogin(token: string) {
    apiClient.setToken(token);
    const me = await this.me();
    if (me.data) {
      localStorage.setItem("clickora_user", JSON.stringify(me.data));
      return { data: me.data, error: null as string | null };
    }
    apiClient.clearToken();
    return { data: null, error: me.error || "Sessão OIDC inválida" };
  },

  async login(payload: LoginPayload) {
    const result = await apiClient.post<LoginResult>("/auth/login", payload);
    if (result.data && "token" in result.data && result.data.token) {
      persistSession(result.data);
    }
    return result;
  },

  /** Completa o login após OTP / código de recuperação. */
  async verifyMfaLogin(mfa_token: string, code: string) {
    const result = await apiClient.post<AuthResponse>("/auth/mfa/verify-login", {
      mfa_token,
      code,
    });
    if (result.data?.token) {
      persistSession(result.data);
    }
    return result;
  },

  /** SSO enterprise (OIDC) — redireciona o browser para a API. */
  getOidcLoginUrl(): string {
    return `${getApiBaseUrl().replace(/\/$/, "")}/auth/oidc/login`;
  },

  async register(payload: RegisterPayload) {
    const result = await apiClient.post<AuthResponse>("/auth/register", {
      ...payload,
      accept_policies: payload.accept_policies === true,
    });
    if (result.data?.token) {
      persistSession(result.data);
    }
    return result;
  },

  async logout() {
    await apiClient.post("/auth/logout");
    apiClient.clearToken();
  },

  async me() {
    return apiClient.get<User>("/auth/me");
  },

  async patchProfile(body: { full_name?: string; avatar_url?: string | null }) {
    const result = await apiClient.patch<User>("/auth/me", body);
    if (result.data) {
      localStorage.setItem("clickora_user", JSON.stringify(result.data));
    }
    return result;
  },

  /** O backend revoga as outras sessões e devolve um token novo para esta. */
  async changePassword(current_password: string, new_password: string) {
    const result = await apiClient.post<{ message: string; token?: string; other_sessions_revoked?: boolean }>(
      "/auth/change-password",
      { current_password, new_password },
    );
    if (result.data?.token) apiClient.setToken(result.data.token);
    return result;
  },

  async revokeOtherSessions() {
    const result = await apiClient.post<{ message: string; token: string }>("/auth/sessions/revoke-others", {});
    if (result.data?.token) apiClient.setToken(result.data.token);
    return result;
  },

  async uploadAvatar(file: File) {
    const form = new FormData();
    form.append("avatar", file);
    const token = localStorage.getItem("clickora_token");
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/avatar`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: form,
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string; user?: User };
      if (!res.ok) {
        return { data: null, error: body.error || `Erro ${res.status}` };
      }
      if (body.user) {
        localStorage.setItem("clickora_user", JSON.stringify(body.user));
      }
      return { data: body, error: null };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Erro de rede";
      return { data: null, error: msg };
    }
  },

  async deleteAvatar() {
    const result = await apiClient.delete<{ ok: boolean; user: User }>("/auth/avatar");
    if (result.data?.user) {
      localStorage.setItem("clickora_user", JSON.stringify(result.data.user));
    }
    return result;
  },

  async resetPassword(email: string) {
    return apiClient.post("/auth/reset-password", { email });
  },

  async updatePassword(token: string, password: string) {
    return apiClient.post("/auth/update-password", { token, password });
  },

  async verifyEmail(token: string) {
    return apiClient.post<{ ok: boolean; email_verified: boolean }>("/auth/verify-email", { token });
  },

  async resendVerification() {
    return apiClient.post<{ ok: boolean; sent?: boolean; already_verified?: boolean }>("/auth/resend-verification", {});
  },

  async exportMyDataJson(): Promise<{ data: unknown | null; error: string | null }> {
    const token = localStorage.getItem("clickora_token");
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/me/data-export`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        return { data: null, error: body.error || `Erro ${res.status}` };
      }
      return { data: body, error: null };
    } catch (e) {
      return { data: null, error: e instanceof Error ? e.message : "Erro de rede" };
    }
  },

  async deleteAccount(password: string) {
    const result = await apiClient.post<{ message: string }>("/auth/me/delete-account", { password });
    if (!result.error && result.data) {
      apiClient.clearToken();
      localStorage.removeItem("clickora_user");
    }
    return result;
  },

  getStoredUser(): User | null {
    const raw = localStorage.getItem("clickora_user");
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  },

  getToken(): string | null {
    return localStorage.getItem("clickora_token");
  },

  isAuthenticated(): boolean {
    return !!this.getToken();
  },
};
