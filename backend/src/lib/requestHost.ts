import type { Request } from "express";
import { trustedEdgeOriginalHost } from "./edgeSharedSecret";

/**
 * Hostname comparável a `CustomDomain.hostname`: minúsculas, sem ponto final (FQDN),
 * e IDN convertido para punycode quando aplicável.
 */
export function normalizeHostname(hostname: string): string {
  let h = hostname.trim().toLowerCase();
  while (h.endsWith(".")) h = h.slice(0, -1);
  if (!h) return h;
  try {
    if (/[^\x00-\x7F]/.test(h) && !h.includes("xn--")) {
      return new URL(`https://${h}`).hostname.toLowerCase();
    }
  } catch {
    // ignore
  }
  return h;
}

/** Variantes apex/www para corresponder linhas na BD. */
export function hostnameLookupVariants(hostname: string): string[] {
  const h = normalizeHostname(hostname);
  if (!h) return [];
  const out = new Set<string>([h]);
  if (h.startsWith("www.")) out.add(h.slice(4));
  else out.add(`www.${h}`);
  return [...out];
}

function firstHeader(req: Request, name: string): string | undefined {
  const v = req.headers[name];
  if (typeof v === "string") return v;
  if (Array.isArray(v) && v.length) return v[0];
  return undefined;
}

/** Hosts de infra (Railway, etc.) — não são o domínio do visitante quando há proxy em cadeia. */
function isForwardedInfrastructureHost(h: string): boolean {
  return (
    h.endsWith(".railway.app") ||
    h.endsWith(".railway.dev") ||
    h.endsWith(".run.app") ||
    h.endsWith(".vercel.app") ||
    h === "localhost" ||
    h === "127.0.0.1"
  );
}

function pushHostParts(raw: string | undefined, out: string[]): void {
  if (!raw || typeof raw !== "string") return;
  for (const part of raw.split(",")) {
    const hostOnly = part.trim().split(":")[0]?.trim().toLowerCase();
    if (hostOnly) out.push(hostOnly);
  }
}

function parseForwardedHeaderForHost(raw: string | undefined, out: string[]): void {
  if (!raw || typeof raw !== "string") return;
  const re = /\bhost=([^;,\s"]+)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const hostOnly = m[1].trim().replace(/^"|"$/g, "").split(":")[0]?.trim().toLowerCase();
    if (hostOnly) out.push(hostOnly);
  }
}

/** Origin/Referer do browser — fallback quando rewrite Vercel→Railway só encaminha Host de infra. */
function pushUrlHostname(raw: string | undefined, out: string[]): void {
  if (!raw || typeof raw !== "string") return;
  try {
    const u = new URL(raw.trim());
    const hostOnly = u.hostname.split(":")[0]?.trim().toLowerCase();
    if (hostOnly) out.push(hostOnly);
  } catch {
    /* ignore */
  }
}

/**
 * Hosts do pedido que podem autorizar herança do Referer.
 * Não usa o próprio Referer: senão um Referer estrangeiro autorizava-se a si.
 */
export function hostsForLandingRefererCheck(req: Request): string[] {
  const chain: string[] = [];
  const fromEdge = trustedEdgeOriginalHost(req);
  if (fromEdge) chain.push(fromEdge);
  pushHostParts(firstHeader(req, "x-vercel-forwarded-host"), chain);
  pushHostParts(firstHeader(req, "x-forwarded-host"), chain);
  pushHostParts(firstHeader(req, "x-original-host"), chain);
  pushHostParts(firstHeader(req, "cf-connecting-host"), chain);
  parseForwardedHeaderForHost(firstHeader(req, "forwarded"), chain);
  try {
    const h = req.hostname;
    if (typeof h === "string" && h.length) {
      const hostOnly = h.split(":")[0].trim().toLowerCase();
      if (hostOnly) chain.push(hostOnly);
    }
  } catch {
    // ignore
  }
  pushHostParts(firstHeader(req, "host"), chain);

  const out: string[] = [];
  const seen = new Set<string>();
  for (const h of chain) {
    const n = normalizeHostname(h);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    if (n === "localhost" || n === "127.0.0.1" || !isForwardedInfrastructureHost(n)) out.push(n);
  }
  return out;
}

/**
 * Hostname público do visitante (minúsculas, sem porta), para corresponder a `CustomDomain.hostname`.
 *
 * Com Vercel → Railway, `Host` pode ser `*.railway.app`; por isso lemos vários forwarded headers
 * e preferimos o primeiro hostname que não seja infraestrutura.
 * `x-vercel-forwarded-host` costuma ser o domínio do visitante (antes de `x-forwarded-host`).
 * `*.vercel.app` conta como infra: o rewrite externo põe o alias do projeto à frente do domínio do assinante.
 * Se o rewrite externo não preservar o host do visitante, usamos Origin/Referer (SPA no domínio custom).
 */
export function getRequestHostname(req: Request): string | null {
  const chain: string[] = [];

  /** Worker Cloudflare for SaaS autenticado: o hop para o origin troca o Host pelo do Railway. */
  const fromEdge = trustedEdgeOriginalHost(req);
  if (fromEdge) chain.push(fromEdge);

  pushHostParts(firstHeader(req, "x-vercel-forwarded-host"), chain);
  pushHostParts(firstHeader(req, "x-forwarded-host"), chain);
  pushHostParts(firstHeader(req, "x-original-host"), chain);
  pushHostParts(firstHeader(req, "cf-connecting-host"), chain);
  parseForwardedHeaderForHost(firstHeader(req, "forwarded"), chain);
  pushUrlHostname(firstHeader(req, "origin"), chain);
  pushUrlHostname(firstHeader(req, "referer"), chain);
  /**
   * SPA no domínio custom: o rewrite Vercel→Railway por vezes só envia Host de infra.
   * O cliente envia `?visitor_host=` (hostname da janela) para slug/raiz.
   */
  const q = (req as { query?: Record<string, unknown> }).query?.visitor_host;
  if (typeof q === "string" && q.trim()) pushHostParts(q, chain);

  try {
    const h = req.hostname;
    if (typeof h === "string" && h.length) {
      const hostOnly = h.split(":")[0].trim().toLowerCase();
      if (hostOnly) chain.push(hostOnly);
    }
  } catch {
    // ignore
  }

  pushHostParts(firstHeader(req, "host"), chain);

  const seen = new Set<string>();
  const unique: string[] = [];
  for (const h of chain) {
    const n = normalizeHostname(h);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    unique.push(n);
  }

  for (const h of unique) {
    if (!isForwardedInfrastructureHost(h)) return h;
  }
  const fallback = unique[0];
  return fallback ? normalizeHostname(fallback) : null;
}
