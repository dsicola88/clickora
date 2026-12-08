/**
 * Cloudflare Worker — hosting isolado de landers (fora do fingerprint Vercel).
 *
 * - Páginas HTML: GET ORIGIN /public/isolated-lander?host=&path=
 * - /api/*: proxy para ORIGIN (track/r, pixel, etc.)
 *
 * ORIGIN_API_BASE = https://…railway.app/api
 * Em *.workers.dev, ?host=override permite teste; em custom domain usa o Host real.
 */

function originBase(env) {
  const raw = (env.ORIGIN_API_BASE || "").trim().replace(/\/+$/, "");
  return raw || "";
}

function apiRoot(env) {
  const base = originBase(env);
  if (!base) return "";
  return base.endsWith("/api") ? base : `${base}/api`;
}

function resolveLanderHost(url) {
  const qHost = (url.searchParams.get("host") || "").trim().toLowerCase();
  const hostname = url.hostname.toLowerCase();
  if (hostname.endsWith(".workers.dev") && qHost && !qHost.includes("workers.dev")) {
    return qHost;
  }
  return hostname;
}

async function proxyApi(request, env) {
  const root = apiRoot(env);
  if (!root) return new Response("ORIGIN_API_BASE em falta", { status: 500 });
  const incoming = new URL(request.url);
  const suffix = incoming.pathname.replace(/^\/api/, "") || "/";
  const target = new URL(root.replace(/\/+$/, "") + suffix + incoming.search);
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", incoming.hostname);
  headers.set("x-isolated-lander", "1");
  return fetch(target.toString(), {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    redirect: "manual",
  });
}

async function serveLander(request, env) {
  const root = apiRoot(env);
  if (!root) return new Response("ORIGIN_API_BASE em falta", { status: 500 });
  const url = new URL(request.url);
  const host = resolveLanderHost(url);
  const path = url.pathname || "/";
  const api = new URL(`${root}/public/isolated-lander`);
  api.searchParams.set("host", host);
  api.searchParams.set("path", path);
  for (const [k, v] of url.searchParams) {
    if (k === "host" || k === "path" || k === "pathname") continue;
    if (!api.searchParams.has(k)) api.searchParams.set(k, v);
  }
  const upstream = await fetch(api.toString(), {
    headers: {
      "user-agent": request.headers.get("user-agent") || "clickora-lander-edge",
      accept: "text/html",
      "x-forwarded-host": host,
    },
    redirect: "manual",
  });
  if (request.method === "HEAD") {
    return new Response(null, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") || "text/html; charset=utf-8",
        "cache-control": upstream.headers.get("cache-control") || "private, max-age=60",
        "x-robots-tag": "noindex, nofollow",
        "x-isolated-lander": upstream.headers.get("x-isolated-lander") || "edge",
      },
    });
  }
  const html = await upstream.text();
  const out = new Headers();
  out.set("content-type", upstream.headers.get("content-type") || "text/html; charset=utf-8");
  out.set("cache-control", upstream.headers.get("cache-control") || "private, max-age=60");
  out.set("x-robots-tag", "noindex, nofollow");
  out.set("x-isolated-lander", upstream.headers.get("x-isolated-lander") || "edge");
  out.set("x-content-type-options", "nosniff");
  return new Response(html, { status: upstream.status, headers: out });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return proxyApi(request, env);
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    return serveLander(request, env);
  },
};
