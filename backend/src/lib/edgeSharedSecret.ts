import { createHash, timingSafeEqual } from "node:crypto";
import type { Request } from "express";

/**
 * Segredo partilhado Worker ↔ origin (`TRACK_EDGE_SHARED_SECRET`).
 * Em produção, sem TRACK_EDGE, cai no JWT_SECRET (mesmo contrato que getEdgeDest).
 */
export function trackEdgeSharedSecret(): string {
  return (
    process.env.TRACK_EDGE_SHARED_SECRET?.trim() ||
    (process.env.NODE_ENV === "production" || process.env.TRACK_EDGE_REQUIRE_SECRET === "1"
      ? process.env.JWT_SECRET?.trim() || ""
      : "")
  );
}

function digest(v: string): Buffer {
  return createHash("sha256").update(v, "utf8").digest();
}

export function edgeSecretMatches(provided: string, secret: string): boolean {
  if (!secret || !provided) return false;
  return timingSafeEqual(digest(provided), digest(secret));
}

function headerValue(req: Request, name: string): string {
  const raw = typeof req.get === "function" ? req.get(name) : req.headers?.[name];
  return String(Array.isArray(raw) ? raw[0] : raw ?? "").trim();
}

/** Pedido autenticado por um Worker da dclickora (header `x-clickora-edge-secret`). */
export function requestFromTrustedEdge(req: Request): boolean {
  return edgeSecretMatches(headerValue(req, "x-clickora-edge-secret"), trackEdgeSharedSecret());
}

function trustedHeader(req: Request, name: string): string {
  return requestFromTrustedEdge(req) ? headerValue(req, name) : "";
}

/** IP do visitante visto pelo Cloudflare, enviado pelo Worker autenticado. */
export function trustedEdgeVisitorIpHeader(req: Request): string {
  return trustedHeader(req, "x-clickora-visitor-ip");
}

/** País ISO do visitante (`request.cf.country`), enviado pelo Worker autenticado. */
export function trustedEdgeVisitorCountry(req: Request): string | null {
  const code = trustedHeader(req, "x-clickora-visitor-country").toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === "XX" || code === "T1") return null;
  return code;
}

/** Hostname público pedido pelo visitante (domínio do afiliado), enviado pelo Worker autenticado. */
export function trustedEdgeOriginalHost(req: Request): string | null {
  const host = trustedHeader(req, "x-clickora-original-host")
    .toLowerCase()
    .replace(/:\d+$/, "")
    .replace(/\.$/, "");
  return /^[a-z0-9.-]+$/.test(host) && host.includes(".") ? host : null;
}
