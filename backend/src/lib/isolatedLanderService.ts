import prisma, { systemPrisma } from "./prisma";
import { isR2Configured, putR2Object } from "./r2Storage";
import type { LinkedOfferSnapshot } from "./offerValidation";
import { buildIsolatedLanderHtml, hashIsolatedHtml } from "./isolatedLanderHtml";
import { hostingCapablePurposeFilter } from "./customDomainPurpose";

const MAX_HTML_BYTES = 1_800_000;

export function isolatedPathKeyFromPathname(pathname: string): string {
  const clean = pathname.split("?")[0]?.split("#")[0] || "/";
  const segs = clean.split("/").filter(Boolean);
  if (segs.length === 0) return "_root";
  return segs[0]!.slice(0, 160).toLowerCase();
}

function trackApiBaseForHost(hostname: string): string {
  const edge = (process.env.ISOLATED_LANDER_TRACK_API_BASE || "").trim().replace(/\/+$/, "");
  if (edge) return edge;
  return `https://${hostname}/api`;
}

function buildTrackHref(hostname: string, presellId: string): string {
  return `${trackApiBaseForHost(hostname)}/track/r/${presellId}`;
}

function impressionPixel(hostname: string, presellId: string): string {
  /** Alinhado a `buildLiteImpressionPixelUrl` / rota GET `/track/pixel/:presellId.gif`. */
  return `${trackApiBaseForHost(hostname)}/track/pixel/${encodeURIComponent(presellId)}.gif`;
}

async function loadOfferSnapshot(offerId: string | null): Promise<LinkedOfferSnapshot | null> {
  if (!offerId) return null;
  const row = await systemPrisma.offer.findFirst({
    where: { id: offerId },
    select: {
      id: true,
      hoplinkUrl: true,
      backupHoplinkUrl: true,
      network: true,
      validationStatus: true,
      isActive: true,
    },
  });
  if (!row) return null;
  return {
    id: row.id,
    hoplinkUrl: row.hoplinkUrl,
    backupHoplinkUrl: row.backupHoplinkUrl,
    network: row.network,
    validationStatus: row.validationStatus,
    isActive: row.isActive,
  };
}

async function resolvePublishedPresellForHost(hostname: string, pathKey: string) {
  const domain = await systemPrisma.customDomain.findFirst({
    where: {
      hostname: hostname.toLowerCase(),
      status: "verified",
      isActive: true,
      hostingMode: "isolated_cf",
      ...hostingCapablePurposeFilter,
    },
  });
  if (!domain) return null;

  if (pathKey === "_root") {
    if (domain.rootPresellId) {
      const root = await systemPrisma.presellPage.findFirst({
        where: { id: domain.rootPresellId, userId: domain.userId, status: "published" },
      });
      if (root) return { domain, page: root };
    }
    const latest = await systemPrisma.presellPage.findFirst({
      where: {
        userId: domain.userId,
        status: "published",
        OR: [{ customDomainId: domain.id }, { customDomainId: null }],
      },
      orderBy: { updatedAt: "desc" },
    });
    if (latest) return { domain, page: latest };
    return null;
  }

  const bySlug = await systemPrisma.presellPage.findFirst({
    where: {
      userId: domain.userId,
      status: "published",
      slug: pathKey,
    },
  });
  if (!bySlug) return null;

  if (bySlug.customDomainId === domain.id || domain.isDefault || domain.rootPresellId === bySlug.id) {
    return { domain, page: bySlug };
  }

  const linked = await systemPrisma.presellDomainBinding.findFirst({
    where: { presellId: bySlug.id, customDomainId: domain.id, isActive: true },
    select: { id: true },
  });
  if (!linked) return null;
  return { domain, page: bySlug };
}

async function readSnapshotHtml(domainId: string, pathKey: string): Promise<string | null> {
  const snap = await systemPrisma.isolatedLanderSnapshot.findUnique({
    where: { customDomainId_pathKey: { customDomainId: domainId, pathKey } },
  });
  if (!snap) return null;
  if (snap.htmlBody && snap.htmlBody.length > 40) return snap.htmlBody;
  return null;
}

export async function serveIsolatedLanderHtml(
  hostname: string,
  pathname: string,
): Promise<{ ok: true; html: string; source: string } | { ok: false; status: number; error: string }> {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, status: 400, error: "host em falta" };
  const pathKey = isolatedPathKeyFromPathname(pathname);
  const resolved = await resolvePublishedPresellForHost(host, pathKey);
  if (!resolved) return { ok: false, status: 404, error: "lander não encontrada" };

  const fromSnap = await readSnapshotHtml(resolved.domain.id, pathKey);
  if (fromSnap) return { ok: true, html: fromSnap, source: "snapshot" };

  const offer = await loadOfferSnapshot(resolved.page.offerId);
  const trackHref = buildTrackHref(host, resolved.page.id);
  const built = buildIsolatedLanderHtml({
    id: resolved.page.id,
    title: resolved.page.title,
    type: resolved.page.type,
    language: resolved.page.language,
    content: resolved.page.content,
    tracking: resolved.page.tracking,
    offer,
    trackApiBase: trackApiBaseForHost(host),
    trackHref,
    impressionPixelUrl: impressionPixel(host, resolved.page.id),
  });
  return { ok: true, html: built.html, source: built.source };
}

export async function upsertIsolatedLanderSnapshot(args: {
  userId: string;
  domainId: string;
  presellId: string;
  pathKey: string;
  html: string;
}): Promise<{ ok: true; hash: string; storageKey: string | null } | { ok: false; error: string }> {
  const html = args.html.trim();
  if (html.length < 40) return { ok: false, error: "HTML demasiado curto" };
  if (Buffer.byteLength(html, "utf8") > MAX_HTML_BYTES) {
    return { ok: false, error: "HTML demasiado grande" };
  }

  const domain = await prisma.customDomain.findFirst({
    where: { id: args.domainId, userId: args.userId, hostingMode: "isolated_cf" },
  });
  if (!domain) return { ok: false, error: "Domínio isolado não encontrado" };

  const page = await prisma.presellPage.findFirst({
    where: { id: args.presellId, userId: args.userId },
  });
  if (!page) return { ok: false, error: "Presell não encontrada" };

  const pathKey =
    args.pathKey === "_root"
      ? "_root"
      : args.pathKey.replace(/[^a-z0-9_-]/gi, "").slice(0, 160) || page.slug;
  const hash = hashIsolatedHtml(html);
  let storageKey: string | null = null;

  if (isR2Configured()) {
    const key = `isolated-landers/${domain.hostname}/${pathKey}/index.html`;
    await putR2Object({
      key,
      body: Buffer.from(html, "utf8"),
      contentType: "text/html; charset=utf-8",
      cacheControl: "public, max-age=60, must-revalidate",
    });
    storageKey = key;
  }

  await prisma.isolatedLanderSnapshot.upsert({
    where: {
      customDomainId_pathKey: { customDomainId: domain.id, pathKey },
    },
    create: {
      customDomainId: domain.id,
      presellId: page.id,
      pathKey,
      storageKey,
      htmlHash: hash,
      htmlBody: html,
    },
    update: {
      presellId: page.id,
      storageKey,
      htmlHash: hash,
      htmlBody: html,
      updatedAt: new Date(),
    },
  });

  return { ok: true, hash, storageKey };
}

/** Gera e grava snapshot essentials/lite para uma presell num domínio isolado. */
export async function syncIsolatedSnapshotForPresell(
  userId: string,
  presellId: string,
): Promise<{ synced: number; errors: string[] }> {
  const page = await prisma.presellPage.findFirst({ where: { id: presellId, userId } });
  if (!page || page.status !== "published") return { synced: 0, errors: ["presell não publicada"] };

  const domains = await prisma.customDomain.findMany({
    where: {
      userId,
      hostingMode: "isolated_cf",
      status: "verified",
      isActive: true,
      ...hostingCapablePurposeFilter,
      OR: [
        ...(page.customDomainId ? [{ id: page.customDomainId }] : []),
        { isDefault: true },
        { rootPresellId: page.id },
      ],
    },
  });

  const unique = new Map(domains.map((d) => [d.id, d]));
  let synced = 0;
  const errors: string[] = [];
  const offer = await loadOfferSnapshot(page.offerId);

  for (const domain of unique.values()) {
    const host = domain.hostname;
    const trackHref = buildTrackHref(host, page.id);
    const built = buildIsolatedLanderHtml({
      id: page.id,
      title: page.title,
      type: page.type,
      language: page.language,
      content: page.content,
      tracking: page.tracking,
      offer,
      trackApiBase: trackApiBaseForHost(host),
      trackHref,
      impressionPixelUrl: impressionPixel(host, page.id),
    });

    const pathKeys = new Set<string>([page.slug]);
    if (domain.rootPresellId === page.id || domain.isDefault) pathKeys.add("_root");

    for (const pathKey of pathKeys) {
      const res = await upsertIsolatedLanderSnapshot({
        userId,
        domainId: domain.id,
        presellId: page.id,
        pathKey,
        html: built.html,
      });
      if (res.ok) synced += 1;
      else errors.push(res.error);
    }
  }

  return { synced, errors };
}
