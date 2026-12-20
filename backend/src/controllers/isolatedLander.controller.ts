import type { Request, Response } from "express";
import { billingUserId } from "../lib/requestContext";
import {
  serveIsolatedLanderHtml,
  syncIsolatedSnapshotForPresell,
  upsertIsolatedLanderSnapshot,
} from "../lib/isolatedLanderService";
import { liteTrackClickParams } from "../lib/buildLiteImpressionPixelUrl";

export const isolatedLanderController = {
  /** Público — lander-worker Cloudflare (mesmo HTML para todos os UAs). */
  async getPublicHtml(req: Request, res: Response) {
    const hostRaw =
      (typeof req.query.host === "string" && req.query.host) ||
      (typeof req.headers["x-forwarded-host"] === "string" && req.headers["x-forwarded-host"]) ||
      (typeof req.headers.host === "string" && req.headers.host) ||
      "";
    const host = hostRaw.split(",")[0]!.trim().toLowerCase().replace(/:\d+$/, "");
    const path =
      (typeof req.query.path === "string" && req.query.path) ||
      (typeof req.query.pathname === "string" && req.query.pathname) ||
      "/";
    const lang = typeof req.query.lang === "string" ? req.query.lang.trim().slice(0, 16) : "";
    const servePath =
      lang && !/[?&]lang=/.test(path) ? `${path}${path.includes("?") ? "&" : "?"}lang=${encodeURIComponent(lang)}` : path;

    const attributionQuery = liteTrackClickParams(req).toString();
    const result = await serveIsolatedLanderHtml(host, servePath, attributionQuery);
    if (!result.ok) {
      return res.status(result.status).type("text/plain").send(result.error);
    }
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", attributionQuery ? "private, no-store" : "private, max-age=60");
    res.setHeader("X-Isolated-Lander", result.source);
    res.setHeader("X-Robots-Tag", "noindex, nofollow");
    return res.status(200).send(result.html);
  },

  async putSnapshot(req: Request, res: Response) {
    const userId = billingUserId(req);
    const domainId =
      (typeof req.params.id === "string" && req.params.id.trim()) ||
      (typeof req.body?.domain_id === "string" ? req.body.domain_id.trim() : "");
    const presellId = typeof req.body?.presell_id === "string" ? req.body.presell_id.trim() : "";
    const pathKey = typeof req.body?.path_key === "string" ? req.body.path_key.trim() : "";
    const html = typeof req.body?.html === "string" ? req.body.html : "";
    if (!domainId || !presellId || !pathKey || !html) {
      return res.status(400).json({ error: "domain_id, presell_id, path_key e html são obrigatórios." });
    }
    const result = await upsertIsolatedLanderSnapshot({
      userId,
      domainId,
      presellId,
      pathKey,
      html,
    });
    if (!result.ok) return res.status(400).json({ error: result.error });
    return res.json({ ok: true, hash: result.hash, storage_key: result.storageKey });
  },

  async syncPresell(req: Request, res: Response) {
    const userId = billingUserId(req);
    const presellId = req.params.presellId?.trim() || "";
    if (!presellId) return res.status(400).json({ error: "presellId em falta" });
    const result = await syncIsolatedSnapshotForPresell(userId, presellId);
    return res.json({ ok: true, synced: result.synced, errors: result.errors });
  },
};
