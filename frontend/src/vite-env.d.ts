/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL HTTPS da API (com `/api`), ex. `https://xxx.up.railway.app/api`. Preferir a `VITE_API_URL`. */
  readonly VITE_PUBLIC_API_URL?: string;
  /** @deprecated Usar `VITE_PUBLIC_API_URL` */
  readonly VITE_API_URL?: string;
  /** URL HTTPS da API só para pixel/redirect (IP real). Se vazio, usa fallback Railway em produção. */
  readonly VITE_PUBLIC_TRACK_API_URL?: string;
  readonly VITE_PUBLIC_APP_URL?: string;
  /** Origem pública do site (HTTPS, sem barra final), ex. `https://www.dclickora.com` — OG, sitemap, links canónicos. */
  readonly VITE_PUBLIC_SITE_ORIGIN?: string;
  /** Domínio técnico isolado só para presells publicadas (nunca o domínio principal). */
  readonly VITE_PUBLIC_PRESELL_HOST?: string;
  /** OAuth Web client ID (Google Cloud Console) — igual a GOOGLE_OAUTH_CLIENT_ID na API */
  readonly VITE_GOOGLE_CLIENT_ID?: string;
  /** Mostra o botão SSO enterprise (OIDC). Sem isto o botão não aparece — evita link quebrado. */
  readonly VITE_OIDC_SSO_ENABLED?: string;
  /** Identificador do deploy. Igual a /version.json. */
  readonly VITE_APP_RELEASE?: string;
  /** `1` = widgets HTML renderizados em iframe sandbox (sem acesso à sessão/DOM). Desligado por defeito. */
  readonly VITE_HTML_WIDGET_SANDBOX?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
