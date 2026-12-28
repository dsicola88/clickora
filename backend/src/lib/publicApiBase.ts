import { Prisma } from "@prisma/client";
import type { Request } from "express";
import { systemPrisma } from "./prisma";
import { getRequestHostname } from "./requestHost";
import {
  isolatedServiceHostname,
  publicDomainHostname,
  rehomeDomainUrl,
  type PublicHostnameDomain,
} from "./isolatedEdgeDomains";
import { getVerifiedOwnerIdForHostname } from "./customDomainCache";
import { getPublicPresellHost } from "./publicPresellHost";

function inferHttpsForPublicHost(host: string): boolean {
  const h = host.toLowerCase().split(":")[0] ?? "";
  if (h === "localhost" || h === "127.0.0.1") return false;
  if (h.endsWith(".dclickora.com") || h === "dclickora.com") return true;
  if (h.endsWith(".up.railway.app") || h.endsWith(".railway.app")) return true;
  if (h.endsWith(".vercel.app")) return true;
  return false;
}

/** Base pública da API (com sufixo `/api`), para URLs em scripts e postbacks. */
export function publicApiBaseFromRequest(req: Request): string {
  const env = process.env.API_PUBLIC_URL?.replace(/\/$/, "");
  if (env) return env;
  const host = req.get("x-forwarded-host") || req.get("host") || `localhost:${process.env.PORT || 3001}`;
  let proto = (req.get("x-forwarded-proto") || req.protocol || "http").split(",")[0]?.trim() || "http";
  if (proto === "http" && inferHttpsForPublicHost(host)) {
    proto = "https";
  }
  return `${proto}://${host}/api`;
}

/**
 * Hostname preferido para /api/track da conta (sem fallback de request).
 * Ordem: is_default_tracking (saudável e ativo) → purpose=tracking → qualquer both/tracking verificado.
 * Só domínios que já responderam em HTTPS (`live_at`): um domínio ainda a ativar SSL partiria o pixel e o hop.
 */
export async function preferredTrackApiBaseForUser(userId: string): Promise<string | null> {
  try {
    let preferred: PublicHostnameDomain | null = null;
    try {
      preferred =
        (await systemPrisma.customDomain.findFirst({
          where: {
            userId,
            status: "verified",
            isActive: true,
            healthStatus: { not: "down" },
            liveAt: { not: null },
            isDefaultTracking: true,
            OR: [{ purpose: "tracking" }, { purpose: "both" }],
          },
          select: { hostname: true, hostingMode: true, vercelDomainRegistered: true },
        })) ??
        (await systemPrisma.customDomain.findFirst({
          where: {
            userId,
            status: "verified",
            isActive: true,
            healthStatus: { not: "down" },
            liveAt: { not: null },
            purpose: "tracking",
          },
          orderBy: [{ routingPriority: "asc" }, { createdAt: "asc" }],
          select: { hostname: true, hostingMode: true, vercelDomainRegistered: true },
        })) ??
        (await systemPrisma.customDomain.findFirst({
          where: {
            userId,
            status: "verified",
            isActive: true,
            healthStatus: { not: "down" },
            liveAt: { not: null },
            purpose: "both",
          },
          orderBy: [{ isDefault: "desc" }, { routingPriority: "asc" }, { createdAt: "asc" }],
          select: { hostname: true, hostingMode: true, vercelDomainRegistered: true },
        }));
    } catch (inner) {
      if (!(inner instanceof Prisma.PrismaClientKnownRequestError) || inner.code !== "P2022") {
        throw inner;
      }
      preferred =
        (await systemPrisma.customDomain.findFirst({
          where: {
            userId,
            status: "verified",
            isDefaultTracking: true,
            OR: [{ purpose: "tracking" }, { purpose: "both" }],
          },
          select: { hostname: true },
        })) ??
        (await systemPrisma.customDomain.findFirst({
          where: { userId, status: "verified", purpose: "tracking" },
          orderBy: { createdAt: "asc" },
          select: { hostname: true },
        })) ??
        (await systemPrisma.customDomain.findFirst({
          where: { userId, status: "verified", purpose: "both" },
          orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
          select: { hostname: true },
        }));
    }
    if (!preferred?.hostname) return null;
    return `https://${publicDomainHostname(preferred)}/api`;
  } catch {
    return null;
  }
}

/** O URL aponta para uma página num domínio verificado desta conta (ou no host técnico de presells). */
export function isAccountLanderUrl(url: string, userId: string): boolean {
  try {
    const u = new URL(url);
    if (/^\/(?:api|track)\//i.test(u.pathname)) return false;
    const host = u.hostname.toLowerCase();
    return getVerifiedOwnerIdForHostname(host) === userId || host === getPublicPresellHost();
  } catch {
    return false;
  }
}

/**
 * URL gravado no apex de um domínio isolado da própria conta passa para o hostname com certificado.
 * Só consulta a BD quando o host é um apex verificado desta conta.
 */
export async function rehomeAccountDomainUrl(userId: string, url: string): Promise<string> {
  let host: string;
  try {
    host = new URL(url.trim()).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return url;
  }
  const target = host ? isolatedServiceHostname(host) : "";
  if (!target || target === host) return url;
  if (getVerifiedOwnerIdForHostname(host) !== userId) return url;
  if (getVerifiedOwnerIdForHostname(target) !== userId) return url;
  try {
    const domains = await systemPrisma.customDomain.findMany({
      where: { userId, hostname: { in: [host, target] } },
      select: { hostname: true, status: true, hostingMode: true, vercelDomainRegistered: true },
    });
    const exact = domains.find((d) => d.hostname === host);
    if (exact) return exact.status === "verified" ? rehomeDomainUrl(url, exact) : url;
    /** A conta registou o `www.`: um URL antigo no apex também passa para esse host. */
    const variant = domains.find((d) => d.hostname === target && d.status === "verified");
    if (!variant || variant.hostingMode !== "isolated_cf" || variant.vercelDomainRegistered) return url;
    return rehomeDomainUrl(url, { ...variant, hostname: host });
  } catch {
    return url;
  }
}

/**
 * Preferência de domínio de tracking da conta (purpose tracking/both + is_default_tracking).
 * Fallback: `publicApiBaseFromRequest`.
 */
export async function trackApiBaseForUser(req: Request, userId: string): Promise<string> {
  const preferred = await preferredTrackApiBaseForUser(userId);
  return preferred ?? publicApiBaseFromRequest(req);
}

/** Domínio principal do SaaS: o edge devolve 404 em `/api/track/r|rot` (isolamento de anúncios). */
export function isPlatformMainApiBase(base: string): boolean {
  try {
    const h = new URL(base).hostname.toLowerCase();
    return h === "dclickora.com" || h === "www.dclickora.com";
  } catch {
    return false;
  }
}

/**
 * Base de `/api/track` que funciona em links públicos (rotadores, redirects).
 * Domínio da conta; senão o fallback do pedido, excepto se for o domínio principal (bloqueado no edge).
 * `null` = a conta precisa de um domínio verificado.
 */
export async function usableTrackApiBaseForUser(req: Request, userId: string): Promise<string | null> {
  const preferred = await preferredTrackApiBaseForUser(userId);
  if (preferred) return preferred;
  const fallback = publicApiBaseFromRequest(req);
  return isPlatformMainApiBase(fallback) ? null : fallback;
}

/**
 * `/api` na mesma origem onde a presell é servida. `spaUrl` pode ser absoluto (domínio técnico)
 * ou relativo (`/slug` em domínio de assinante) — nesse caso usa o host do pedido.
 */
export function sameOriginTrackApiBase(req: Request, spaUrl: string): string {
  if (/^https?:\/\//i.test(spaUrl)) return `${new URL(spaUrl).origin}/api`;
  const host = getRequestHostname(req);
  if (!host) return publicApiBaseFromRequest(req);
  const proto = /^(localhost|127\.0\.0\.1)$/i.test(host) ? "http" : "https";
  return `${proto}://${host}/api`;
}
