import type { NextFunction, Request, Response } from "express";
import {
  findVerifiedIsolatedHost,
  serveIsolatedLanderHtml,
} from "../lib/isolatedLanderService";
import { buildIsolatedHostFallbackHtml } from "../lib/isolatedLanderHtml";
import { liteTrackClickParams } from "../lib/buildLiteImpressionPixelUrl";
import { trustedEdgeOriginalHost } from "../lib/edgeSharedSecret";

function requestHostname(req: Request): string {
  const fromEdge = trustedEdgeOriginalHost(req);
  if (fromEdge) return fromEdge;
  const xf = req.headers["x-forwarded-host"];
  const raw =
    (typeof xf === "string" && xf.split(",")[0]) ||
    (typeof req.headers.host === "string" && req.headers.host) ||
    "";
  return raw.trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

/**
 * Domínio isolado (directo no Railway ou via Worker Cloudflare for SaaS): serve HTML estático na raiz/slug.
 * Não altera rotas `/api/*` (track, public, painel).
 * Mesmo HTML para qualquer UA — sem cloaking.
 */
export async function isolatedHostLanderMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    next();
    return;
  }
  const path = req.path || "/";
  if (path.startsWith("/api")) {
    next();
    return;
  }
  // Evitar capturar ficheiros estáticos / health do proxy
  if (path.includes(".") && !path.endsWith("/")) {
    next();
    return;
  }

  const host = requestHostname(req);
  if (!host || host.includes("railway.app") || host.includes("localhost")) {
    next();
    return;
  }

  try {
    const attributionQuery = liteTrackClickParams(req).toString();
    const result = await serveIsolatedLanderHtml(host, req.originalUrl || path, attributionQuery);
    if (!result.ok) {
      if (result.status === 404) {
        const isolated = await findVerifiedIsolatedHost(host);
        if (isolated) {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.setHeader("Cache-Control", "private, no-store");
          res.setHeader("X-Isolated-Lander", "missing");
          res.setHeader("X-Robots-Tag", "noindex, nofollow");
          res.status(404).send(buildIsolatedHostFallbackHtml("missing"));
          return;
        }
        next();
        return;
      }
      res.status(result.status).type("text/plain").send(result.error);
      return;
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    const hasQuery = Boolean(attributionQuery) || (req.originalUrl || "").includes("?");
    res.setHeader("Cache-Control", hasQuery ? "private, no-store" : "private, max-age=60");
    res.setHeader("X-Isolated-Lander", result.source);
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    if (req.method === "HEAD") {
      res.status(200).end();
      return;
    }
    res.status(200).send(result.html);
  } catch (err) {
    next(err);
  }
}
