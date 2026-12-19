/**
 * Edge Middleware (Vercel): superfície pública por host.
 * — Marketing (dclickora / preview): `robots.txt` indexável; resto segue para a SPA.
 * — Domínio principal (dclickora.com / www): NÃO serve presells nem redirects de assinantes
 *   (`/p/*`, `/l/*`, slugs, `/api/track/r|rot/*` e API da presell sem sessão → 404).
 *   Presells só em domínio do assinante ou domínio técnico isolado.
 * — Domínios de assinantes / tracking: só landers, páginas legais, `/api` e estáticos.
 *   Lander (`/{slug}`, `/p/:id`): HTML inicial com título, texto e CTA → `/api/track/r/`,
 *   o mesmo para pessoa, AdsBot e Googlebot. A SPA hidrata depois. Shell neutro só nas
 *   páginas legais e na raiz sem presell. Painel SaaS → dclickora. Caminhos desconhecidos
 *   → 404 real. Ficheiros de verificação Google só no host dono.
 *
 * Mesma resposta para qualquer User-Agent: nada aqui depende de bot/IP.
 */

import {
  followUpPublicPresellPath,
  hasPublicPresellContent,
  injectTenantPresellIntoShell,
  tenantPresellApiPath,
} from "./tenantPresellPrerender.js";

/** Mesmo destino que `frontend/vercel.json` — fallback se o fetch same-origin não devolver JSON. */
const RAILWAY_API_ORIGIN = "https://clickora-production-f24a0a3c.up.railway.app";

const MARKETING_ROBOTS = `# dclickora — site institucional (indexável)
User-agent: *
Allow: /

Sitemap: https://www.dclickora.com/sitemap.xml
`;

const TENANT_ROBOTS = `User-agent: *
Disallow: /
`;

const MAIN_SITE_ORIGIN = "https://www.dclickora.com";
export const TENANT_SHELL_PATH = "/tenant-shell.html";

/** Cada ficheiro de verificação do Search Console só responde no(s) host(s) do respetivo dono. */
const SITE_VERIFICATION_FILES = {
  "googleae3afd87ea0e96cd.html": ["dclickora.com", "www.dclickora.com"],
  "google3501df392bc0f6af.html": ["truefindlab.blog", "www.truefindlab.blog"],
};

/** Páginas legais ligadas a partir das landers (rodapés `/termos`, `/aviso-cookies`…). */
const TENANT_LEGAL_SEGMENTS = new Set(["privacidade", "termos", "aviso-medico", "aviso-cookies"]);

/**
 * 1º segmento do painel / marketing da plataforma. Em host de assinante → dclickora.
 * Segmento único só redireciona se também for reservado como slug (ver `publicPresellBarePath.ts`),
 * para não roubar slugs de presell existentes.
 */
const RESERVED_SINGLE_SEGMENTS = new Set([
  "auth",
  "login",
  "planos",
  "plans",
  "reset-password",
  "verify-email",
  "presell-para-afiliados",
  "super-presell",
  "rastreamento-afiliados",
  "guia-vendas-afiliados",
  "presell",
  "tracking",
  "resultados",
  "integrations",
  "settings",
  "admin",
  "account",
  "home",
  "presells",
  "plataformas",
  "relatorios",
  "analytics",
  "rotadores",
  "blacklist",
  "url-builder",
  "logs",
  "vendas",
  "campaigns",
  "create-presell",
  "keywords",
  "lessons",
  "agency-ready",
  "setup-assistant",
]);

const PANEL_FIRST_SEGMENTS = new Set([
  ...RESERVED_SINGLE_SEGMENTS,
  "inicio",
  "aulas",
  "agency",
  "pronto-agency",
  "ajuda",
  "conta",
  "campanhas",
  "palavras-chave",
  "radar-demanda",
  "integracoes",
  "configuracoes",
  "dpilot",
]);

const NOT_FOUND_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width, initial-scale=1"><title>404</title></head>
<body style="font-family:system-ui,sans-serif;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;color:#334155"><p>404 — Page not found</p></body></html>
`;

function hostOnly(hostHeader) {
  return String(hostHeader || "")
    .toLowerCase()
    .split(":")[0]
    .trim();
}

function isMainMarketingHost(host) {
  if (!host) return false;
  if (host === "localhost" || host === "127.0.0.1") return true;
  if (host.endsWith(".vercel.app")) return true;
  return host === "dclickora.com" || host === "www.dclickora.com";
}

/** Hosts da própria plataforma (mesma lista que `isMainHost` em `index.html`). */
export function isPlatformHost(host) {
  if (!host) return true;
  if (isMainMarketingHost(host)) return true;
  return host === "clickora.com" || host === "www.clickora.com";
}

function decodeSegment(seg) {
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

/**
 * Decide o que um host de assinante pode servir num dado caminho.
 * @returns {{ kind: "pass" } | { kind: "shell" } | { kind: "presell" } | { kind: "panel" } | { kind: "not_found" } | { kind: "lite" }}
 */
export function classifyTenantPath(pathname) {
  const raw = String(pathname || "/");
  if (raw.startsWith("/api/") || raw === "/api") return { kind: "pass" };
  if (raw.startsWith("/assets/")) return { kind: "pass" };
  if (/^\/l\/[^/]+\/?$/i.test(raw)) return { kind: "lite" };
  if (raw === "/index.html") return { kind: "shell" };
  if (raw === "/sitemap.xml") return { kind: "not_found" };

  const trimmed = raw.replace(/\/+$/, "") || "/";
  if (trimmed === "/") return { kind: "shell" };

  const parts = trimmed.split("/").filter(Boolean);
  const first = decodeSegment(parts[0] || "").toLowerCase();

  /**
   * Caminhos com extensão (`/wp-login.php`, `/.env`, `/x.html`) NUNCA são ficheiros do assinante: sem
   * isto o rewrite `/(.*) → /index.html` devolvia 200 com o HTML de marketing da plataforma (título,
   * token do Search Console, `index, follow`) em qualquer URL — assinatura clássica de site com
   * conteúdo injetado. Só o shell neutro (alvo do rewrite) é servido como ficheiro.
   */
  if ((parts[parts.length - 1] || "").includes(".")) {
    return raw === TENANT_SHELL_PATH ? { kind: "pass" } : { kind: "not_found" };
  }

  if (first === "p") {
    return parts.length === 2 ? { kind: "presell" } : { kind: "not_found" };
  }

  if (parts.length === 1) {
    if (TENANT_LEGAL_SEGMENTS.has(first)) return { kind: "shell" };
    if (RESERVED_SINGLE_SEGMENTS.has(first)) return { kind: "panel" };
    if (first === "api" || first === "assets" || first === "l") return { kind: "not_found" };
    return { kind: "presell" };
  }

  if (PANEL_FIRST_SEGMENTS.has(first)) return { kind: "panel" };
  return { kind: "not_found" };
}

/**
 * `/l/<id>` e `/api/*` são reescritos para a Railway pelo vercel.json. Nesse salto o host que
 * chega é muitas vezes `*.vercel.app` ou `*.railway.app`, não o domínio do assinante.
 * Sem `visitor_host` a API não reconhece o domínio e a presell/o clique falham.
 * O valor vem sempre do Host real (sobrepõe o que vier na query); o resto da query (gclid, UTMs) fica.
 */
function withVisitorHost(request, url, host) {
  if (url.searchParams.get("visitor_host") === host) return undefined;
  const target = new URL(url.toString());
  target.searchParams.set("visitor_host", host);
  return rewriteTo(request, `${target.pathname}${target.search}`);
}

function rewriteTo(request, pathname) {
  return new Response(null, {
    headers: { "x-middleware-rewrite": new URL(pathname, request.url).toString() },
  });
}

async function fetchWithTimeout(url, accept) {
  const headers = new Headers();
  headers.set("accept", accept);
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
  try {
    return await fetch(url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: ctrl ? ctrl.signal : undefined,
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function withVisitorHostUrl(base, pathname, host) {
  const target = new URL(pathname, base);
  if (!target.searchParams.get("visitor_host")) target.searchParams.set("visitor_host", host);
  return target.toString();
}

function isJsonResponse(res) {
  const ct = (res && res.headers && res.headers.get("content-type")) || "";
  return /application\/json/i.test(ct);
}

async function fetchSameOrigin(request, pathname, host) {
  return fetchWithTimeout(
    withVisitorHostUrl(request.url, pathname, host),
    pathname.endsWith(".html") || pathname.includes(".html?") ? "text/html" : "application/json",
  );
}

async function fetchPublicApi(request, pathname, host) {
  try {
    const sameOrigin = await fetchSameOrigin(request, pathname, host);
    if (sameOrigin && (sameOrigin.ok || sameOrigin.status === 404 || sameOrigin.status === 403) && isJsonResponse(sameOrigin)) {
      return sameOrigin;
    }
  } catch {
    /* o rewrite Vercel → Railway pode falhar no fetch interno; tenta a API directa */
  }
  return fetchWithTimeout(withVisitorHostUrl(`${RAILWAY_API_ORIGIN}/`, pathname, host), "application/json");
}

function pageFromPublicPayload(payload) {
  if (!payload || typeof payload !== "object") return null;
  if (payload.purpose === "tracking") return null;
  const id = typeof payload.id === "string" ? payload.id.trim() : "";
  if (!id) return null;
  return payload;
}

/**
 * Primeiro HTML da Final URL: título + texto + CTA no mesmo documento para qualquer UA.
 * A SPA continua no shell (scripts iguais). Sem troca de conteúdo por bot/IP.
 */
async function serveTenantPresellHtml(request, url, host, pathname) {
  const apiPath = tenantPresellApiPath(pathname);
  if (!apiPath) return rewriteTo(request, TENANT_SHELL_PATH);

  let apiRes;
  let shellRes;
  try {
    [apiRes, shellRes] = await Promise.all([
      fetchPublicApi(request, apiPath, host),
      fetchSameOrigin(request, TENANT_SHELL_PATH, host),
    ]);
  } catch {
    return rewriteTo(request, TENANT_SHELL_PATH);
  }

  if (!apiRes || apiRes.status === 404 || apiRes.status === 403) {
    if (pathname === "/" || pathname === "") return rewriteTo(request, TENANT_SHELL_PATH);
    return notFound();
  }
  if (!apiRes.ok) return rewriteTo(request, TENANT_SHELL_PATH);

  let payload = null;
  try {
    payload = await apiRes.json();
  } catch {
    return rewriteTo(request, TENANT_SHELL_PATH);
  }
  let page = pageFromPublicPayload(payload);
  if (page && !hasPublicPresellContent(page)) {
    const follow = followUpPublicPresellPath(page);
    if (follow) {
      try {
        const fullRes = await fetchPublicApi(request, follow, host);
        if (fullRes && fullRes.ok && isJsonResponse(fullRes)) {
          page = pageFromPublicPayload(await fullRes.json()) || page;
        }
      } catch {
        /* a SPA na raiz ainda carrega a presell completa */
      }
    }
  }
  if (!page) {
    if ((pathname.replace(/\/+$/, "") || "/") === "/") return rewriteTo(request, TENANT_SHELL_PATH);
    return notFound();
  }
  if (!hasPublicPresellContent(page) && (pathname.replace(/\/+$/, "") || "/") === "/") {
    return rewriteTo(request, TENANT_SHELL_PATH);
  }

  let shellHtml = "";
  try {
    shellHtml = shellRes && shellRes.ok ? await shellRes.text() : "";
  } catch {
    shellHtml = "";
  }
  if (!shellHtml) return rewriteTo(request, TENANT_SHELL_PATH);

  const html = injectTenantPresellIntoShell(shellHtml, page, host, url.searchParams);
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, max-age=60",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "X-Presell-Prerender": "1",
    },
  });
}

function notFound() {
  return new Response(NOT_FOUND_HTML, {
    status: 404,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Domínio principal da plataforma (sem localhost / previews Vercel). */
export function isPlatformMainHost(host) {
  return host === "dclickora.com" || host === "www.dclickora.com";
}

/**
 * 1º segmento das rotas da SPA no domínio principal (site institucional, legais, auth e painel).
 * Fora desta lista → 404 real (o domínio do SaaS não resolve slugs de presell).
 * `tenantEdgeMiddleware.test.ts` garante que cobre todas as rotas de `App.tsx`.
 */
const MAIN_HOST_SPA_SEGMENTS = new Set([
  ...PANEL_FIRST_SEGMENTS,
  ...TENANT_LEGAL_SEGMENTS,
  "index.html",
  "agency",
  "aulas",
  "conta",
]);

/**
 * Ficheiros estáticos reais do site institucional (`frontend/public`). Qualquer outro caminho com
 * extensão no domínio principal → 404 (em vez do 200 com o HTML da home, que parece conteúdo injetado).
 * `tenantEdgeMiddleware.test.ts` garante que tudo o que existe em `public/` está coberto.
 */
const MAIN_HOST_STATIC_FILES = new Set([
  "/index.html",
  "/favicon.ico",
  "/favicon.svg",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/brand-dclickora.png",
  "/manifest.webmanifest",
  "/placeholder.svg",
  "/sw-push.js",
  "/sitemap.xml",
  "/robots-marketing.txt",
  "/version.json",
]);
const MAIN_HOST_STATIC_PREFIXES = ["/landing/", "/sounds/"];

/** API de conteúdo das presells: no domínio principal só com sessão (o backend serve apenas o dono). */
const MAIN_HOST_SESSION_ONLY_API = [/^\/api\/public\/presells\//i, /^\/api\/public\/custom-domain\//i];
/** Saltos para ofertas/rotadores: nunca no domínio principal (só em domínio do assinante ou técnico). */
const MAIN_HOST_BLOCKED_API = [/^\/api\/track\/r\//i, /^\/api\/track\/rot\//i];

/**
 * Domínio principal (dclickora.com / www): o que pode servir num caminho.
 * @returns {{ kind: "pass" } | { kind: "not_found" } | { kind: "api_not_found" }}
 */
export function classifyMainHostPath(pathname, { hasSession = false } = {}) {
  const raw = String(pathname || "/");
  if (raw.startsWith("/api/") || raw === "/api") {
    if (MAIN_HOST_BLOCKED_API.some((re) => re.test(raw))) return { kind: "api_not_found" };
    if (!hasSession && MAIN_HOST_SESSION_ONLY_API.some((re) => re.test(raw))) return { kind: "api_not_found" };
    return { kind: "pass" };
  }
  if (raw.startsWith("/assets/")) return { kind: "pass" };

  const trimmed = raw.replace(/\/+$/, "") || "/";
  if (trimmed === "/") return { kind: "pass" };
  const parts = trimmed.split("/").filter(Boolean);
  if ((parts[parts.length - 1] || "").includes(".")) {
    const lower = trimmed.toLowerCase();
    const known = MAIN_HOST_STATIC_FILES.has(lower) || MAIN_HOST_STATIC_PREFIXES.some((pre) => lower.startsWith(pre));
    return known ? { kind: "pass" } : { kind: "not_found" };
  }

  const first = decodeSegment(parts[0] || "").toLowerCase();
  if (first === "p" || first === "l" || first === "track") return { kind: "not_found" };
  return MAIN_HOST_SPA_SEGMENTS.has(first) ? { kind: "pass" } : { kind: "not_found" };
}

/** `*.vercel.app` (alias de produção e previews): mesmo projeto, mesma app — mesma regra do domínio principal. */
export function isVercelAppHost(host) {
  return Boolean(host) && host.endsWith(".vercel.app");
}

function presellNotPublicJson() {
  return new Response(
    JSON.stringify({ error: "Página não encontrada", code: "PRESELL_NOT_PUBLIC_ON_MAIN_HOST" }),
    {
      status: 404,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}

/**
 * O domínio principal (SaaS + site institucional) NÃO serve presells nem redirects de assinantes.
 * Aqui o host é fiável (o backend, atrás do rewrite Vercel → Railway, só o conhece com Referer/Origin).
 * — `/p/*`, `/l/*`, `/track/*` e slugs desconhecidos: 404 real.
 * — `/api/track/r|rot/*`: 404 (o salto para a oferta só existe no domínio do assinante).
 * — API de conteúdo da presell sem sessão (`Authorization: Bearer`): 404. Com sessão, o backend só
 *   devolve o conteúdo ao próprio dono (preview privado em `/presells/preview/:id`).
 * Mesma resposta para qualquer User-Agent (AdsBot, Googlebot, humano).
 */
function mainHostGuard(request, pathname) {
  const hasSession = /^Bearer\s+\S+/i.test(request.headers.get("authorization") || "");
  const decision = classifyMainHostPath(pathname, { hasSession });
  if (decision.kind === "api_not_found") return presellNotPublicJson();
  if (decision.kind === "not_found") return notFound();
  return undefined;
}

export default async function middleware(request) {
  const url = new URL(request.url);
  const host = hostOnly(request.headers.get("host"));
  const pathname = url.pathname;

  if (pathname === "/robots.txt") {
    const body = isMainMarketingHost(host) ? MARKETING_ROBOTS : TENANT_ROBOTS;
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const verificationFile = pathname.slice(1);
  if (/^google[0-9a-f]+\.html$/i.test(verificationFile)) {
    const owners = SITE_VERIFICATION_FILES[verificationFile.toLowerCase()];
    if (owners && owners.includes(host)) return undefined;
    return notFound();
  }

  if (isPlatformMainHost(host) || isVercelAppHost(host)) {
    const blocked = mainHostGuard(request, pathname);
    if (blocked) return blocked;
  }

  if (isPlatformHost(host)) return undefined;

  /** Conteúdo de marketing da plataforma nunca é servido num domínio de assinante. */
  if (/^\/api\/public\/plans-landing(\/|$)/i.test(pathname)) return presellNotPublicJson();

  const decision = classifyTenantPath(pathname);
  switch (decision.kind) {
    case "shell":
      if ((pathname.replace(/\/+$/, "") || "/") === "/") {
        return serveTenantPresellHtml(request, url, host, "/");
      }
      return rewriteTo(request, TENANT_SHELL_PATH);
    case "presell":
      return serveTenantPresellHtml(request, url, host, pathname);
    case "lite":
      return withVisitorHost(request, url, host);
    case "panel":
      return Response.redirect(`${MAIN_SITE_ORIGIN}${pathname}${url.search}`, 308);
    case "not_found":
      return notFound();
    default:
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        return withVisitorHost(request, url, host);
      }
      return undefined;
  }
}

export const config = {
  /** `/api/` fica de fora, exceto as rotas guardadas no domínio principal. */
  matcher: [
    "/((?!api/|assets/).*)",
    "/api/public/presells/:path*",
    "/api/public/custom-domain/:path*",
    "/api/public/plans-landing/:path*",
    "/api/track/r/:path*",
    "/api/track/rot/:path*",
  ],
};
