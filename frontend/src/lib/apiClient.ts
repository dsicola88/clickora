import { getResolvedPublicApiBaseUrl } from "@/config/publicApiUrl";

const API_BASE_URL = getResolvedPublicApiBaseUrl();

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private getToken(): string | null {
    return localStorage.getItem("clickora_token");
  }

  /** Um 401 de um pedido antigo não pode apagar o token emitido depois (troca de password, outro separador). */
  private logoutIfTokenUnchanged(sentToken: string | null): void {
    if (sentToken !== null && this.getToken() !== sentToken) return;
    localStorage.removeItem("clickora_token");
    localStorage.removeItem("clickora_user");
    window.dispatchEvent(new CustomEvent("auth:logout"));
  }

  private getHeaders(extraHeaders?: Record<string, string>): HeadersInit {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...extraHeaders,
    };

    const token = this.getToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }

    return headers;
  }

  /** Multipart: sem `Content-Type` (o browser define o boundary). */
  private getFormDataHeaders(extraHeaders?: Record<string, string>): HeadersInit {
    const headers: Record<string, string> = { ...extraHeaders };
    const token = this.getToken();
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    return headers;
  }

  /** GET sem `Content-Type: json` — para CSV e outros binários. */
  private getAuthHeaders(accept = "text/csv, application/json;q=0.5, */*;q=0.1"): HeadersInit {
    const headers: Record<string, string> = { Accept: accept };
    const token = this.getToken();
    if (token) headers["Authorization"] = `Bearer ${token}`;
    return headers;
  }

  async request<T>(
    endpoint: string,
    options: {
      method?: string;
      body?: unknown;
      headers?: Record<string, string>;
      /** Cancela o pedido (ex.: timeout em operações lentas como envio SMTP). */
      signal?: AbortSignal;
    } = {}
  ): Promise<{ data: T | null; error: string | null; errorCode?: string | null; errorBody?: unknown }> {
    const { method = "GET", body, headers, signal } = options;
    const isFormData = typeof FormData !== "undefined" && body instanceof FormData;

    try {
      const isPublicPresellGet =
        method === "GET" &&
        (endpoint.startsWith("/public/presells/") ||
          endpoint === "/public/custom-domain/root-presell");

      /** Evita `/path/` → 404 em proxies/Express quando a rota está registada sem barra final. */
      const path = endpoint.length > 1 ? endpoint.replace(/\/+$/, "") : endpoint;
      const sentToken = this.getToken();
      const response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: isFormData ? this.getFormDataHeaders(headers) : this.getHeaders(headers),
        body: isFormData ? (body as FormData) : body ? JSON.stringify(body) : undefined,
        signal,
        ...(isPublicPresellGet ? { cache: "default" as RequestCache } : {}),
      });

      if (!response.ok) {
        if (response.status === 502 || response.status === 504) {
          const errorData = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
          const fromBody = errorData.error || errorData.message;
          return {
            data: null,
            error:
              fromBody ||
              "O pedido expirou no proxy (Vercel → API). Tente «Verificar» de novo; se persistir, defina VITE_PUBLIC_API_URL no build com o URL direto da API (Railway …/api) para contornar o proxy, ou confirme que o serviço na Railway está em execução.",
            errorCode: null,
            errorBody: errorData,
          };
        }
        const errorData = (await response.json().catch(() => ({}))) as {
          message?: string;
          error?: string;
          code?: string;
          details?: { fieldErrors?: Record<string, string[]>; formErrors?: string[] };
          critical_issues?: Array<{ name?: string; evidence?: string; remediation?: string }>;
        };
        const errCode = typeof errorData.code === "string" ? errorData.code : null;
        /** COMPLIANCE_GATE: `message` é só disclaimer — preferir `error` + regras que falharam. */
        let message =
          errCode === "COMPLIANCE_GATE"
            ? errorData.error || errorData.message || `Erro ${response.status}`
            : errorData.message || errorData.error || `Erro ${response.status}`;
        if (errCode === "COMPLIANCE_GATE" && Array.isArray(errorData.critical_issues)) {
          const issues = errorData.critical_issues
            .map((r) => (r.name || r.evidence || r.remediation || "").trim())
            .filter(Boolean)
            .slice(0, 4);
          if (issues.length) message = `${message}: ${issues.join(" · ")}`;
        }
        const fe = errorData.details?.fieldErrors;
        if (fe && typeof fe === "object") {
          const parts = Object.entries(fe).flatMap(([key, msgs]) =>
            Array.isArray(msgs) ? msgs.map((m) => `${key}: ${m}`) : [],
          );
          if (parts.length) message = `${message} (${parts.join("; ")})`;
        }

        if (response.status === 401) {
          this.logoutIfTokenUnchanged(sentToken);
        } else if (
          response.status === 403 &&
          typeof errCode === "string" &&
          errCode.startsWith("subscription_")
        ) {
          window.dispatchEvent(
            new CustomEvent("auth:subscription-blocked", {
              detail: { code: errCode, message },
            }),
          );
        }

        return { data: null, error: message, errorCode: errCode, errorBody: errorData };
      }

      const data = await response.json().catch(() => null);
      return { data: data as T, error: null };
    } catch (err: unknown) {
      const aborted =
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError");
      if (aborted) {
        return {
          data: null,
          error:
            "Pedido cancelado ou expirou (timeout). Verifique se a API responde ou tente de novo dentro de instantes.",
          errorCode: null,
        };
      }
      const message = err instanceof Error ? err.message : "Erro de conexão com o servidor";
      return { data: null, error: message, errorCode: null };
    }
  }

  get<T>(endpoint: string) {
    return this.request<T>(endpoint, { method: "GET" });
  }

  /**
   * Resposta bruta (ex.: CSV). Em erro, tenta JSON para a mensagem.
   */
  async getBlob(endpoint: string): Promise<{
    data: Blob | null;
    filename: string | null;
    /** Próxima página em exportações CSV paginadas (base64url). */
    nextCursor: string | null;
    error: string | null;
  }> {
    try {
      const sentToken = this.getToken();
      const response = await fetch(`${this.baseUrl}${endpoint}`, {
        method: "GET",
        headers: this.getAuthHeaders(),
      });

      if (!response.ok) {
        const errorData = (await response.json().catch(() => ({}))) as {
          message?: string;
          error?: string;
          code?: string;
        };
        const message = errorData.message || errorData.error || `Erro ${response.status}`;
        const errCode = typeof errorData.code === "string" ? errorData.code : null;
        if (response.status === 401) {
          this.logoutIfTokenUnchanged(sentToken);
        } else if (
          response.status === 403 &&
          typeof errCode === "string" &&
          errCode.startsWith("subscription_")
        ) {
          window.dispatchEvent(
            new CustomEvent("auth:subscription-blocked", {
              detail: { code: errCode, message },
            }),
          );
        }
        return { data: null, filename: null, nextCursor: null, error: message };
      }

      const cd = response.headers.get("Content-Disposition");
      let filename: string | null = null;
      if (cd) {
        const star = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(cd);
        const plain = /filename="([^"]+)"/i.exec(cd) || /filename=([^;\s]+)/i.exec(cd);
        const raw = star?.[1]?.trim() || plain?.[1]?.trim();
        if (raw) {
          try {
            filename = decodeURIComponent(raw.replace(/^["']|["']$/g, ""));
          } catch {
            filename = raw.replace(/^["']|["']$/g, "");
          }
        }
      }

      const nextCursor = response.headers.get("X-Next-Cursor");
      const blob = await response.blob();
      return { data: blob, filename, nextCursor, error: null };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Erro de conexão com o servidor";
      return { data: null, filename: null, nextCursor: null, error: message };
    }
  }

  post<T>(endpoint: string, body?: unknown, headers?: Record<string, string>, signal?: AbortSignal) {
    return this.request<T>(endpoint, { method: "POST", body, headers, signal });
  }

  postFormData<T>(endpoint: string, formData: FormData) {
    return this.request<T>(endpoint, { method: "POST", body: formData });
  }

  put<T>(endpoint: string, body?: unknown) {
    return this.request<T>(endpoint, { method: "PUT", body });
  }

  patch<T>(endpoint: string, body?: unknown) {
    return this.request<T>(endpoint, { method: "PATCH", body });
  }

  delete<T>(endpoint: string) {
    return this.request<T>(endpoint, { method: "DELETE" });
  }

  setToken(token: string) {
    localStorage.setItem("clickora_token", token);
  }

  clearToken() {
    localStorage.removeItem("clickora_token");
    localStorage.removeItem("clickora_user");
  }
}

export const apiClient = new ApiClient(API_BASE_URL);
