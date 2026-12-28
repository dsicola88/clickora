import prisma, { systemPrisma } from "./prisma";
import { isR2Configured, putR2Object } from "./r2Storage";
import type { LinkedOfferSnapshot } from "./offerValidation";
import {
  applyIsolatedLandingAttribution,
  buildIsolatedLanderHtml,
  buildIsolatedHostFallbackHtml,
  buildIsolatedLegalHtml,
  hashIsolatedHtml,
  applyIsolatedCookiePolicyLink,
  isolatedLegalKind,
  upgradeIsolatedCookieBannerSpace,
  upgradeIsolatedCookieChoiceKey,
} from "./isolatedLanderHtml";
import { repairIsolatedPublishedHtml } from "./sanitizeMirrorEmbedForLiteHtml";
import { isWeakPresellHeroUrl } from "./presellHeroImage";
import { hostingCapablePurposeFilter } from "./customDomainPurpose";
import { hostnameLookupVariants } from "./requestHost";
import { publicDomainHostname } from "./isolatedEdgeDomains";
import { withOfferForwardParams } from "./buildLiteImpressionPixelUrl";
import { applyIsolatedTrustFooter } from "./isolatedTrustFooter";
import {
  ISOLATED_GATE_TYPES,
  isIsolatedCookieRedirectEnabled,
  isolatedDiscountPercent,
  resolveIsolatedCookieStyleId,
  resolveIsolatedPageStyle,
  resolveIsolatedSegmentation,
  youtubeEmbedSrc,
} from "./isolatedPresellChrome";

const MAX_HTML_BYTES = 1_800_000;
const PRESELL_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type IsolatedLanderLookup =
  | { kind: "root" }
  | { kind: "id"; id: string; pathKey: string }
  | { kind: "slug"; slug: string; pathKey: string }
  | { kind: "none"; pathKey: string };

/** Path público da lander: `/`, `/{slug}`, `/p/:id`, `/l/:id`. */
export function isolatedLanderLookupFromPathname(pathname: string): IsolatedLanderLookup {
  const clean = pathname.split("?")[0]?.split("#")[0] || "/";
  const segs = clean.split("/").filter(Boolean).map((s) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  });
  if (segs.length === 0) return { kind: "root" };
  const first = (segs[0] || "").trim().toLowerCase();
  if ((first === "p" || first === "l") && segs[1]) {
    const second = segs[1].trim();
    if (PRESELL_UUID_RE.test(second)) {
      const id = second.toLowerCase();
      return { kind: "id", id, pathKey: id };
    }
    const slug = second.toLowerCase().slice(0, 160);
    return slug ? { kind: "slug", slug, pathKey: slug } : { kind: "none", pathKey: first };
  }
  if (segs.length === 1 && first) {
    return { kind: "slug", slug: first.slice(0, 160), pathKey: first.slice(0, 160) };
  }
  return { kind: "none", pathKey: first || "_none" };
}

export function isolatedPathKeyFromPathname(pathname: string): string {
  const lookup = isolatedLanderLookupFromPathname(pathname);
  if (lookup.kind === "root") return "_root";
  return lookup.pathKey;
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

/**
 * Snapshots podem ter sido gravados na outra variante (apex/www) do mesmo domínio.
 * O tracking passa para o host onde a página está a ser servida.
 */
export function rehomeSnapshotTrackUrls(html: string, host: string): string {
  if ((process.env.ISOLATED_LANDER_TRACK_API_BASE || "").trim()) return html;
  const current = host.trim().toLowerCase();
  if (!current) return html;
  let out = html;
  for (const variant of hostnameLookupVariants(current)) {
    const v = variant.toLowerCase();
    if (!v || v === current) continue;
    const escaped = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`https?://${escaped}/api/track/`, "gi"), `https://${current}/api/track/`);
  }
  return out;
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

async function domainAllowsPresell(
  domain: { id: string; isDefault: boolean; rootPresellId: string | null },
  page: { id: string; customDomainId: string | null },
): Promise<boolean> {
  if (page.customDomainId === domain.id || domain.isDefault || domain.rootPresellId === page.id) {
    return true;
  }
  const linked = await systemPrisma.presellDomainBinding.findFirst({
    where: { presellId: page.id, customDomainId: domain.id, isActive: true },
    select: { id: true },
  });
  return Boolean(linked);
}

export async function findVerifiedIsolatedHost(hostname: string) {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return null;
  const variants = hostnameLookupVariants(host);
  return (
    (await systemPrisma.customDomain.findFirst({
      where: {
        hostname: host,
        status: "verified",
        isActive: true,
        hostingMode: "isolated_cf",
        ...hostingCapablePurposeFilter,
      },
      select: { id: true, hostname: true, userId: true },
    })) ??
    (await systemPrisma.customDomain.findFirst({
      where: {
        hostname: { in: variants },
        status: "verified",
        isActive: true,
        hostingMode: "isolated_cf",
        ...hostingCapablePurposeFilter,
      },
      select: { id: true, hostname: true, userId: true },
    }))
  );
}

async function resolvePublishedPresellForHost(hostname: string, lookup: IsolatedLanderLookup) {
  const variants = hostnameLookupVariants(hostname);
  const domain =
    (await systemPrisma.customDomain.findFirst({
      where: {
        hostname: hostname.toLowerCase(),
        status: "verified",
        isActive: true,
        hostingMode: "isolated_cf",
        ...hostingCapablePurposeFilter,
      },
    })) ??
    (await systemPrisma.customDomain.findFirst({
      where: {
        hostname: { in: variants },
        status: "verified",
        isActive: true,
        hostingMode: "isolated_cf",
        ...hostingCapablePurposeFilter,
      },
    }));
  if (!domain) return null;
  if (lookup.kind === "none") return null;

  if (lookup.kind === "root") {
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

  const page = await systemPrisma.presellPage.findFirst({
    where:
      lookup.kind === "id"
        ? { id: lookup.id, userId: domain.userId, status: "published" }
        : { userId: domain.userId, status: "published", slug: lookup.slug },
  });
  if (!page) return null;
  if (!(await domainAllowsPresell(domain, page))) return null;
  return { domain, page };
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
  baseAttributionQuery?: string | null,
  /** Query da chegada quando não vem em `pathname` (lander-worker). */
  landingQuery?: string | null,
): Promise<{ ok: true; html: string; source: string } | { ok: false; status: number; error: string }> {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, status: 400, error: "host em falta" };
  const legal = isolatedLegalKind(pathname);
  if (legal) {
    const domain = await findVerifiedIsolatedHost(host);
    if (!domain) return { ok: false, status: 404, error: "lander não encontrada" };
    const lang = new URLSearchParams(pathname.includes("?") ? pathname.slice(pathname.indexOf("?") + 1) : "").get("lang");
    return { ok: true, html: buildIsolatedLegalHtml(legal, lang), source: "legal" };
  }
  const lookup = isolatedLanderLookupFromPathname(pathname);
  const resolved = await resolvePublishedPresellForHost(host, lookup);
  if (!resolved) {
    const domain = await findVerifiedIsolatedHost(host);
    if (domain && lookup.kind === "root") {
      return { ok: true, html: buildIsolatedHostFallbackHtml("construction"), source: "construction" };
    }
    return { ok: false, status: 404, error: "lander não encontrada" };
  }

  const qIdx = pathname.indexOf("?");
  const attributionQuery = withOfferForwardParams(
    baseAttributionQuery,
    landingQuery || (qIdx >= 0 ? pathname.slice(qIdx + 1) : ""),
    resolved.page.settings,
  );

  const snapshotKeys = [
    lookup.kind === "root" ? "_root" : lookup.pathKey,
    resolved.page.slug,
    resolved.page.id,
  ].filter((k, i, arr) => Boolean(k) && arr.indexOf(k) === i);
  for (const key of snapshotKeys) {
    const fromSnap = await readSnapshotHtml(resolved.domain.id, key);
    if (!fromSnap) continue;
    const type = (resolved.page.type || "").trim().toLowerCase();
    const content =
      resolved.page.content && typeof resolved.page.content === "object" && !Array.isArray(resolved.page.content)
        ? (resolved.page.content as Record<string, unknown>)
        : {};
    const presentation = String(content.importPresentation ?? content.import_presentation ?? "")
      .trim()
      .toLowerCase();
    const settings = resolved.page.settings;
    const staleCookies = type === "cookies" && !/id="ck-banner"/i.test(fromSnap);
    const staleCookieChrome =
      type === "cookies" &&
      (!new RegExp(`data-cookie-style="${resolveIsolatedCookieStyleId(settings)}"`).test(fromSnap) ||
        (isIsolatedCookieRedirectEnabled(settings)
          ? !/data-cookie-redirect="1"/i.test(fromSnap)
          : /data-cookie-redirect="1"/i.test(fromSnap)));
    const staleCookieNest =
      type === "cookies" &&
      /id="ck-banner"/i.test(fromSnap) &&
      fromSnap.toLowerCase().lastIndexOf("</main>") > fromSnap.indexOf('id="ck-banner"');
    const staleCookieAcceptHop =
      type === "cookies" &&
      isIsolatedCookieRedirectEnabled(settings) &&
      /id="ck-accept"/i.test(fromSnap) &&
      !/tagName === "A"/.test(fromSnap);
    const stalePageStyle = !new RegExp(`data-page-style="${resolveIsolatedPageStyle(settings).id}"`).test(fromSnap);
    const staleType = !new RegExp(`data-presell-type="${type}"`).test(fromSnap);
    const staleGate = ISOLATED_GATE_TYPES.has(type) && !/data-presell-gate=/i.test(fromSnap);
    const staleSegClose =
      type === "segmentacao" &&
      resolveIsolatedSegmentation(settings, resolved.page.language).allowClose &&
      !/id="ck-seg-close"/i.test(fromSnap);
    const staleVsl =
      (type === "vsl" || type === "vsl_tsl") &&
      Boolean(youtubeEmbedSrc(resolved.page.videoUrl)) &&
      !/data-presell-vsl=/i.test(fromSnap);
    const staleDiscount =
      type === "desconto" && isolatedDiscountPercent(settings) != null && !/data-presell-discount=/i.test(fromSnap);
    const staleStub =
      fromSnap.length < 1800 && /Product details, images and key information/i.test(fromSnap);
    const staleMirrorCrop =
      /class="mirror"/i.test(fromSnap) && /max-width:\s*720px/i.test(fromSnap);
    const wantsFirstFold =
      presentation === "firstfold" ||
      presentation === "first_fold" ||
      (presentation !== "mirror" && resolveIsolatedPageStyle(settings).mirrorClip === "firstFold");
    const staleFirstFold =
      wantsFirstFold && /class="mirror"/i.test(fromSnap) && !/class="fold-cta"/i.test(fromSnap);
    const staleMirrorClipped =
      presentation === "mirror" && /class="mirror fold"/i.test(fromSnap);
    const articleHero = /class="mirror"/i.test(fromSnap)
      ? ""
      : (fromSnap.match(/<article>[\s\S]*?<img\b[^>]*\bsrc="([^"]+)"/i)?.[1] || "").replace(/&amp;/g, "&");
    const staleWeakHero = Boolean(articleHero) && isWeakPresellHeroUrl(articleHero);
    const headline = (fromSnap.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || "").replace(/<[^>]+>/g, "").trim();
    const introBlocks = [...fromSnap.matchAll(/<p class="intro">([\s\S]*?)<\/p>/gi)].map((match) =>
      (match[1] || "").replace(/<[^>]+>/g, "").trim(),
    );
    const staleDupHeadline =
      Boolean(headline) && introBlocks.length >= 2 && introBlocks.slice(1).some((block) => block.startsWith(headline));
    if (
      staleCookies ||
      staleCookieChrome ||
      staleCookieNest ||
      staleCookieAcceptHop ||
      stalePageStyle ||
      staleType ||
      staleGate ||
      staleSegClose ||
      staleVsl ||
      staleDiscount ||
      staleStub ||
      staleMirrorCrop ||
      staleFirstFold ||
      staleMirrorClipped ||
      staleWeakHero ||
      staleDupHeadline
    ) {
      continue;
    }
    const sourceUrl = String(content.sourceUrl ?? content.source_url ?? content.product_url ?? "").trim();
    const repaired = upgradeIsolatedCookieChoiceKey(
      applyIsolatedCookiePolicyLink(
        upgradeIsolatedCookieBannerSpace(
          repairIsolatedPublishedHtml(fromSnap, {
            trackHref: `${buildTrackHref(host, resolved.page.id)}`,
            sourceUrl: sourceUrl || undefined,
          }),
        ),
        settings,
        resolved.page.language,
      ),
      resolved.page.id,
    );
    return {
      ok: true,
      html: applyIsolatedLandingAttribution(
        applyIsolatedTrustFooter(
          rehomeSnapshotTrackUrls(repaired, host),
          settings,
          resolved.page.content,
          resolved.page.language,
        ),
        attributionQuery,
      ),
      source: "snapshot",
    };
  }

  const offer = await loadOfferSnapshot(resolved.page.offerId);
  const trackHref = buildTrackHref(host, resolved.page.id);
  const built = buildIsolatedLanderHtml({
    id: resolved.page.id,
    title: resolved.page.title,
    type: resolved.page.type,
    language: resolved.page.language,
    content: resolved.page.content,
    tracking: resolved.page.tracking,
    settings: resolved.page.settings,
    videoUrl: resolved.page.videoUrl,
    offer,
    trackApiBase: trackApiBaseForHost(host),
    trackHref,
    impressionPixelUrl: impressionPixel(host, resolved.page.id),
    landingAttributionQuery: attributionQuery,
  });
  return {
    ok: true,
    html: applyIsolatedTrustFooter(
      upgradeIsolatedCookieChoiceKey(
        applyIsolatedCookiePolicyLink(built.html, resolved.page.settings, resolved.page.language),
        resolved.page.id,
      ),
      resolved.page.settings,
      resolved.page.content,
      resolved.page.language,
    ),
    source: built.source,
  };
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
    const host = publicDomainHostname(domain);
    const trackHref = buildTrackHref(host, page.id);
    const built = buildIsolatedLanderHtml({
      id: page.id,
      title: page.title,
      type: page.type,
      language: page.language,
      content: page.content,
      tracking: page.tracking,
      settings: page.settings,
      videoUrl: page.videoUrl,
      offer,
      trackApiBase: trackApiBaseForHost(host),
      trackHref,
      impressionPixelUrl: impressionPixel(host, page.id),
    });

    const pathKeys = new Set<string>([page.slug, page.id]);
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
