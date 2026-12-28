import { presellBelongsToDomain } from "../lib/customDomainRoot";
import { DomainRoutingEventType, Prisma } from "@prisma/client";
import { Request, Response } from "express";
import prisma from "../lib/prisma";
import { billingUserId } from "../lib/requestContext";
import { systemPrisma } from "../lib/prisma";
import {
  dnsTxtContainsVerification,
  normalizeHostname,
  newVerificationToken,
  validateHostnameOrThrow,
} from "../lib/customDomainDns";
import { buildPendingDnsPayload } from "../lib/customDomainDnsPayload";
import { refreshCustomDomainCache } from "../lib/customDomainCache";
import { probeCustomDomainLiveSsl } from "../lib/customDomainLiveSsl";
import { friendlyHostingError, logHostingFailure } from "../lib/customDomainHostingErrors";
import { isolatedHostingDnsHint, isolatedLanderCnameTarget } from "../lib/isolatedLanderEdge";
import {
  checkIsolatedDnsPointer,
  isolatedDnsPointerError,
} from "../lib/isolatedDomainDnsCheck";
import {
  edgeAllRoutingTargets,
  edgeEnsureDomain,
  edgeFindDomain,
  edgeGoLive,
  edgeRemoveDomain,
  edgeRoutingCnameTarget,
  edgeVerificationTxt,
  isEdgeDomainApiConfigured,
  isolatedServiceHostname,
  publicDomainHostname,
  type EdgeDomain,
  type EdgeGoLiveSummary,
} from "../lib/isolatedEdgeDomains";
import {
  vercelCnameHint,
  vercelRemoveProjectDomain,
  type VercelVerificationChallenge,
} from "../lib/vercelProjectDomains";
import {
  resolveCustomDomainSslState,
  sslStateLabelPt,
  type CustomDomainSslLive,
} from "../lib/customDomainSslState";
import { resolveCustomDomainQuotaForUser } from "../lib/customDomainLimits";
import {
  hostingCapablePurposeFilter,
  isHostingCapablePurpose,
  trackingCapablePurposeFilter,
} from "../lib/customDomainPurpose";
import {
  DomainRoutingRefusedError,
  PRIMARY_SWAP_EVENT_TYPES,
  checkHostnameClaim,
  pickReplacementPrimaryDomain,
  planPrimaryDomainSwap,
  planRollbackTarget,
  promotePrimaryDomainForUser,
  edgeGoLiveForFailingDomain,
  recordDomainRoutingEvent,
  runDomainHealthProbeAndUpdate,
  type RoutingDomainCandidate,
} from "../lib/domainRoutingService";
import { withUserRoutingLock } from "../lib/domainFailover";
import { hostnameLookupVariants } from "../lib/requestHost";
import { invalidateTrackEdgeDest } from "../lib/trackEdgeDestCache";
import { appendWorkspaceAuditLog } from "../lib/workspaceAudit";

const ROUTING_BUSY_ERROR = "Operação de domínio em curso, tente de novo.";

/** Falha do alojamento ao ligar o hostname → resposta ao subscritor sem texto cru da API. */
function edgeAttachFailure(
  hostname: string,
  action: "add" | "verify",
  failure: { error: string; limitReached: boolean },
): { status: number; error: string } {
  logHostingFailure(action, hostname, failure.error);
  if (failure.limitReached) {
    console.error(`[customDomain] LIMITE de domínios do alojamento atingido (${action}) ${hostname}`);
    return {
      status: 503,
      error:
        "Neste momento não é possível ativar mais domínios: a capacidade de domínios do alojamento está cheia. Contacte o suporte para libertar espaço.",
    };
  }
  return { status: 502, error: friendlyHostingError(failure.error, action) };
}

type EdgeDnsHints = {
  txt: { name: string; value: string } | null;
  cnameTarget: string | null;
  goLive: EdgeGoLiveSummary | null;
};

async function edgeDnsHints(domain: EdgeDomain | null): Promise<EdgeDnsHints | null> {
  if (!domain) return null;
  return {
    txt: edgeVerificationTxt(domain),
    cnameTarget: edgeRoutingCnameTarget(domain),
    goLive: await edgeGoLive(domain).catch(() => null),
  };
}

async function edgeDnsHintsForRow(row: {
  hostname: string;
  hostingMode?: string | null;
  vercelDomainRegistered?: boolean | null;
}): Promise<EdgeDnsHints | null> {
  if (row.hostingMode !== "isolated_cf" || row.vercelDomainRegistered) return null;
  if (!isEdgeDomainApiConfigured()) return null;
  return edgeDnsHints(await edgeFindDomain(row.hostname).catch(() => null));
}

/**
 * Domínio já verificado sem registo no alojamento (removido no painel ou em migração Railway → Cloudflare):
 * «Atualizar segurança» volta a criá-lo no alojamento preferido, com o mesmo TXT de posse.
 */
async function edgeDomainForGoLive(row: {
  hostname: string;
  status?: string | null;
  hostingMode?: string | null;
  vercelDomainRegistered?: boolean | null;
}): Promise<EdgeDomain | null> {
  if (row.hostingMode !== "isolated_cf" || row.vercelDomainRegistered) return null;
  if (!isEdgeDomainApiConfigured()) return null;
  const found = await edgeFindDomain(row.hostname).catch(() => null);
  if (found || row.status !== "verified") return found;
  const attached = await edgeEnsureDomain(row.hostname).catch((e: unknown) => ({
    ok: false as const,
    error: e instanceof Error ? e.message : String(e),
    limitReached: false,
  }));
  if (!attached.ok) {
    logHostingFailure("add", row.hostname, attached.error);
    return null;
  }
  return attached.domain;
}

async function mapRowsWithEdgeDns<T extends {
  hostname: string;
  hostingMode?: string | null;
  vercelDomainRegistered?: boolean | null;
}>(rows: T[]): Promise<ReturnType<typeof mapRow>[]> {
  return Promise.all(
    rows.map(async (r) => mapRow(r as unknown as Parameters<typeof mapRow>[0], null, await edgeDnsHintsForRow(r))),
  );
}

const ROUTING_EVENT_TYPES = new Set<string>(Object.values(DomainRoutingEventType));

/** Trocas manuais partilham o lock por conta do failover/recuperação automáticos; ocupado → `busy`. */
async function runWithRoutingLock<T>(
  userId: string,
  fn: () => Promise<T>,
): Promise<{ busy: true } | { busy: false; value: T }> {
  const out = await withUserRoutingLock(userId, async () => ({ value: await fn() }));
  return out ? { busy: false, value: out.value } : { busy: true };
}

function mapRow(
  d: {
    id: string;
    hostname: string;
    verificationToken: string;
    status: string;
    verifiedAt: Date | null;
    isDefault: boolean;
    purpose?: string;
    hostingMode?: string;
    isDefaultTracking?: boolean;
    rootPresellId: string | null;
    vercelDomainRegistered: boolean;
    vercelVerificationJson: Prisma.JsonValue | null;
    httpsReachableCached?: boolean | null;
    httpsReadyCheckedAt?: Date | null;
    routingRole?: string;
    healthStatus?: string;
    lastHealthCheckAt?: Date | null;
    lastHealthError?: string | null;
    lastHttpStatus?: number | null;
    consecutiveFailures?: number;
    autoRecover?: boolean;
    isActive?: boolean;
    disabledReason?: string | null;
    routingPriority?: number;
    liveAt?: Date | null;
    createdAt: Date;
    updatedAt: Date;
  },
  live?: CustomDomainSslLive | null,
  edgeDns?: Partial<EdgeDnsHints> | null,
) {
  const ssl = resolveCustomDomainSslState({
    status: d.status,
    vercelDomainRegistered: d.vercelDomainRegistered,
    live: live ?? null,
    cachedHttpsReachable: live ? undefined : d.httpsReachableCached,
    isolatedHosting: d.hostingMode === "isolated_cf",
  });
  const base: Record<string, unknown> = {
    id: d.id,
    hostname: d.hostname,
    /** Hostname com certificado para links públicos (`www.` no apex do Cloudflare for SaaS). */
    public_hostname: publicDomainHostname(d),
    verification_token: d.verificationToken,
    status: d.status,
    verified_at: d.verifiedAt?.toISOString() ?? null,
    is_default: d.isDefault,
    purpose: d.purpose ?? "both",
    hosting_mode: d.hostingMode === "isolated_cf" ? "isolated_cf" : "shared_edge",
    /** true = ainda no Vercel partilhado (legado); deve migrar para isolado. */
    hosting_legacy_vercel:
      d.hostingMode !== "isolated_cf" || d.vercelDomainRegistered === true,
    is_default_tracking: d.isDefaultTracking ?? false,
    root_presell_id: d.rootPresellId ?? null,
    vercel_domain_registered: d.vercelDomainRegistered,
    vercel_verification: (d.vercelVerificationJson as VercelVerificationChallenge[] | null) ?? null,
    ssl_state: ssl.ssl_state,
    https_ready: ssl.https_ready,
    ssl_label: sslStateLabelPt(ssl.ssl_state),
    routing_role: d.routingRole ?? (d.isDefault ? "primary" : "standby"),
    health_status: d.healthStatus ?? (d.httpsReachableCached ? "healthy" : "unknown"),
    last_health_check_at: d.lastHealthCheckAt?.toISOString() ?? null,
    last_health_error: d.lastHealthError ?? null,
    last_http_status: d.lastHttpStatus ?? null,
    consecutive_failures: d.consecutiveFailures ?? 0,
    auto_recover: d.autoRecover ?? true,
    is_active: d.isActive ?? true,
    disabled_reason: d.disabledReason ?? null,
    routing_priority: d.routingPriority ?? 100,
    live_at: d.liveAt?.toISOString() ?? null,
    /** Verificado mas ainda nunca online: falhas de sondagem são ativação, não queda. */
    activating: d.status === "verified" && !d.liveAt && !ssl.https_ready,
    created_at: d.createdAt.toISOString(),
    updated_at: d.updatedAt.toISOString(),
  };
  const isolated = d.hostingMode === "isolated_cf";
  const goLive = isolated ? edgeDns?.goLive ?? null : null;
  if (goLive) {
    base.edge_go_live = goLive;
    base.railway_go_live = goLive;
    if (!ssl.https_ready && goLive.message) base.ssl_detail = goLive.message;
  }
  /** Pendente, ou verificado ainda sem HTTPS: o afiliado precisa do CNAME único + os dois TXT. */
  const showIsolatedSetupDns =
    isolated && (d.status === "pending" || (d.status === "verified" && !ssl.https_ready));
  if (d.status === "pending" || showIsolatedSetupDns) {
    const vj = (d.vercelVerificationJson as VercelVerificationChallenge[] | null) ?? [];
    base.pending_dns = buildPendingDnsPayload(d.hostname, d.verificationToken, {
      vercel: !isolated && d.vercelDomainRegistered,
      vercelVerification: isolated ? [] : vj,
      vercelVerifiedImmediately: false,
      isolated,
      edgeTxt: isolated ? edgeDns?.txt ?? null : null,
      edgeCnameTarget: isolated ? edgeDns?.cnameTarget ?? null : null,
    });
  }
  /** Verificado: CNAME/A de referência. Enquanto HTTPS não está pronto, `pending_dns` mantém também os TXT. */
  if (d.status === "verified" && isolated) {
    const hint = isolatedHostingDnsHint(d.hostname);
    const unique = (edgeDns?.cnameTarget || "").trim();
    base.hosting_dns_hint = unique
      ? {
          host: hint.host,
          target: unique,
          note:
          hint.host === "www" && !d.hostname.trim().toLowerCase().startsWith("www.")
            ? `URL com SSL: https://www.${d.hostname}. CNAME www → ${unique}. Redireccione o domínio raiz para https://www.${d.hostname}.`
            : `Hosting isolado: ${hint.host === "@" ? "ALIAS" : "CNAME"} «${hint.host}» → ${unique}. Não use o A da Vercel 216.198.79.1.`,
        }
      : hint;
  } else if (d.status === "verified" && d.vercelDomainRegistered && d.hostingMode !== "isolated_cf") {
    // Legado Vercel: a UI esconde este hint até migrar; mantém payload só para compat.
    base.hosting_dns_hint = vercelCnameHint(d.hostname);
  }
  return base;
}

async function liveSslForDomain(row: {
  status: string;
  hostname: string;
  vercelDomainRegistered: boolean;
  hostingMode?: string | null;
}): Promise<CustomDomainSslLive | null> {
  return probeCustomDomainLiveSsl(row);
}

async function persistSslProbeCache(
  domainId: string,
  live: CustomDomainSslLive | null,
): Promise<void> {
  if (!live || typeof live.httpsReachable !== "boolean") return;
  const now = new Date();
  await systemPrisma.customDomain.update({
    where: { id: domainId },
    data: {
      httpsReachableCached: live.httpsReachable,
      httpsReadyCheckedAt: now,
    },
  });
  if (live.httpsReachable) {
    await systemPrisma.customDomain.updateMany({
      where: { id: domainId, liveAt: null },
      data: { liveAt: now },
    });
  }
}

/**
 * Garante no máximo um `is_default` lander (nunca purpose=tracking). O substituto tem de estar verificado,
 * ativo e não `down` (saudável primeiro); sem candidato a conta fica sem padrão até um domínio ser verificado.
 */
async function ensureDefaultDomainForUser(
  userId: string,
  opts: { previousDomainId?: string | null; actorUserId?: string | null } = {},
): Promise<void> {
  await systemPrisma.customDomain.updateMany({
    where: { userId, purpose: "tracking", isDefault: true },
    data: { isDefault: false },
  });
  const hasDefault = await systemPrisma.customDomain.findFirst({
    where: { userId, isDefault: true, ...hostingCapablePurposeFilter },
  });
  if (hasDefault) return;
  const candidates = await systemPrisma.customDomain.findMany({
    where: { userId, status: "verified", isActive: true, ...hostingCapablePurposeFilter },
    orderBy: { createdAt: "asc" },
  });
  const next = pickReplacementPrimaryDomain(candidates as unknown as RoutingDomainCandidate[]);
  if (!next) return;
  await systemPrisma.$transaction([
    systemPrisma.customDomain.updateMany({ where: { userId }, data: { isDefault: false } }),
    systemPrisma.customDomain.update({
      where: { id: next.id },
      data: { isDefault: true, routingRole: "primary" },
    }),
  ]);
  await recordDomainRoutingEvent({
    userId,
    eventType: "role_changed",
    scope: "domain",
    customDomainId: next.id,
    previousDomainId: opts.previousDomainId ?? null,
    targetDomainId: next.id,
    actorUserId: opts.actorUserId ?? null,
    reason: `Domínio ${next.hostname} passou a principal (padrão) porque o anterior deixou de estar disponível.`,
    metadata: { auto_default_replacement: true, health_status: next.healthStatus },
  });
}

/** Garante um `is_default_tracking` quando ainda há domínios tracking/both. */
async function ensureDefaultTrackingForUser(userId: string): Promise<void> {
  await systemPrisma.customDomain.updateMany({
    where: { userId, purpose: "hosting", isDefaultTracking: true },
    data: { isDefaultTracking: false },
  });
  const hasDefault = await systemPrisma.customDomain.findFirst({
    where: { userId, isDefaultTracking: true, ...trackingCapablePurposeFilter },
  });
  if (hasDefault) return;
  const first =
    (await systemPrisma.customDomain.findFirst({
      where: { userId, status: "verified", purpose: "tracking" },
      orderBy: { createdAt: "asc" },
    })) ??
    (await systemPrisma.customDomain.findFirst({
      where: { userId, status: "verified", purpose: "both" },
      orderBy: { createdAt: "asc" },
    })) ??
    (await systemPrisma.customDomain.findFirst({
      where: { userId, ...trackingCapablePurposeFilter },
      orderBy: { createdAt: "asc" },
    }));
  if (!first) return;
  await systemPrisma.customDomain.updateMany({ where: { userId }, data: { isDefaultTracking: false } });
  await systemPrisma.customDomain.update({
    where: { id: first.id },
    data: { isDefaultTracking: true },
  });
}

export const customDomainController = {
  async list(req: Request, res: Response) {
    const userId = billingUserId(req);
    const rows = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    // Lista sem probe live (rápido); ssl_state sintético. Use GET …/go-live para HTTPS pronto.
    return res.json(await mapRowsWithEdgeDns(rows));
  },

  /**
   * Go-live / SSL: consulta Vercel + probe HTTPS.
   * A UI deve fazer poll enquanto `ssl_state === ssl_provisioning`.
   */
  async goLive(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id?.trim();
    if (!id) return res.status(400).json({ error: "id em falta" });
    const row = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!row) return res.status(404).json({ error: "Domínio não encontrado" });
    const edgeDomain = await edgeDomainForGoLive(row);
    const live = await liveSslForDomain(row);
    await persistSslProbeCache(row.id, live);
    if (live && live.httpsReachable === false && row.hostingMode === "isolated_cf") {
      await edgeGoLiveForFailingDomain(row.hostname);
    }
    const persisted =
      (await prisma.customDomain.findFirst({ where: { id: row.id, userId } })) ?? row;
    return res.json(mapRow(persisted, live, await edgeDnsHints(edgeDomain)));
  },

  async quota(req: Request, res: Response) {
    const userId = billingUserId(req);
    const q = await resolveCustomDomainQuotaForUser(userId);
    return res.json({
      max_custom_domains: q.maxCustomDomains,
      used: q.used,
      can_add: q.canAdd,
    });
  },

  async create(req: Request, res: Response) {
    const userId = billingUserId(req);
    const hostnameRaw = typeof req.body?.hostname === "string" ? req.body.hostname : "";
    const purposeRaw = typeof req.body?.purpose === "string" ? req.body.purpose.trim() : "both";
    if (purposeRaw !== "hosting" && purposeRaw !== "tracking" && purposeRaw !== "both") {
      return res.status(400).json({ error: "purpose inválido (hosting | tracking | both)." });
    }
    const purpose = purposeRaw;
    /**
     * Hosting Vercel partilhado descontinuado (fingerprint Ads / Site comprometido).
     * Todos os domínios novos usam isolado (Cloudflare for SaaS ou Railway), inclusive tracking-only.
     */
    const hostingMode = "isolated_cf" as const;
    let hostname: string;
    try {
      hostname = normalizeHostname(hostnameRaw);
      validateHostnameOrThrow(hostname);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Hostname inválido.";
      return res.status(400).json({ error: msg });
    }

    const existing = await systemPrisma.customDomain.findMany({
      where: { hostname: { in: hostnameLookupVariants(hostname) } },
      select: { hostname: true, userId: true },
    });
    const claim = checkHostnameClaim({ hostname, userId, existing });
    if (!claim.ok && claim.reason === "taken_other") {
      return res.status(409).json({ error: "Este domínio já está associado a outra conta." });
    }
    if (!claim.ok && claim.reason === "variant_other") {
      return res.status(409).json({
        error: `A variante ${claim.conflictHostname} deste domínio já está associada a outra conta.`,
      });
    }
    if (!claim.ok) {
      return res.status(409).json({
        error:
          "Este hostname já está na sua lista (veja abaixo). Para voltar a tentar a verificação, use «Verificar agora» no cartão desse domínio. Só pode remover e adicionar de novo se quiser recomeçar o DNS.",
      });
    }

    if (process.env.NODE_ENV === "production" && !isEdgeDomainApiConfigured()) {
      return res.status(503).json({
        error:
          "O servidor ainda não consegue registar domínios no alojamento isolado. Contacte o suporte — o domínio não fica no hosting isolado sem isto.",
      });
    }

    const quota = await resolveCustomDomainQuotaForUser(userId);
    if (!quota.canAdd) {
      const max = quota.maxCustomDomains;
      if (max === 0) {
        return res.status(403).json({
          error:
            "O seu plano não inclui domínio próprio.",
        });
      }
      return res.status(403).json({
        error: `Limite de domínios atingido (${max}). Remova um domínio abaixo antes de adicionar outro.`,
      });
    }

    const count = await prisma.customDomain.count({ where: { userId } });
    const token = newVerificationToken();
    const isFirst = count === 0;

    const trackingCount = await prisma.customDomain.count({
      where: { userId, ...trackingCapablePurposeFilter, isDefaultTracking: true },
    });
    const hostingDefaultExists = await prisma.customDomain.findFirst({
      where: { userId, isDefault: true, ...hostingCapablePurposeFilter },
      select: { id: true },
    });

    // Alojamento primeiro: se recusar (limite do plano, hostname noutra conta), não fica linha pendente órfã.
    let edgeDns: EdgeDnsHints | null = null;
    let edgeCreatedHere = false;
    if (isEdgeDomainApiConfigured()) {
      const attached = await edgeEnsureDomain(hostname);
      if (!attached.ok) {
        const failure = edgeAttachFailure(hostname, "add", attached);
        if (process.env.NODE_ENV === "production") {
          return res.status(failure.status).json({ error: failure.error });
        }
      } else {
        edgeDns = await edgeDnsHints(attached.domain);
        edgeCreatedHere = attached.created;
      }
    }

    let row;
    try {
      row = await prisma.customDomain.create({
        data: {
          userId,
          hostname,
          verificationToken: token,
          // Nunca "verified" no create: falta sempre a prova de posse (TXT).
          status: "pending",
          verifiedAt: null,
          isDefault: purpose !== "tracking" && !hostingDefaultExists,
          purpose,
          hostingMode,
          isDefaultTracking:
            (purpose === "tracking" || purpose === "both") && trackingCount === 0,
          vercelDomainRegistered: false,
          vercelVerificationJson: Prisma.JsonNull,
        },
      });
    } catch (e) {
      if (edgeCreatedHere) await edgeRemoveDomain(hostname).catch(() => null);
      throw e;
    }

    if (isFirst) {
      await ensureDefaultDomainForUser(userId);
    }

    await refreshCustomDomainCache();

    return res.status(201).json(mapRow(row, null, edgeDns));
  },

  async verify(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id;
    if (!id) return res.status(400).json({ error: "ID em falta." });

    const row = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!row) return res.status(404).json({ error: "Domínio não encontrado." });
    if (row.status === "verified") {
      let edgeDns: EdgeDnsHints | null = null;
      if (row.hostingMode === "isolated_cf" && !row.vercelDomainRegistered && isEdgeDomainApiConfigured()) {
        const attached = await edgeEnsureDomain(row.hostname);
        if (attached.ok) edgeDns = await edgeDnsHints(attached.domain);
      }
      await refreshCustomDomainCache();
      const live = await liveSslForDomain(row);
      await persistSslProbeCache(row.id, live);
      const persisted =
        (await prisma.customDomain.findFirst({ where: { id: row.id, userId } })) ?? row;
      return res.json({ verified: true, ...mapRow(persisted, live, edgeDns) });
    }

    if (row.hostingMode !== "isolated_cf" || row.vercelDomainRegistered) {
      return res.status(400).json({
        error:
          "Este domínio ainda está no hosting Vercel partilhado. Use «Migrar para isolado» e depois actualize o DNS para o alvo indicado.",
      });
    }

    const vercelChallenges = (row.vercelVerificationJson as VercelVerificationChallenge[] | null) ?? [];
    const isolated = true;
    let edgeDomain: EdgeDomain | null = null;
    if (isEdgeDomainApiConfigured()) {
      const attached = await edgeEnsureDomain(row.hostname);
      if (!attached.ok) {
        const failure = edgeAttachFailure(row.hostname, "verify", attached);
        return res.status(failure.status).json({ error: failure.error });
      }
      edgeDomain = attached.domain;
    }
    const edgeDns = await edgeDnsHints(edgeDomain);
    const dnsPayload = buildPendingDnsPayload(row.hostname, row.verificationToken, {
      vercel: false,
      vercelVerification: vercelChallenges,
      vercelVerifiedImmediately: false,
      isolated,
      edgeTxt: edgeDns?.txt ?? null,
      edgeCnameTarget: edgeDns?.cnameTarget ?? null,
    });

    // Prova de posse obrigatória em qualquer modo: o TXT `_dclickora-verify` tem de estar no DNS.
    const dnsResult = await dnsTxtContainsVerification(row.hostname, row.verificationToken);
    if (dnsResult === "timeout" || dnsResult === "resolver_error") {
      return res.status(503).json({
        error:
          dnsResult === "resolver_error"
            ? "Não foi possível consultar o DNS agora (falha temporária do resolver). Tente «Verificar» de novo em instantes."
            : "A consulta DNS demorou demasiado (timeout do servidor). Tente «Verificar» de novo dentro de alguns segundos.",
        dns: dnsPayload,
      });
    }
    if (dnsResult !== "match") {
      return res.status(400).json({
        error:
          "Falta o registo TXT de posse (_dclickora-verify). Adicione-o no DNS do domínio, aguarde a propagação e clique em Verificar.",
        dns: dnsPayload,
      });
    }

    const extraTargets = await edgeAllRoutingTargets(row.hostname).catch(() => [] as string[]);
    const pointer = await checkIsolatedDnsPointer(
      isolatedServiceHostname(row.hostname),
      undefined,
      isolatedLanderCnameTarget(),
      extraTargets,
    );
    if (!pointer.ok && pointer.reason === "vercel") {
      return res.status(400).json({
        error: isolatedDnsPointerError(pointer.reason),
        dns: dnsPayload,
      });
    }

    if (isEdgeDomainApiConfigured()) {
      const liveEdge = await edgeFindDomain(row.hostname);
      if (!liveEdge?.verified) {
        if (!pointer.ok) {
          return res.status(pointer.reason === "timeout" ? 503 : 400).json({
            error: isolatedDnsPointerError(pointer.reason),
            dns: dnsPayload,
          });
        }
        const pendingDetail = liveEdge ? (await edgeGoLive(liveEdge).catch(() => null))?.message ?? null : null;
        return res.status(400).json({
          error:
            pendingDetail ??
            "O alojamento ainda não validou o domínio. Confirme o CNAME e os TXT indicados, aguarde a propagação e tente de novo.",
          dns: dnsPayload,
        });
      }
    } else if (process.env.NODE_ENV === "production") {
      return res.status(503).json({
        error:
          "O servidor ainda não consegue registar domínios no alojamento isolado. Contacte o suporte — o domínio não fica verificado sem SSL isolado.",
        dns: dnsPayload,
      });
    } else if (!pointer.ok) {
      return res.status(pointer.reason === "timeout" ? 503 : 400).json({
        error: isolatedDnsPointerError(pointer.reason),
        dns: dnsPayload,
      });
    }

    // `prisma.customDomain.update` com where `{ id }` rebenta no tenant client (WhereUniqueInput vs AND+userId).
    let out = await systemPrisma.customDomain.update({
      where: { id: row.id },
      data: {
        status: "verified",
        verifiedAt: new Date(),
        vercelVerificationJson: Prisma.JsonNull,
        ...(row.isDefault ? { routingRole: "primary" as const } : {}),
      },
    });

    await ensureDefaultDomainForUser(userId);
    await ensureDefaultTrackingForUser(userId);
    out =
      (await prisma.customDomain.findFirst({ where: { id: out.id, userId } })) ?? out;

    await refreshCustomDomainCache();
    const live = await liveSslForDomain(out);
    await persistSslProbeCache(out.id, live);
    const persisted =
      (await prisma.customDomain.findFirst({ where: { id: out.id, userId } })) ?? out;
    return res.json({ verified: true, ...mapRow(persisted, live) });
  },

  async setDefault(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id;
    const row = await prisma.customDomain.findFirst({ where: { id, userId, status: "verified" } });
    if (!row) return res.status(404).json({ error: "Domínio verificado não encontrado." });
    if (!isHostingCapablePurpose(row.purpose)) {
      return res.status(400).json({
        error: "Domínio só de tracking não pode ser o padrão da lander. Use purpose hosting ou both.",
      });
    }
    const locked = await runWithRoutingLock(userId, async (): Promise<string | null> => {
      const fresh = await systemPrisma.customDomain.findFirst({ where: { id: row.id, userId, status: "verified" } });
      if (!fresh) return "Domínio verificado não encontrado.";
      if (!fresh.isDefault) {
        const gate = planPrimaryDomainSwap({
          currentPrimary: null,
          target: fresh as unknown as RoutingDomainCandidate,
          scope: "hosting",
        });
        if (!gate.ok) return gate.error;
      }
      const previousDefault = await systemPrisma.customDomain.findFirst({
        where: { userId, isDefault: true, purpose: { not: "tracking" } },
        select: { id: true },
      });

      await systemPrisma.$transaction([
        systemPrisma.customDomain.updateMany({ where: { userId }, data: { isDefault: false } }),
        systemPrisma.customDomain.updateMany({
          where: { userId, routingRole: "primary", purpose: { not: "tracking" } },
          data: { routingRole: "backup", routingPriority: 50 },
        }),
        systemPrisma.customDomain.update({
          where: { id: fresh.id },
          data: { isDefault: true, routingRole: "primary", routingPriority: 10 },
        }),
      ]);
      await refreshCustomDomainCache();
      const swapped = previousDefault && previousDefault.id !== fresh.id;
      await recordDomainRoutingEvent({
        userId,
        eventType: swapped ? "manual_swap" : "role_changed",
        scope: "domain",
        customDomainId: fresh.id,
        previousDomainId: swapped ? previousDefault.id : null,
        targetDomainId: fresh.id,
        actorUserId: req.user?.userId ?? userId,
        reason: `Domínio ${fresh.hostname} definido como primário (padrão).`,
      });
      return null;
    });
    if (locked.busy) return res.status(409).json({ error: ROUTING_BUSY_ERROR });
    if (locked.value) return res.status(409).json({ error: locked.value });

    const list = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    return res.json(await mapRowsWithEdgeDns(list));
  },

  async remove(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id;
    const existing = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!existing) return res.status(404).json({ error: "Domínio não encontrado." });

    if (existing.vercelDomainRegistered) {
      const rm = await vercelRemoveProjectDomain(existing.hostname);
      if (!rm.ok) {
        logHostingFailure("remove", existing.hostname, rm.error);
        return res.status(502).json({ error: friendlyHostingError(rm.error, "remove") });
      }
    }
    const rmEdge = await edgeRemoveDomain(existing.hostname);
    if (!rmEdge.ok) {
      logHostingFailure("remove", existing.hostname, rmEdge.error);
      return res.status(502).json({ error: friendlyHostingError(rmEdge.error, "remove") });
    }

    await systemPrisma.customDomain.delete({ where: { id: existing.id } });
    await ensureDefaultDomainForUser(userId, { actorUserId: req.user?.userId ?? userId });
    await ensureDefaultTrackingForUser(userId);
    await refreshCustomDomainCache();

    const list = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    return res.json({ ok: true, domains: await mapRowsWithEdgeDns(list) });
  },

  /**
   * Migra domínio legado (Vercel / shared_edge) → isolado (Cloudflare for SaaS ou Railway).
   * O modo Vercel partilhado deixou de ser oferecido (Ads «Site comprometido»).
   */
  async setHostingMode(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id;
    const modeRaw = typeof req.body?.hosting_mode === "string" ? req.body.hosting_mode.trim() : "";
    if (modeRaw === "shared_edge") {
      return res.status(400).json({
        error:
          "O hosting Vercel partilhado foi descontinuado. Use só o modo isolado e actualize o DNS.",
      });
    }
    if (modeRaw !== "isolated_cf") {
      return res.status(400).json({ error: "hosting_mode inválido (isolated_cf)." });
    }
    const domain = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!domain) return res.status(404).json({ error: "Domínio não encontrado." });
    if (domain.hostingMode === "isolated_cf" && !domain.vercelDomainRegistered) {
      return res.json(mapRow(domain, null, await edgeDnsHintsForRow(domain)));
    }

    if (domain.vercelDomainRegistered) {
      const rm = await vercelRemoveProjectDomain(domain.hostname);
      if (!rm.ok) {
        logHostingFailure("remove", domain.hostname, rm.error);
        return res.status(502).json({ error: friendlyHostingError(rm.error, "remove") });
      }
    }

    let edgeDns: EdgeDnsHints | null = null;
    if (isEdgeDomainApiConfigured()) {
      const attached = await edgeEnsureDomain(domain.hostname);
      if (!attached.ok) {
        const failure = edgeAttachFailure(domain.hostname, "add", attached);
        return res.status(failure.status).json({ error: failure.error });
      }
      edgeDns = await edgeDnsHints(attached.domain);
    } else if (process.env.NODE_ENV === "production") {
      return res.status(503).json({
        error:
          "Não foi possível migrar: o alojamento isolado não está configurado no servidor. O domínio não volta para a Vercel.",
      });
    }

    const updated = await systemPrisma.customDomain.update({
      where: { id: domain.id },
      data: {
        hostingMode: "isolated_cf",
        vercelDomainRegistered: false,
        vercelVerificationJson: Prisma.JsonNull,
        status: "pending",
        verifiedAt: null,
        httpsReachableCached: null,
        httpsReadyCheckedAt: null,
      },
    });
    await refreshCustomDomainCache();
    return res.json(mapRow(updated, null, edgeDns));
  },

  async setPurpose(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id;
    const purposeRaw = typeof req.body?.purpose === "string" ? req.body.purpose.trim() : "";
    if (purposeRaw !== "hosting" && purposeRaw !== "tracking" && purposeRaw !== "both") {
      return res.status(400).json({ error: "purpose inválido (hosting | tracking | both)." });
    }
    const domain = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!domain) return res.status(404).json({ error: "Domínio não encontrado." });

    const data: { purpose: "hosting" | "tracking" | "both"; isDefaultTracking?: boolean; isDefault?: boolean } = {
      purpose: purposeRaw,
    };
    if (purposeRaw === "tracking") {
      data.isDefault = false;
    }
    if (purposeRaw === "hosting") {
      data.isDefaultTracking = false;
    }

    await systemPrisma.customDomain.update({
      where: { id: domain.id },
      data: purposeRaw === "tracking" ? { ...data, rootPresellId: null } : data,
    });
    if (purposeRaw === "tracking") {
      /** Domínio só-tracking deixa de ser lander: limpa ligações de páginas e bindings multi-domínio. */
      const bound = await systemPrisma.presellDomainBinding.findMany({
        where: { userId, customDomainId: domain.id },
        select: { presellId: true, role: true, isActive: true },
      });
      const orphanedPresellIds = bound.filter((b) => b.role === "primary" && b.isActive).map((b) => b.presellId);
      await systemPrisma.$transaction([
        systemPrisma.presellPage.updateMany({
          where: { userId, customDomainId: domain.id },
          data: { customDomainId: null },
        }),
        systemPrisma.presellDomainBinding.deleteMany({ where: { userId, customDomainId: domain.id } }),
        // Sem primário a presell seguiria um backup como «failover»: volta ao padrão da conta (modo legado).
        // Apagar (não desactivar): binding inactivo bloquearia a presell nesse host e partiria Final URLs.
        systemPrisma.presellDomainBinding.deleteMany({ where: { userId, presellId: { in: orphanedPresellIds } } }),
      ]);
      for (const presellId of new Set(bound.map((b) => b.presellId))) void invalidateTrackEdgeDest(presellId);
      await ensureDefaultDomainForUser(userId, {
        previousDomainId: domain.isDefault ? domain.id : null,
        actorUserId: req.user?.userId ?? userId,
      });
    }
    if (purposeRaw === "hosting" || purposeRaw === "tracking" || purposeRaw === "both") {
      await ensureDefaultTrackingForUser(userId);
    }
    await refreshCustomDomainCache();
    const list = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    return res.json(await mapRowsWithEdgeDns(list));
  },

  async setDefaultTracking(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id;
    const row = await prisma.customDomain.findFirst({
      where: {
        id,
        userId,
        status: "verified",
        ...trackingCapablePurposeFilter,
      },
    });
    if (!row) {
      return res.status(404).json({
        error: "Domínio verificado com finalidade tracking/both não encontrado.",
      });
    }

    await systemPrisma.$transaction([
      systemPrisma.customDomain.updateMany({ where: { userId }, data: { isDefaultTracking: false } }),
      systemPrisma.customDomain.update({ where: { id: row.id }, data: { isDefaultTracking: true } }),
    ]);
    await refreshCustomDomainCache();

    const list = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    return res.json(await mapRowsWithEdgeDns(list));
  },

  async setRootPresell(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id;
    const raw = req.body?.presell_id;
    const presellId =
      raw === null || raw === undefined || raw === "" ? null : String(raw).trim() || null;

    const domain = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!domain) return res.status(404).json({ error: "Domínio não encontrado." });
    if (domain.status !== "verified") {
      return res.status(400).json({ error: "Só é possível após o domínio estar verificado." });
    }
    if (domain.purpose === "tracking") {
      return res.status(400).json({
        error: "Domínio só de tracking não abre presell na raiz — use purpose hosting ou both.",
      });
    }

    if (presellId === null) {
      await systemPrisma.customDomain.update({
        where: { id: domain.id },
        data: { rootPresellId: null },
      });
      await refreshCustomDomainCache();
      const list = await prisma.customDomain.findMany({
        where: { userId },
        orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
      });
      return res.json(await mapRowsWithEdgeDns(list));
    }

    const page = await prisma.presellPage.findFirst({
      where: { id: presellId, userId },
      select: { id: true, userId: true, customDomainId: true },
    });
    if (!page || !presellBelongsToDomain(page, domain)) {
      return res.status(400).json({
        error: "Presell não encontrada ou não está associada a este domínio (Domínio nos links públicos).",
      });
    }

    await systemPrisma.customDomain.update({
      where: { id: domain.id },
      data: { rootPresellId: page.id },
    });
    await refreshCustomDomainCache();

    const list = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    return res.json(await mapRowsWithEdgeDns(list));
  },

  /** Sondagem de saúde SSL/HTTP sob demanda (atualiza health_status + DomainRoutingEvent). */
  async healthCheck(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id?.trim();
    if (!id) return res.status(400).json({ error: "id em falta" });
    try {
      const check = await runDomainHealthProbeAndUpdate({
        domainId: id,
        userId,
        actorUserId: req.user?.userId ?? userId,
      });
      const updated = await prisma.customDomain.findFirst({ where: { id, userId } });
      if (!updated) return res.status(404).json({ error: "Domínio não encontrado." });
      return res.json({ check, domain: mapRow(updated, null, await edgeDnsHintsForRow(updated)) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Falha na sondagem.";
      return res.status(msg.includes("não encontrado") ? 404 : 400).json({ error: msg });
    }
  },

  /** Ativa ou desativa temporariamente um domínio sem perder DNS/Vercel. */
  async setActive(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id?.trim();
    const isActive = typeof req.body?.is_active === "boolean" ? req.body.is_active : undefined;
    if (isActive === undefined) {
      return res.status(400).json({ error: "Campo is_active (boolean) é obrigatório." });
    }
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim().slice(0, 240) : null;
    const row = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!row) return res.status(404).json({ error: "Domínio não encontrado." });

    await systemPrisma.customDomain.update({
      where: { id: row.id },
      data: {
        isActive,
        disabledReason: isActive ? null : reason || "Desativado manualmente pelo operador.",
      },
    });
    await refreshCustomDomainCache();
    await recordDomainRoutingEvent({
      userId,
      eventType: isActive ? "domain_enabled" : "domain_disabled",
      scope: "domain",
      customDomainId: row.id,
      actorUserId: req.user?.userId ?? userId,
      reason: isActive
        ? `Domínio ${row.hostname} reativado.`
        : reason || `Domínio ${row.hostname} desativado manualmente.`,
    });
    if (req.user?.workspaceId) {
      await appendWorkspaceAuditLog({
        workspaceId: req.user.workspaceId,
        actorUserId: req.user.userId,
        action: isActive ? "custom_domain.enable" : "custom_domain.disable",
        resourceType: "custom_domain",
        resourceId: row.id,
        metadata: { hostname: row.hostname, reason },
      });
    }

    const list = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    return res.json(await mapRowsWithEdgeDns(list));
  },

  /** Atualiza papel de roteamento (primary/backup/standby), prioridade e auto_recover. */
  async setRouting(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id?.trim();
    const row = await prisma.customDomain.findFirst({ where: { id, userId } });
    if (!row) return res.status(404).json({ error: "Domínio não encontrado." });

    const roleRaw = typeof req.body?.routing_role === "string" ? req.body.routing_role.trim() : undefined;
    if (roleRaw !== undefined && roleRaw !== "primary" && roleRaw !== "backup" && roleRaw !== "standby") {
      return res.status(400).json({ error: "routing_role inválido (primary | backup | standby)." });
    }
    const autoRecover = typeof req.body?.auto_recover === "boolean" ? req.body.auto_recover : undefined;
    const priority =
      typeof req.body?.routing_priority === "number" && Number.isInteger(req.body.routing_priority)
        ? Math.max(1, Math.min(10_000, req.body.routing_priority))
        : undefined;

    if (roleRaw === "primary" && (row.status !== "verified" || !isHostingCapablePurpose(row.purpose))) {
      return res.status(400).json({ error: "Só um domínio verificado de hosting pode ser primário." });
    }

    const locked = await runWithRoutingLock(userId, async (): Promise<{ status: number; error: string } | null> => {
      const fresh = await systemPrisma.customDomain.findFirst({ where: { id: row.id, userId } });
      if (!fresh) return { status: 404, error: "Domínio não encontrado." };
      if ((roleRaw === "backup" || roleRaw === "standby") && fresh.isDefault && fresh.purpose !== "tracking") {
        return {
          status: 409,
          error: "Este domínio é o principal da conta. Promova primeiro outro domínio a primário antes de o passar a backup/standby.",
        };
      }
      if (roleRaw === "primary" && !fresh.isDefault) {
        try {
          await promotePrimaryDomainForUser({
            userId,
            targetDomainId: fresh.id,
            actorUserId: req.user?.userId ?? userId,
            workspaceId: req.user?.workspaceId,
            reason: `Papel de ${fresh.hostname} alterado para primário.`,
          });
        } catch (err) {
          return {
            status: err instanceof DomainRoutingRefusedError ? 409 : 400,
            error: err instanceof Error ? err.message : "Não foi possível promover o domínio.",
          };
        }
      }

      if (roleRaw !== undefined || autoRecover !== undefined || priority !== undefined) {
        await systemPrisma.customDomain.update({
          where: { id: fresh.id },
          data: {
            ...(roleRaw !== undefined ? { routingRole: roleRaw } : {}),
            ...(autoRecover !== undefined ? { autoRecover } : {}),
            ...(priority !== undefined ? { routingPriority: priority } : {}),
          },
        });
        await recordDomainRoutingEvent({
          userId,
          eventType: "role_changed",
          scope: "domain",
          customDomainId: fresh.id,
          actorUserId: req.user?.userId ?? userId,
          reason: `Configuração de roteamento atualizada (${roleRaw ?? fresh.routingRole}).`,
        });
      }
      return null;
    });
    if (locked.busy) return res.status(409).json({ error: ROUTING_BUSY_ERROR });
    if (locked.value) return res.status(locked.value.status).json({ error: locked.value.error });

    const list = await prisma.customDomain.findMany({
      where: { userId },
      orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
    });
    return res.json(await mapRowsWithEdgeDns(list));
  },

  /** Promove domínio backup/standby verificado a primário da conta com registo para rollback. */
  async promotePrimary(req: Request, res: Response) {
    const userId = billingUserId(req);
    const id = req.params.id?.trim();
    if (!id) return res.status(400).json({ error: "id em falta" });
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : null;
    try {
      const locked = await runWithRoutingLock(userId, () =>
        promotePrimaryDomainForUser({
          userId,
          targetDomainId: id,
          actorUserId: req.user?.userId ?? userId,
          workspaceId: req.user?.workspaceId,
          reason,
        }),
      );
      if (locked.busy) return res.status(409).json({ error: ROUTING_BUSY_ERROR });
      const list = await prisma.customDomain.findMany({
        where: { userId },
        orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
      });
      return res.json({ ok: true, ...locked.value, domains: await mapRowsWithEdgeDns(list) });
    } catch (err) {
      return res.status(err instanceof DomainRoutingRefusedError ? 409 : 400).json({
        error: err instanceof Error ? err.message : "Não foi possível trocar o domínio principal.",
      });
    }
  },

  /** Reverte o domínio primário da conta para o domínio anterior registado em DomainRoutingEvent. */
  async rollbackPrimary(req: Request, res: Response) {
    const userId = billingUserId(req);
    try {
      const locked = await runWithRoutingLock(userId, async () => {
        const [domains, events] = await Promise.all([
          systemPrisma.customDomain.findMany({ where: { userId } }),
          systemPrisma.domainRoutingEvent.findMany({
            /** Só trocas: eventos de sonda durante uma falha empurravam a última troca para fora da janela. */
            where: { userId, scope: "domain", eventType: { in: [...PRIMARY_SWAP_EVENT_TYPES] } },
            orderBy: { createdAt: "desc" },
            take: 30,
          }),
        ]);
        const currentPrimary =
          domains.find((d) => d.isDefault && d.purpose !== "tracking") ??
          domains.find((d) => d.routingRole === "primary" && d.purpose !== "tracking") ??
          null;

        const plan = planRollbackTarget({
          currentPrimaryId: currentPrimary?.id ?? null,
          events,
          domains: domains as unknown as RoutingDomainCandidate[],
        });
        if (!plan.ok) throw new DomainRoutingRefusedError(plan.error);

        return promotePrimaryDomainForUser({
          userId,
          targetDomainId: plan.targetDomainId,
          actorUserId: req.user?.userId ?? userId,
          workspaceId: req.user?.workspaceId,
          reason: typeof req.body?.reason === "string" ? req.body.reason.trim() : undefined,
          isRollback: true,
        });
      });
      if (locked.busy) return res.status(409).json({ error: ROUTING_BUSY_ERROR });
      const list = await prisma.customDomain.findMany({
        where: { userId },
        orderBy: [{ isDefault: "desc" }, { hostname: "asc" }],
      });
      return res.json({ ok: true, ...locked.value, domains: await mapRowsWithEdgeDns(list) });
    } catch (err) {
      return res.status(err instanceof DomainRoutingRefusedError ? 409 : 400).json({
        error: err instanceof Error ? err.message : "Não foi possível executar rollback.",
      });
    }
  },

  /** Histórico de eventos de saúde, troca, failover, rollback e validação de ofertas. */
  async routingEvents(req: Request, res: Response) {
    const userId = billingUserId(req);
    const domainId = typeof req.query.domain_id === "string" ? req.query.domain_id.trim() : undefined;
    const presellId = typeof req.query.presell_id === "string" ? req.query.presell_id.trim() : undefined;
    const offerId = typeof req.query.offer_id === "string" ? req.query.offer_id.trim() : undefined;
    const scope = typeof req.query.scope === "string" ? req.query.scope.trim() || undefined : undefined;
    /** `event_type=manual_swap,auto_failover` — a UI busca as trocas à parte para o rollback não sumir durante uma falha. */
    const eventTypesRaw = typeof req.query.event_type === "string" ? req.query.event_type : "";
    const eventTypes = eventTypesRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (eventTypes.some((t) => !ROUTING_EVENT_TYPES.has(t))) {
      return res.status(400).json({ error: "event_type inválido." });
    }
    const limitRaw = Number(req.query.limit ?? 50);
    const take = Number.isFinite(limitRaw) ? Math.max(1, Math.min(200, Math.floor(limitRaw))) : 50;

    const rows = await prisma.domainRoutingEvent.findMany({
      where: {
        userId,
        ...(domainId ? { OR: [{ customDomainId: domainId }, { previousDomainId: domainId }, { targetDomainId: domainId }] } : {}),
        ...(presellId ? { presellId } : {}),
        ...(offerId ? { offerId } : {}),
        ...(scope ? { scope } : {}),
        ...(eventTypes.length ? { eventType: { in: eventTypes as DomainRoutingEventType[] } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take,
      include: {
        customDomain: { select: { id: true, hostname: true } },
        previousDomain: { select: { id: true, hostname: true } },
        targetDomain: { select: { id: true, hostname: true } },
        presell: { select: { id: true, title: true, slug: true } },
        offer: { select: { id: true, name: true } },
      },
    });

    return res.json(
      rows.map((e) => ({
        id: e.id,
        event_type: e.eventType,
        scope: e.scope,
        custom_domain_id: e.customDomainId,
        previous_domain_id: e.previousDomainId,
        target_domain_id: e.targetDomainId,
        presell_id: e.presellId,
        offer_id: e.offerId,
        actor_user_id: e.actorUserId,
        reason: e.reason,
        metadata: e.metadata ?? null,
        custom_domain: e.customDomain ? { id: e.customDomain.id, hostname: e.customDomain.hostname } : null,
        previous_domain: e.previousDomain ? { id: e.previousDomain.id, hostname: e.previousDomain.hostname } : null,
        target_domain: e.targetDomain ? { id: e.targetDomain.id, hostname: e.targetDomain.hostname } : null,
        presell: e.presell ? { id: e.presell.id, title: e.presell.title, slug: e.presell.slug } : null,
        offer: e.offer ? { id: e.offer.id, name: e.offer.name } : null,
        created_at: e.createdAt.toISOString(),
      })),
    );
  },
};
