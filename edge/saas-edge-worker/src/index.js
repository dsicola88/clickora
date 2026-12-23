/**
 * Edge Cloudflare for SaaS da dclickora.
 *
 * Domínio do afiliado (CNAME/ALIAS → edge.dclickora.com) → este Worker → API no Railway.
 * Proxy transparente: o mesmo pedido e a mesma resposta para qualquer visitante ou bot
 * (sem cloaking). O Worker só acrescenta headers autenticados com o host, IP e país reais,
 * porque o hop Worker → origin troca o Host e o IP de ligação.
 */

const HEALTH_PATH = "/__clickora_edge/health";

/** Headers que o visitante não pode escolher: são recalculados aqui. */
const STRIP_REQUEST_HEADERS = [
  "host",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
  "forwarded",
  "x-original-host",
  "x-vercel-forwarded-host",
  "x-vercel-forwarded-for",
];

function cleanHost(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
}

function isPlatformHost(host, zone) {
  return host === zone || host.endsWith(`.${zone}`);
}

function textResponse(status, body) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

export function buildOriginHeaders(request, host, secret) {
  const headers = new Headers(request.headers);
  for (const key of [...headers.keys()]) {
    if (key.startsWith("x-clickora-")) headers.delete(key);
  }
  for (const key of STRIP_REQUEST_HEADERS) headers.delete(key);

  headers.set("x-forwarded-host", host);
  headers.set("x-forwarded-proto", "https");
  headers.set("x-clickora-edge", "saas");
  headers.set("x-clickora-edge-secret", secret);
  headers.set("x-clickora-original-host", host);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-clickora-visitor-ip", ip);
  const country = request.cf && request.cf.country;
  if (country) headers.set("x-clickora-visitor-country", String(country));
  return headers;
}

/** Redirects e cookies do origin apontam para o host do Railway: voltam para o domínio do afiliado. */
export function rewriteOriginResponse(response, originHost, host) {
  const out = new Response(response.body, response);
  const location = out.headers.get("location");
  if (location) {
    try {
      const u = new URL(location);
      if (cleanHost(u.hostname) === originHost) {
        u.protocol = "https:";
        u.hostname = host;
        u.port = "";
        out.headers.set("location", u.toString());
      }
    } catch {
      /* Location relativo: já serve o domínio do afiliado */
    }
  }
  const cookies = typeof out.headers.getSetCookie === "function" ? out.headers.getSetCookie() : [];
  if (cookies.some((c) => /;\s*domain=/i.test(c))) {
    out.headers.delete("set-cookie");
    for (const c of cookies) {
      out.headers.append(
        "set-cookie",
        c.replace(/;\s*domain=([^;]*)/gi, (m, d) => (cleanHost(d.replace(/^\./, "")) === originHost ? "" : m)),
      );
    }
  }
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const host = cleanHost(url.hostname);
    const zone = cleanHost(env.PLATFORM_ZONE || "dclickora.com");

    if (url.pathname === HEALTH_PATH) {
      return textResponse(200, "ok");
    }

    if (isPlatformHost(host, zone)) {
      // Hostnames da própria zona: o Worker não interfere (rota */* cobre a zona inteira).
      if (host === cleanHost(env.EDGE_HOST || `edge.${zone}`)) return textResponse(404, "Not found");
      return fetch(request);
    }

    const secret = String(env.EDGE_SHARED_SECRET || "").trim();
    let origin;
    try {
      origin = new URL(env.ORIGIN_URL);
    } catch {
      origin = null;
    }
    if (!secret || !origin) {
      return textResponse(503, "Service temporarily unavailable");
    }

    const target = new URL(url.pathname + url.search, origin);
    const method = request.method.toUpperCase();
    const init = {
      method,
      headers: buildOriginHeaders(request, host, secret),
      body: method === "GET" || method === "HEAD" ? undefined : request.body,
      redirect: "manual",
    };

    let response;
    try {
      response = await fetch(target.toString(), init);
    } catch {
      return textResponse(502, "Bad gateway");
    }
    return rewriteOriginResponse(response, cleanHost(origin.hostname), host);
  },
};
