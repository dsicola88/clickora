import { CLICKORA_EMBED_JS } from "../lib/clickoraEmbedScript";
import { randomUUID } from "node:crypto";
import { Request, Response } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import prisma, { systemPrisma } from "../lib/prisma";
import { evaluateSubscriptionAccess } from "../lib/subscription";
import { createPostbackToken, verifyPostbackToken } from "../lib/postbackToken";
import { resolveAdsPostbackAuth } from "../lib/adsPostbackAuth";
import {
  isAccountLanderUrl,
  publicApiBaseFromRequest,
  rehomeAccountDomainUrl,
  usableTrackApiBaseForUser,
} from "../lib/publicApiBase";
import { publicDomainHostname } from "../lib/isolatedEdgeDomains";
import { hopOfferForwardParams } from "../lib/buildLiteImpressionPixelUrl";
import { appendClickIdToAffiliateUrl, appendParentClickIdToLanderUrl } from "../lib/appendClickIdToUrl";
import { expandCompactClickId } from "../lib/affiliatePlatforms/outboundClickParams";
import { canonicalPlatformId } from "../lib/affiliatePlatforms/parseAffiliatePostback";
import { syncDirectGclidConversionToGoogleAds } from "../modules/googleAds/googleAds.service";
import { syncDirectMsclkidConversionToMicrosoftAds } from "../modules/microsoftAds/microsoftAds.service";
import { notifyTelegramClick } from "../lib/telegramNotifications";
import {
  countrySourceMeta,
  isCdn77EdgeIp,
  lookupIpForTools,
  resolveVisitorCountryFromRequest,
} from "../lib/cdn77Visitor";
import { isFastlyEdgeIp } from "../lib/fastlyEdges";
import { assessClickQuality } from "../lib/detectBot";
import { enforceTrackingRules } from "../lib/trackGuard";
import { routingVisitorContext } from "../lib/routingRules";
import {
  isRotatorFinalUrlReportOnlyReason,
  shouldBypassProxyBlockForPaidClick,
} from "../lib/trackingGuardPolicy";
import { resolveRotatorHopFallbackUrl } from "../lib/rotatorHopFallback";
import { consumeTrackRateLimitAsync } from "../lib/trackRateLimit";
import { sendSafeVisitorPage } from "../lib/presellEnterpriseCloak";
import { datacenterClickMeta, datacenterClickPlace } from "../lib/ipNetworkClass";
import { reportCloudClickMeta } from "../lib/reportCloudIpRanges";
import { assertPresellAllowedOnRequestHost } from "../lib/presellHostAccess";
import { getRequestHostname, hostsForLandingRefererCheck } from "../lib/requestHost";
import { shouldEnforceComplianceServeBlock } from "../compliance/evaluate";
import { pickRotatorDestination, stickyRotatorCookieName } from "../lib/trafficRotator.service";
import { buildStickyRotatorSetCookie, isSecureRequest } from "../lib/stickyRotatorCookie";
import { rewriteLocalPresellDestination } from "../lib/rewriteLocalPresellDestination";
import {
  adsPostbackOrderId,
  findClickIdByAdClickParam,
  recordDirectGoogleAdsUpload,
  recordDirectMicrosoftAdsUpload,
  upsertConversionFromAdsPostback,
} from "../lib/unifiedAdsConversion";
import {
  offlineCsvExternalOrderId,
  offlineCsvTelemetryTransactionId,
  upsertConversionFromOfflineCsv,
} from "../lib/conversionLedger";
import { mergeSubIdsWithPath, parsePublicPathSubTail, pathSubForMetadata } from "../lib/pathSubIds";
import { billingUserId } from "../lib/requestContext";
import { parseLenientHopQuery } from "../lib/lenientHopQuery";
import { hopTrafficSource } from "../lib/hopTrafficSource";
import { denyIfCannotReadIntegrationSecrets } from "./workspace.controller";
import { cachedPlanClicksThisMonth } from "../lib/planClickQuota";
import {
  voluumStyleMetadata,
  voluumStyleMetadataFromExpressQuery,
  voluumStyleQuerySchema,
} from "../lib/voluumStyleTrackingParams";
import { normalizeUtmDimension, isUnreplacedAdMacro } from "../lib/adUrlMacros";
import { planAllowsAffiliateWebhook } from "../lib/planAffiliateWebhook";
import { recordTrackRedirectLatency } from "../lib/opsObservability";
import { extractClientIp } from "../lib/clientIp";
import {
  cleanAdClickId,
  compactTrackingMeta,
  preferCleanAdClickId,
  firstQueryString,
  parseCsvSimple,
  realClickIdQuery,
  realUtmDimensionBody,
  realUtmDimensionQuery,
  requestCookieValue,
  mergeLandingRefererIntoQuery,
} from "../lib/trackQueryHelpers";
import { formatDeviceLabel, parseUserAgent, routingDeviceFromUserAgent } from "../lib/parseUserAgent";
import { isFunnelStep, recordAffiliateFunnelStep } from "../lib/funnelStepEvent";
import { fillMissingAdClickIds, forwardAdQueryToUrl, rotatorMetaFromParentClick } from "../lib/rotatorParentAttribution";
import { isForbiddenPublicTrackEventType } from "../lib/trackPublicEventPolicy";
import {
  isRedirectAllowedForEffectiveOffer,
  resolveEffectiveOfferForPresell,
  type LinkedOfferSnapshot,
} from "../lib/offerValidation";
import { getCachedTrackEdgeDest, resolveTrackEdgeDest } from "../lib/trackEdgeDestCache";
import {
  lastKnownHopDest,
  lastKnownRotatorHopDest,
  pickFallbackHopTarget,
  rememberHopDest,
  rememberRotatorHopDest,
} from "../lib/hopLastKnownDest";
import {
  cloudflareVisitorCountryFromRequest,
  requestFromTrustedTrackEdge,
  trackEdgeSharedSecret,
  visitorIpFromTrustedTrackEdge,
} from "../lib/trackEdgeAuth";

/**
 * Rate limit por IP antes do lookup da página (protege DB sob flood).
 * Em hops de oferta (`/track/r/`, `/track/rot/`) NÃO devolver JSON 429 —
 * carriers CGNAT (tráfego Google Ads móvel) partilham IP e o visitante
 * ficaria sem 302 para a rede de afiliados (Ads cobra, BuyGoods/Digistore=0).
 * Devolve `true` = pedido limitado (caller deve hop degradado / fail-open).
 */
async function earlyTrackRateLimit(
  req: Request,
  res: Response,
  opts?: { softForOfferHop?: boolean },
): Promise<boolean> {
  /** Mesmo limite para qualquer visitante: o User-Agent nunca muda o tratamento do pedido. */
  const ip = extractClientIp(req);
  if (await consumeTrackRateLimitAsync(ip)) return false;
  if (opts?.softForOfferHop) {
    /** info: CGNAT Ads pode disparar isto com frequência — não floodar warn. */
    console.info("[track] rate_limit soft — a continuar hop de oferta", { ip });
    return false;
  }
  res.setHeader("Retry-After", "60");
  res.setHeader("X-RateLimit-Scope", "track-ip");
  res.status(429).json({ error: "Demasiados pedidos. Tente mais tarde." });
  return true;
}

const clickSchema = z.object({
  presell_id: z.string().min(1),
  source: z.string().optional(),
  medium: z.string().optional(),
  campaign: z.string().optional(),
  referrer: z.string().optional(),
  utm_source: z.string().optional(),
  gclid: z.string().optional(),
  gbraid: z.string().optional(),
  wbraid: z.string().optional(),
  gad_source: z.string().max(32).optional(),
  gad_campaignid: z.string().max(64).optional(),
  fbclid: z.string().optional(),
  fbp: z.string().optional(),
  ttclid: z.string().optional(),
  utm_term: z.string().optional(),
  utm_content: z.string().optional(),
  msclkid: z.string().optional(),
  /** Clique pai (rotador → lander → edge/API). */
  parent_click_id: z.string().uuid().optional(),
  /** Destino da oferta (edge / API). Só gravado se coincidir com o hoplink da presell. */
  redirect_to: z.string().url().max(2048).optional(),
  sub1: z.string().max(200).optional(),
  sub2: z.string().max(200).optional(),
  sub3: z.string().max(200).optional(),
});

const impressionSchema = z.object({
  presell_id: z.string().min(1),
  referrer: z.string().optional(),
});

const eventSchema = z.object({
  presell_id: z.string().min(1),
  event_type: z.enum(["click", "impression", "conversion", "lead", "sale", "pageview"]),
  metadata: z.record(z.unknown()).optional(),
  value: z.number().nonnegative().optional(),
  currency: z.preprocess(
    (v) => (typeof v === "string" && !v.trim() ? undefined : v),
    z.string().trim().min(3).max(3).optional(),
  ),
  transaction_id: z.string().optional(),
  gclid: z.string().optional(),
  gbraid: z.string().optional(),
  wbraid: z.string().optional(),
  gad_source: z.string().max(32).optional(),
  gad_campaignid: z.string().max(64).optional(),
  fbclid: z.string().optional(),
  ttclid: z.string().optional(),
  msclkid: z.string().optional(),
  source: z.string().optional(),
  medium: z.string().optional(),
  campaign: z.string().optional(),
  referrer: z.string().optional(),
});

const redirectSchema = z
  .object({
    /** Opcional: se ausente/vazio/#, usa o hoplink da presell (CTAs bake só com /track/r/:id). */
    to: z.preprocess(
      (v) => {
        if (v == null) return undefined;
        const s = String(v).trim();
        if (!s || s === "#") return undefined;
        return s;
      },
      z.string().url().optional(),
    ),
    source: z.string().optional(),
    medium: z.string().optional(),
    campaign: z.string().optional(),
    referrer: z.string().optional(),
    utm_source: z.string().optional(),
    utm_medium: z.string().optional(),
    utm_campaign: z.string().optional(),
    gclid: z.string().optional(),
    gbraid: z.string().optional(),
    wbraid: z.string().optional(),
    /** Google Ads auto-tag / Performance Max (`gad_source=1`). */
    gad_source: z.string().max(32).optional(),
    gad_campaignid: z.string().max(64).optional(),
    fbclid: z.string().optional(),
    ttclid: z.string().optional(),
    utm_term: z.string().optional(),
    utm_content: z.string().optional(),
    msclkid: z.string().optional(),
    /** Cookie Meta _fbp (opcional) — query do lander ou Cookie header. */
    fbp: z.string().optional(),
    /** Cookie TikTok _ttp (opcional). */
    ttp: z.string().optional(),
    /** Sub-IDs (estilo ClickMagick) para segmentar fontes no relatório. */
    sub1: z.string().max(512).optional(),
    sub2: z.string().max(512).optional(),
    sub3: z.string().max(512).optional(),
    /**
     * Clique do rotador A/B (clickora_click_id na URL da lander).
     * Propaga rotator_id / rotator_arm_id para o clique da oferta.
     */
    parent_click_id: z.string().uuid().optional(),
    /** Rede de afiliados desta oferta. Isola os parâmetros de clique (cid, subid, src, tid). */
    network: z.string().max(64).optional(),
  })
  .merge(voluumStyleQuerySchema);

/** Query pública do rotador: mesma atribuição que o redirect, sem `to`; opcional `access_code`. */
const rotatorPublicQuerySchema = redirectSchema
  .omit({ to: true })
  .extend({ access_code: z.string().max(256).optional() })
  .passthrough();

function sendTrackingPixelGif(res: Response) {
  const pixelBase64 = "R0lGODlhAQABAPAAAAAAAAAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==";
  const buffer = Buffer.from(pixelBase64, "base64");
  res.setHeader("Content-Type", "image/gif");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  return res.status(200).send(buffer);
}

/**
 * Funnel Pixel / Event GET: img 1×1 autenticada por token de postback.
 * Grava lead com metadata.funnel_step (checkout|lander). Não é venda.
 */
async function recordFunnelStepFromPixel(req: Request, res: Response) {
  /** Limite excedido (ex.: CGNAT): GIF normal antes da BD e sem spam de logs. */
  const ip = extractClientIp(req);
  if (!(await consumeTrackRateLimitAsync(ip))) {
    return sendTrackingPixelGif(res);
  }

  const stepRaw = (req.params.step || "").toLowerCase().replace(/\.gif$/i, "");
  if (!isFunnelStep(stepRaw)) {
    return sendTrackingPixelGif(res);
  }

  const token =
    firstQueryString(req.query, "token") ||
    req.headers["x-postback-token"]?.toString();
  const decoded = token ? verifyPostbackToken(token) : null;
  if (!decoded) {
    return sendTrackingPixelGif(res);
  }

  const subGate = await systemPrisma.subscription.findUnique({
    where: { userId: decoded.userId },
    include: { plan: true },
  });
  if (!planAllowsAffiliateWebhook(subGate?.plan)) {
    return sendTrackingPixelGif(res);
  }

  const funnelClickKeys = [
    "clickora_click_id",
    "subid2",
    "subid1",
    "sub1",
    "sid1",
    "cid",
    "sub3",
    "sck",
    "src",
    "tid",
    "clickid",
    "xcod",
    "tracker",
    "s1",
    "subid",
    "SUBID",
  ] as const;
  let subidCandidate: string | undefined;
  let fallbackCandidate: string | undefined;
  for (const key of funnelClickKeys) {
    const raw = realClickIdQuery(req.query, key);
    if (!raw) continue;
    if (!fallbackCandidate) fallbackCandidate = raw;
    const maybeUuid = expandCompactClickId(raw) ?? raw;
    if (z.string().uuid().safeParse(maybeUuid).success) {
      subidCandidate = maybeUuid;
      break;
    }
  }
  if (!subidCandidate) subidCandidate = fallbackCandidate;

  const platform =
    firstQueryString(req.query, "platform") ||
    firstQueryString(req.query, "network") ||
    "affiliate";

  const userAgent = req.headers["user-agent"] || "";
  const referrer = typeof req.headers.referer === "string" ? req.headers.referer : null;

  // Soft-guard: mesmas regras que o pixel (blacklist/bot/proxy opt-in), sem repetir rate limit. Sempre devolve GIF.
  const funnelGuard = await enforceTrackingRules({
    ownerUserId: decoded.userId,
    presellPageId: null,
    ip,
    userAgent,
    headers: req.headers as Record<string, string | string[] | undefined>,
    channel: "funnel_pixel",
    recordedEventType: "other",
    skipRateLimit: true,
  });
  if (!funnelGuard.ok) {
    return sendTrackingPixelGif(res);
  }

  await recordAffiliateFunnelStep({
    userId: decoded.userId,
    step: stepRaw,
    platform,
    clickIdCandidate: subidCandidate,
    ip,
    userAgent,
    referrer,
    headers: req.headers as Record<string, string | string[] | undefined>,
  });

  return sendTrackingPixelGif(res);
}

/** Query string do GET /track/pixel/… — mesma atribuição que o redirect de clique (UTMs + IDs de rede). */
function impressionAttributionFromPixelQuery(query: Request["query"]) {
  const referrer = firstQueryString(query, "referrer");
  const utm_source = firstQueryString(query, "utm_source");
  const utm_medium = firstQueryString(query, "utm_medium");
  const utm_campaign = firstQueryString(query, "utm_campaign");
  const utm_term = realUtmDimensionQuery(query, "utm_term");
  const utm_content = realUtmDimensionQuery(query, "utm_content");
  const gclid = realClickIdQuery(query, "gclid");
  const gbraid = realClickIdQuery(query, "gbraid");
  const wbraid = realClickIdQuery(query, "wbraid");
  const fbclid = realClickIdQuery(query, "fbclid");
  const ttclid = realClickIdQuery(query, "ttclid");
  const msclkid = realClickIdQuery(query, "msclkid");
  /** Google Ads auto-tag / PMax — alinhar visita com o clique `/track/r/`. */
  const gad_source = firstQueryString(query, "gad_source");
  const gad_campaignid = firstQueryString(query, "gad_campaignid");
  const fbp = firstQueryString(query, "fbp");
  const ttp = firstQueryString(query, "ttp");
  const sub1 = firstQueryString(query, "sub1");
  const sub2 = firstQueryString(query, "sub2");
  const sub3 = firstQueryString(query, "sub3");
  const source = utm_source || firstQueryString(query, "source");
  const medium = utm_medium || firstQueryString(query, "medium");
  const campaign = utm_campaign || firstQueryString(query, "campaign");
  const metadata = compactTrackingMeta({
    gclid,
    gbraid,
    wbraid,
    fbclid,
    fbp,
    ttclid,
    ttp,
    msclkid,
    ...(gad_source ? { gad_source } : {}),
    ...(gad_campaignid ? { gad_campaignid } : {}),
    utm_term,
    utm_content,
    utm_source: utm_source ?? source,
    source,
    medium,
    campaign,
    ...(sub1 ? { sub1 } : {}),
    ...(sub2 ? { sub2 } : {}),
    ...(sub3 ? { sub3 } : {}),
    ...voluumStyleMetadataFromExpressQuery(query),
  });
  return { referrer, source, medium, campaign, metadata };
}

async function findPresellWithOfferById(presellId: string) {
  try {
    return await systemPrisma.presellPage.findUnique({
      where: { id: presellId },
      include: {
        offer: {
          select: {
            id: true,
            hoplinkUrl: true,
            backupHoplinkUrl: true,
            network: true,
            validationStatus: true,
            isActive: true,
          },
        },
      },
    });
  } catch (e) {
    if (
      !(e instanceof Prisma.PrismaClientKnownRequestError) ||
      (e.code !== "P2021" && e.code !== "P2022")
    ) {
      throw e;
    }
    const row = await systemPrisma.presellPage.findUnique({ where: { id: presellId } });
    return row ? { ...row, offer: null as LinkedOfferSnapshot | null } : null;
  }
}

async function affiliateNetworkForRedirect(args: {
  queryNetwork?: string;
  userId: string;
  presellId: string;
  offerNetwork?: string | null;
}): Promise<string | null> {
  const fromQuery = args.queryNetwork?.trim();
  if (fromQuery && canonicalPlatformId(fromQuery)) return fromQuery;
  const camp = await systemPrisma.affiliateCampaign.findFirst({
    where: { userId: args.userId, presellId: args.presellId, platform: { not: null } },
    orderBy: { updatedAt: "desc" },
    select: { platform: true },
  });
  return camp?.platform?.trim() || args.offerNetwork?.trim() || fromQuery || null;
}

/**
 * País gravado: o da CDN77, ou o do IP de quem clicou.
 * O nó não tem país. routeCountry é o mesmo valor, para cloak e rotador.
 */
function visitorClickPlace(req: Request, ip: string) {
  if (isFastlyEdgeIp(ip)) {
    return {
      visitor: { country: null, source: "none" as const },
      place: null,
      country: null as string | null,
      routeCountry: null as string | null,
      countryMeta: { ip_network: "Fastly" },
    };
  }
  const visitor = resolveVisitorCountryFromRequest(req, ip);
  // País CDN77 ≠ saltar cloud: o IP gravado é o visitante; AWS/GCP ainda vão para exclude_from_kpi.
  const place = isCdn77EdgeIp(ip) ? null : datacenterClickPlace(ip);
  const country = visitor.country;
  return {
    visitor,
    place,
    country,
    routeCountry: country,
    countryMeta: countrySourceMeta(visitor.source),
  };
}

function expressWildcardPathSuffix(req: Request): string | undefined {
  const p = req.params as Record<string, string | undefined>;
  const t = p["0"];
  return typeof t === "string" && t.length > 0 ? t : undefined;
}

async function redirectToOffer(req: Request, res: Response) {
  const t0 = performance.now();
  /** Soft: CGNAT Ads nunca recebe JSON 429 no hop de oferta. */
  if (await earlyTrackRateLimit(req, res, { softForOfferHop: true })) return;
  const presellId = req.params.presellId;
  const hopQuery = mergeLandingRefererIntoQuery(
    req.query as Record<string, unknown>,
    req.headers.referer,
    hostsForLandingRefererCheck(req),
  );
  const parsed = parseLenientHopQuery(redirectSchema, hopQuery);
  if (parsed.dropped.length) console.info("[track/r] parâmetros inválidos ignorados", { presellId, keys: parsed.dropped });
  const {
    to: toRaw,
    source,
    medium: mediumRaw,
    campaign: campaignRaw,
    referrer,
    gclid,
    gbraid,
    wbraid,
    gad_source,
    gad_campaignid,
    fbclid,
    fbp: fbpRaw,
    ttp: ttpRaw,
    ttclid,
    utm_term: utmTermRaw,
    utm_content: utmContentRaw,
    msclkid,
    utm_source,
    utm_medium: utmMediumRaw,
    utm_campaign: utmCampaignRaw,
    sub1: qSub1,
    sub2: qSub2,
    sub3: qSub3,
    parent_click_id: parentClickIdRaw,
    network: queryNetwork,
  } = parsed.data;
  const utm_term = realUtmDimensionBody(utmTermRaw);
  const utm_content = realUtmDimensionBody(utmContentRaw);
  /** Preferir utm_* (URL Builder / ads) — igual ao pixel; descartar macros literais. */
  const medium =
    realUtmDimensionBody(utmMediumRaw) || realUtmDimensionBody(mediumRaw) || mediumRaw || undefined;
  const campaign =
    realUtmDimensionBody(utmCampaignRaw) || realUtmDimensionBody(campaignRaw) || campaignRaw || undefined;

  const pathTail = expressWildcardPathSuffix(req);
  const pathSub = parsePublicPathSubTail(pathTail);
  if (pathTail != null && pathTail.trim() !== "" && !pathSub) {
    console.info("[track/r] sufixo de caminho inválido ignorado — hop segue", { presellId });
  }
  const { sub1, sub2, sub3, pathMeta } = mergeSubIdsWithPath(
    { sub1: qSub1, sub2: qSub2, sub3: qSub3 },
    pathSub,
  );
  const pathMetaJson = pathSubForMetadata(pathMeta) as Record<string, string | string[]>;
  const voluumMeta = voluumStyleMetadata(parsed.data);
  const fbp = (typeof fbpRaw === "string" && fbpRaw.trim()) || requestCookieValue(req, "_fbp");
  const ttp = (typeof ttpRaw === "string" && ttpRaw.trim()) || requestCookieValue(req, "_ttp");

  const page = await findPresellWithOfferById(presellId);
  if (!page) return res.status(404).json({ error: "Página não encontrada" });
  if (!(await assertPresellAllowedOnRequestHost(req, page.userId))) {
    return res.status(404).json({ error: "Página não encontrada" });
  }
  if (page.status !== "published") {
    console.warn("[track.redirect] presell não publicada → sem oferta", { presellId, status: page.status });
    return sendSafeVisitorPage(res, page.settings);
  }
  if (
    shouldEnforceComplianceServeBlock({
      gate: page.complianceGate,
      pageType: page.type,
    })
  ) {
    console.warn("[track.redirect] compliance blocked → sem oferta", {
      presellId,
      gate: page.complianceGate,
      type: page.type,
    });
    return sendSafeVisitorPage(res, page.settings);
  }
  const resolvedOffer = resolveEffectiveOfferForPresell({
    offer: page.offer ?? null,
    content: page.content,
    tracking: page.tracking,
  });
  if (!resolvedOffer.ok) {
    console.warn("[track.redirect] oferta indisponível/bloqueada → sem oferta", {
      presellId,
      reason: resolvedOffer.reason,
    });
    return sendSafeVisitorPage(res, page.settings);
  }
  const configuredOffer = resolvedOffer.destination;
  let to = (toRaw && toRaw.trim()) || configuredOffer;
  if (
    to !== configuredOffer &&
    !isRedirectAllowedForEffectiveOffer(
      to,
      configuredOffer,
      resolvedOffer.backupDestination,
      resolvedOffer.alternateDestinations,
    )
  ) {
    /** Como o edge: `to` antigo (hoplink editado, HTML/CDN em cache) segue para o destino configurado. */
    console.warn("[track.redirect] parâmetro to não autorizado → destino configurado", {
      presellId,
      host: (() => {
        try {
          return new URL(to).hostname;
        } catch {
          return "?";
        }
      })(),
    });
    to = configuredOffer;
  }
  if (!to || !/^https?:\/\//i.test(to)) {
    console.warn("[track.redirect] sem hoplink configurado", { presellId });
    return sendSafeVisitorPage(res, page.settings);
  }
  rememberHopDest(presellId, {
    destination: configuredOffer,
    backupDestination: resolvedOffer.backupDestination ?? null,
    alternateDestinations: [...(resolvedOffer.alternateDestinations ?? [])],
  });
  const accessCheck = await validateOwnerCanTrack(page.userId);
  if (!accessCheck.ok) {
    console.warn("[track.redirect] owner sem acesso → sem oferta", { presellId });
    return sendSafeVisitorPage(res, page.settings);
  }

  const ip = extractClientIp(req);
  const seen = visitorClickPlace(req, ip);
  const place = seen.place;
  const userAgent = req.headers["user-agent"] || "";
  const guard = await enforceTrackingRules({
    ownerUserId: page.userId,
    presellPageId: page.id,
    ip,
    userAgent,
    headers: req.headers as Record<string, string | string[] | undefined>,
    channel: "redirect",
    recordedEventType: "click",
    skipRateLimit: true,
  });
  if (!guard.ok) {
    const paidProxyBypass = shouldBypassProxyBlockForPaidClick({
      guardReason: guard.reason,
      gclid,
      gbraid,
      wbraid,
      msclkid,
      fbclid,
      ttclid,
      gad_source,
    });
    /**
     * Alinhado ao rotador: bot / UA vazio / proxy ficam só no relatório.
     * Se o hop for colado por engano como Final URL, AdsBot e humanos veem o mesmo 302
     * (sem HTML «Informação» diferente — sem padrão de cloaking).
     */
    const reportOnly =
      guard.reason === "bot_blocked" ||
      guard.reason === "empty_user_agent" ||
      guard.reason === "proxy_blocked";
    if (!paidProxyBypass && !reportOnly) {
      console.warn("[track.redirect] bloqueado sem oferta", { presellId, reason: guard.reason, ip });
      return sendSafeVisitorPage(res, page.settings);
    }
    if (reportOnly) {
      console.info("[track.redirect] sinal antifraude só em relatório", {
        presellId,
        reason: guard.reason,
        ip,
      });
    } else {
      console.info("[track.redirect] proxy bypass com click-id pago", {
        presellId,
        reason: guard.reason,
        ip,
      });
    }
  }
  const { device, botMeta } = deviceAndBotMeta(userAgent, { headers: req.headers as Record<string, string | string[] | undefined>, ip });

  let rotatorParentMeta: Record<string, unknown> = {};
  let parentMetadata: unknown = null;
  if (parentClickIdRaw) {
    const parentEv = await systemPrisma.trackingEvent.findFirst({
      where: { id: parentClickIdRaw, eventType: "click" },
      select: { id: true, userId: true, metadata: true },
    });
    /**
     * Herdar gclid/fbclid/… de qualquer clique pai do mesmo tenant (lander com
     * `?clickora_click_id=` → `parent_click_id`). O bloco rotator_* só se o pai
     * foi hop de rotador (`rotator_id` no metadata).
     */
    if (parentEv && parentEv.userId === page.userId) {
      parentMetadata = parentEv.metadata;
      rotatorParentMeta = {
        parent_click_id: parentEv.id,
      };
      const linked = rotatorMetaFromParentClick({
        parentId: parentEv.id,
        parentUserId: parentEv.userId,
        ownerUserId: page.userId,
        parentMetadata: parentEv.metadata,
      });
      if (linked) {
        rotatorParentMeta = {
          ...rotatorParentMeta,
          parent_rotator_click_id: linked.parent_rotator_click_id,
          rotator_id: linked.rotator_id,
          ...(linked.rotator_arm_id ? { rotator_arm_id: linked.rotator_arm_id } : {}),
        };
      }
    }
  }
  const adIds = fillMissingAdClickIds(
    {
      gclid: cleanAdClickId(gclid),
      gbraid: cleanAdClickId(gbraid),
      wbraid: cleanAdClickId(wbraid),
      msclkid: cleanAdClickId(msclkid),
      fbclid: cleanAdClickId(fbclid),
      ttclid: cleanAdClickId(ttclid),
    },
    parentMetadata,
  );
  const traffic = hopTrafficSource({ source, medium, ...adIds });
  /** UTMs para o hoplink: só valores reais, nunca inferidos do click ID. */
  const forwardedUtm = hopTrafficSource({ source: utm_source ?? source, medium });

  /** O visitante pago segue para a oferta mesmo se a BD falhar; o ID já vai no hoplink. */
  const click = { id: randomUUID() };
  let clickRecorded = true;
  await systemPrisma.$transaction(async (tx) => {
    await tx.trackingEvent.create({
      data: {
        id: click.id,
        userId: page.userId,
        presellPageId: page.id,
        eventType: "click",
        source: traffic.source,
        medium: traffic.medium,
        campaign,
        referrer,
        country: seen.country ?? undefined,
        ipAddress: ip,
        userAgent,
        device,
        metadata: {
          gclid: adIds.gclid,
          gbraid: adIds.gbraid,
          wbraid: adIds.wbraid,
          gad_source: typeof gad_source === "string" && gad_source.trim() ? gad_source.trim() : undefined,
          gad_campaignid:
            typeof gad_campaignid === "string" && gad_campaignid.trim()
              ? gad_campaignid.trim()
              : undefined,
          fbclid: adIds.fbclid,
          fbp,
          ttclid: adIds.ttclid,
          ttp,
          msclkid: adIds.msclkid,
          utm_term,
          utm_content,
          utm_campaign: campaign || undefined,
          utm_source: forwardedUtm.source,
          source: traffic.source,
          medium: traffic.medium,
          campaign,
          redirect_to: to,
          // Cloud/datacenter → exclude_from_kpi (Situação Cloud alinhada ao KPI). Sem auto-blacklist.
          ...(place ? datacenterClickMeta(ip) : reportCloudClickMeta(ip)),
          ...seen.countryMeta,
          ...(sub1 ? { sub1 } : {}),
          ...(sub2 ? { sub2 } : {}),
          ...(sub3 ? { sub3 } : {}),
          ...pathMetaJson,
          ...voluumMeta,
          ...botMeta,
          ...rotatorParentMeta,
        } as Prisma.InputJsonValue,
      },
    });
    await tx.presellPage.update({
      where: { id: page.id },
      data: { clicks: { increment: 1 } },
    });
  }).catch((err) => {
    clickRecorded = false;
    console.error("[track.redirect] clique não gravado — hop segue", { presellId, clickId: click.id, err });
  });

  if (clickRecorded) {
    notifyTelegramClick(page.userId, {
      presellTitle: page.title,
      clickId: click.id,
      campaign,
    });
  }

  const offerNetwork = await affiliateNetworkForRedirect({
    queryNetwork,
    userId: page.userId,
    presellId: page.id,
    offerNetwork: resolvedOffer.network,
  }).catch(() => resolvedOffer.network);
  /**
   * Encaminhar ads IDs / UTM para o hoplink (igual ao hop `/rot`).
   * Não sobrescreve chaves já presentes no `to` (ex. FE já fez merge).
   */
  const landed = forwardAdQueryToUrl(to, {
    gclid: adIds.gclid,
    gbraid: adIds.gbraid,
    wbraid: adIds.wbraid,
    msclkid: adIds.msclkid,
    fbclid: adIds.fbclid,
    ttclid: adIds.ttclid,
    utm_source: forwardedUtm.source,
    utm_medium: forwardedUtm.medium,
    utm_campaign: campaign,
    utm_term,
    utm_content,
  });
  /** sub1/sub2 + allowlist da presell; depois do ID do clique, para nunca ocupar a chave da rede. */
  const redirectTo = forwardAdQueryToUrl(
    appendClickIdToAffiliateUrl(landed, click.id, offerNetwork),
    hopOfferForwardParams(req.query as Record<string, unknown>, page.settings, { sub1, sub2 }),
  );
  recordTrackRedirectLatency(performance.now() - t0);
  return res.redirect(302, redirectTo);
}

/**
 * BD/rede falhou antes do 302: o visitante pago segue para o último destino validado
 * (memória do processo ou cache do edge). Sem destino conhecido, mantém o erro original.
 */
async function hopFallbackAfterError(req: Request, res: Response, err: unknown) {
  const presellId = req.params.presellId;
  if (res.headersSent) return;
  const toRaw = typeof req.query.to === "string" ? req.query.to : undefined;
  let dest = lastKnownHopDest(presellId);
  if (!dest) {
    const cached = await getCachedTrackEdgeDest(presellId).catch(() => null);
    if (cached?.destination) {
      dest = { destination: cached.destination, backupDestination: null, alternateDestinations: [] };
    }
  }
  if (!dest) throw err;
  console.error("[track.redirect] erro antes do redirect — fallback para destino conhecido", { presellId, err });
  return res.redirect(302, pickFallbackHopTarget(toRaw, dest));
}

async function rotatorRedirectToTarget(req: Request, res: Response) {
  const t0 = performance.now();
  if (await earlyTrackRateLimit(req, res, { softForOfferHop: true })) return;
  const rotatorId = req.params.rotatorId;
  if (!z.string().uuid().safeParse(rotatorId).success) {
    return res.status(404).json({ error: "Rotador não encontrado" });
  }

  const parsed = parseLenientHopQuery(
    rotatorPublicQuerySchema,
    mergeLandingRefererIntoQuery(
      req.query as Record<string, unknown>,
      req.headers.referer,
      hostsForLandingRefererCheck(req),
    ),
  );
    if (parsed.dropped.length) console.info("[track/rot] parâmetros inválidos ignorados", { keys: parsed.dropped });
    const q = parsed.data;
    const {
      source,
      medium: mediumRaw,
      campaign: campaignRaw,
      referrer,
      gclid,
      gbraid,
      wbraid,
      gad_source: rotGadSource,
      gad_campaignid: rotGadCampaignId,
      fbclid,
      fbp: rotFbpRaw,
      ttp: rotTtpRaw,
      ttclid,
      utm_term: rotUtmTermRaw,
      utm_content: rotUtmContentRaw,
      msclkid,
      utm_source,
      utm_medium: utmMediumRaw,
      utm_campaign: utmCampaignRaw,
      sub1: rSub1,
      sub2: rSub2,
      sub3: rSub3,
      access_code,
      network: rotatorNetwork,
    } = q;
    const fbp = (typeof rotFbpRaw === "string" && rotFbpRaw.trim()) || requestCookieValue(req, "_fbp");
    const ttp = (typeof rotTtpRaw === "string" && rotTtpRaw.trim()) || requestCookieValue(req, "_ttp");
    const utm_term = realUtmDimensionBody(rotUtmTermRaw);
    const utm_content = realUtmDimensionBody(rotUtmContentRaw);
    const medium =
      realUtmDimensionBody(utmMediumRaw) || realUtmDimensionBody(mediumRaw) || mediumRaw || undefined;
    const campaign =
      realUtmDimensionBody(utmCampaignRaw) || realUtmDimensionBody(campaignRaw) || campaignRaw || undefined;

    const rPathTail = expressWildcardPathSuffix(req);
    const rPathSub = parsePublicPathSubTail(rPathTail);
    if (rPathTail != null && rPathTail.trim() !== "" && !rPathSub) {
      console.info("[track/rot] sufixo de caminho inválido ignorado — hop segue", { rotatorId });
    }
    const { sub1, sub2, sub3, pathMeta: rotPathMeta } = mergeSubIdsWithPath(
      { sub1: rSub1, sub2: rSub2, sub3: rSub3 },
      rPathSub,
    );
    const rotPathMetaJson = pathSubForMetadata(rotPathMeta) as Record<string, string | string[]>;
    const rotVoluumMeta = voluumStyleMetadata(q);

    const rot = await systemPrisma.trafficRotator.findFirst({
      where: { id: rotatorId, isActive: true },
      include: {
        contextPresell: {
          select: {
            id: true,
            userId: true,
            title: true,
            status: true,
            settings: true,
            customDomainId: true,
            customDomain: {
              select: { hostname: true, status: true, hostingMode: true, vercelDomainRegistered: true },
            },
          },
        },
      },
    });
    if (!rot) {
      return res.status(404).json({ error: "Rotador não encontrado" });
    }
    /** Contexto em rascunho: ainda faz 302 (Final URL Ads) — atribuição pode ser fraca. */
    if (rot.contextPresell.status !== "published") {
      console.warn("[track.rotator] contexto não publicado — hop Ads-safe continua", {
        rotatorId,
        status: rot.contextPresell.status,
      });
    }

    if (rot.accessCode && rot.accessCode.length > 0) {
      const ok = (access_code || "").trim() === rot.accessCode.trim();
      if (!ok) {
        return res.status(403).json({ error: "Código de acesso inválido ou em falta (?access_code=)" });
      }
    }

    if (!(await assertPresellAllowedOnRequestHost(req, rot.userId))) {
      return res.status(404).json({ error: "Página não encontrada" });
    }

    const accessCheck = await validateOwnerCanTrack(rot.userId);
    const ownerBlocked = !accessCheck.ok;
    if (ownerBlocked) {
      console.warn("[track.rotator] owner sem acesso — report-only, tenta 302 Ads-safe", { rotatorId });
    }

    const ip = extractClientIp(req);
    const seen = visitorClickPlace(req, ip);
    const place = seen.place;
    const country = seen.routeCountry;
    const userAgent = req.headers["user-agent"] || "";
    const guard = await enforceTrackingRules({
      ownerUserId: rot.userId,
      presellPageId: rot.contextPresellId,
      ip,
      userAgent,
      headers: req.headers as Record<string, string | string[] | undefined>,
      channel: "rotator_redirect",
      recordedEventType: "click",
      skipRateLimit: true,
    });
    if (!guard.ok) {
      const paidProxyBypass = shouldBypassProxyBlockForPaidClick({
        guardReason: guard.reason,
        gclid,
        gbraid,
        wbraid,
        msclkid,
        fbclid,
        ttclid,
        gad_source: rotGadSource,
      });
      /**
       * Final URL do anúncio: blacklist/whitelist/bot/proxy/UA/rate ficam só no relatório.
       * Mesmo 302 para AdsBot e humanos — sem HTML «Informação».
       */
      const reportOnly = isRotatorFinalUrlReportOnlyReason(guard.reason);
      if (!paidProxyBypass && !reportOnly) {
        console.warn("[track.rotator] sinal guard (continua Ads-safe)", { rotatorId, reason: guard.reason });
      } else if (reportOnly) {
        console.info("[track.rotator] sinal antifraude só em relatório", { rotatorId, reason: guard.reason });
      } else {
        console.info("[track.rotator] proxy bypass com click-id pago", {
          rotatorId,
          reason: guard.reason,
        });
      }
    }
    const { device: reportDevice, botMeta: rotBotMeta } = deviceAndBotMeta(userAgent, { headers: req.headers as Record<string, string | string[] | undefined>, ip });
    const routingDevice = routingDeviceFromUserAgent(userAgent);
    const stickyCookie = stickyRotatorCookieName(rotatorId);
    const stickyArmId = rot.stickySession ? requestCookieValue(req, stickyCookie) : undefined;
    const visitor = routingVisitorContext(userAgent, req.headers["accept-language"]);
    let pick = await pickRotatorDestination(
      rotatorId,
      { country, device: routingDevice, ...visitor },
      { stickyArmId },
    );
    if (!pick.ok) {
      const arms = await systemPrisma.trafficRotatorArm.findMany({
        where: { rotatorId },
        orderBy: { orderIndex: "asc" },
        select: { destinationUrl: true },
        take: 8,
      });
      const landerHostEarly =
        rot.contextPresell.customDomain?.status === "verified"
          ? publicDomainHostname(rot.contextPresell.customDomain)
          : "";
      const contextPublic =
        landerHostEarly && rot.contextPresellId
          ? `https://${landerHostEarly}/p/${rot.contextPresellId}`
          : null;
      const fallbackUrl = resolveRotatorHopFallbackUrl({
        rotatorId,
        backupUrl: rot.backupUrl,
        armUrls: arms.map((a) => a.destinationUrl),
        contextPublicUrl: contextPublic,
      });
      if (!fallbackUrl) {
        console.error("[track.rotator] sem destino Ads-safe", { rotatorId, reason: pick.reason });
        return res.status(404).json({ error: "Rotador sem destino configurado" });
      }
      console.warn("[track.rotator] pick falhou — fallback 302", {
        rotatorId,
        reason: pick.reason,
        ownerBlocked,
      });
      pick = {
        ok: true,
        destinationUrl: fallbackUrl,
        armId: null,
        armLabel: null,
        usedBackup: true,
      };
    }
    const landerHost =
      rot.contextPresell.customDomain?.status === "verified"
        ? publicDomainHostname(rot.contextPresell.customDomain)
        : "";
    const rotHost = getRequestHostname(req) || "";
    const rotPreferredOrigin = landerHost
      ? `https://${landerHost}`
      : rotHost && !/^(localhost|127\.0\.0\.1)$/i.test(rotHost)
        ? `${(req.get("x-forwarded-proto") || "https").split(",")[0]?.trim() || "https"}://${rotHost}`
        : null;
    const finalUrl = await rehomeAccountDomainUrl(
      rot.userId,
      rewriteLocalPresellDestination(pick.destinationUrl, rotPreferredOrigin),
    );
    // Persistir correcção: braços antigos com localhost deixam de partir anúncios.
    // Só com domínio verificado da BD — nunca a partir de Host/X-Forwarded-Host do pedido.
    if (
      landerHost &&
      pick.armId &&
      finalUrl !== pick.destinationUrl &&
      !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(finalUrl)
    ) {
      void systemPrisma.trafficRotatorArm
        .update({ where: { id: pick.armId }, data: { destinationUrl: finalUrl } })
        .catch((err) => console.warn("[track.rotator] persist localhost rewrite failed", err));
    }

    const armIdForMeta = pick.usedBackup || pick.viaPolicyRedirect ? null : pick.armId;
    const rotAdIds = {
      gclid: cleanAdClickId(gclid),
      gbraid: cleanAdClickId(gbraid),
      wbraid: cleanAdClickId(wbraid),
      msclkid: cleanAdClickId(msclkid),
      fbclid: cleanAdClickId(fbclid),
      ttclid: cleanAdClickId(ttclid),
    };

    const click = { id: randomUUID() };
    let rotClickRecorded = true;
    await systemPrisma.trackingEvent.create({
      data: {
        id: click.id,
        userId: rot.userId,
        presellPageId: rot.contextPresellId,
        eventType: "click",
        source,
        medium,
        campaign,
        referrer,
        country: seen.country ?? undefined,
        ipAddress: ip,
        userAgent,
        device: reportDevice,
        metadata: compactTrackingMeta({
          gclid: rotAdIds.gclid,
          gbraid: rotAdIds.gbraid,
          wbraid: rotAdIds.wbraid,
          gad_source:
            typeof rotGadSource === "string" && rotGadSource.trim() ? rotGadSource.trim() : undefined,
          gad_campaignid:
            typeof rotGadCampaignId === "string" && rotGadCampaignId.trim()
              ? rotGadCampaignId.trim()
              : undefined,
          fbclid: rotAdIds.fbclid,
          fbp,
          ttclid: rotAdIds.ttclid,
          ttp,
          msclkid: rotAdIds.msclkid,
          utm_term,
          utm_content,
          utm_campaign: campaign || undefined,
          utm_source: utm_source ?? source,
          source,
          medium,
          campaign,
          redirect_to: finalUrl,
          routing_device: routingDevice,
          rotator_id: rotatorId,
          rotator_arm_id: armIdForMeta,
          ...(pick.usedBackup ? { rotator_used_backup: true } : {}),
          ...(pick.viaPolicyRedirect ? { rotator_via_policy_redirect: true } : {}),
          ...(pick.healthFailover ? { rotator_health_failover: true } : {}),
          ...(pick.healthFailReason ? { rotator_health_fail_reason: pick.healthFailReason } : {}),
          ...(pick.armLabel ? { rotator_arm_label: pick.armLabel } : {}),
          ...(place ? datacenterClickMeta(ip) : reportCloudClickMeta(ip)),
          ...(sub1 ? { sub1 } : {}),
          ...(sub2 ? { sub2 } : {}),
          ...(sub3 ? { sub3 } : {}),
          ...rotPathMetaJson,
          ...rotVoluumMeta,
          ...rotBotMeta,
          ...seen.countryMeta,
        }) as Prisma.InputJsonValue,
      },
    }).catch((err) => {
      rotClickRecorded = false;
      console.error("[track.rotator] clique não gravado — hop segue", { rotatorId, clickId: click.id, err });
    });

    if (rotClickRecorded) {
      notifyTelegramClick(rot.userId, {
        presellTitle: `${rot.name} → ${rot.contextPresell.title}`,
        clickId: click.id,
        campaign,
      });
    }

    const offerNetwork = await affiliateNetworkForRedirect({
      queryNetwork: rotatorNetwork,
      userId: rot.userId,
      presellId: rot.contextPresellId,
    }).catch(() => null);
    const landed = forwardAdQueryToUrl(finalUrl, {
      ...rotAdIds,
      utm_source,
      utm_medium: medium,
      utm_campaign: campaign,
      utm_term,
      utm_content,
      gad_source: rotGadSource,
      gad_campaignid: rotGadCampaignId,
    });
    rememberRotatorHopDest(rotatorId, landed);
    const toOwnLander = isAccountLanderUrl(finalUrl, rot.userId);
    const redirectTo = forwardAdQueryToUrl(
      toOwnLander
        ? appendParentClickIdToLanderUrl(landed, click.id)
        : appendClickIdToAffiliateUrl(landed, click.id, offerNetwork),
      {
        ...hopOfferForwardParams(req.query as Record<string, unknown>, rot.contextPresell.settings, { sub1, sub2 }),
        ...(toOwnLander && sub3 ? { sub3 } : {}),
      },
    );
    if (
      rot.stickySession &&
      armIdForMeta &&
      (rot.mode === "weighted" || rot.mode === "random")
    ) {
      const maxAge = 60 * 60 * 24 * 30;
      res.append(
        "Set-Cookie",
        buildStickyRotatorSetCookie({
          name: stickyCookie,
          value: armIdForMeta,
          maxAgeSeconds: maxAge,
          secure: isSecureRequest(req),
        }),
      );
    }
    recordTrackRedirectLatency(performance.now() - t0);
    return res.redirect(302, redirectTo);
}

/** Limite de `rotatorRedirectToTarget` separado para que `trackController.rotatorRedirect` use fallback em erro. */
export const trackController = {
  async redirect(req: Request, res: Response) {
    try {
      return await redirectToOffer(req, res);
    } catch (err) {
      return hopFallbackAfterError(req, res, err);
    }
  },

  async rotatorRedirect(req: Request, res: Response) {
    try {
      return await rotatorRedirectToTarget(req, res);
    } catch (err) {
      const rotatorId = req.params.rotatorId;
      if (!res.headersSent) {
        const fallback = lastKnownRotatorHopDest(rotatorId);
        if (fallback) {
          console.error("[track.rotator] erro antes do redirect — fallback para destino conhecido", { rotatorId, err });
          return res.redirect(302, fallback);
        }
      }
      throw err;
    }
  },

  async pixel(req: Request, res: Response) {
    /** Limite excedido (ex.: CGNAT): GIF normal sem gravar — o browser nunca vê 429. */
    if (!(await consumeTrackRateLimitAsync(extractClientIp(req)))) return sendTrackingPixelGif(res);
    const presellId = req.params.presellId;
    const attr = impressionAttributionFromPixelQuery(
      mergeLandingRefererIntoQuery(
        req.query as Record<string, unknown>,
        req.headers.referer,
        hostsForLandingRefererCheck(req),
      ) as Request["query"],
    );
    const page = await systemPrisma.presellPage.findUnique({ where: { id: presellId } });
    if (!page || page.status !== "published") return res.status(404).end();
    if (
      shouldEnforceComplianceServeBlock({
        gate: page.complianceGate,
        pageType: page.type,
      })
    ) {
      return res.status(404).end();
    }
    if (!(await assertPresellAllowedOnRequestHost(req, page.userId))) return res.status(404).end();
    const accessCheck = await validateOwnerCanTrack(page.userId);
    if (!accessCheck.ok) return res.status(accessCheck.status).end();

    const ip = extractClientIp(req);
    const userAgent = req.headers["user-agent"] || "";
    const guard = await enforceTrackingRules({
      ownerUserId: page.userId,
      presellPageId: page.id,
      ip,
      userAgent,
      headers: req.headers as Record<string, string | string[] | undefined>,
      channel: "pixel",
      recordedEventType: "other",
      skipRateLimit: true,
    });
    if (!guard.ok) {
      return sendTrackingPixelGif(res);
    }

    const seen = visitorClickPlace(req, ip);
    const { device, botMeta } = deviceAndBotMeta(userAgent, { headers: req.headers as Record<string, string | string[] | undefined>, ip });
    const cloudMeta = seen.place ? datacenterClickMeta(ip) : reportCloudClickMeta(ip);
    const metadataMerged = { ...attr.metadata, ...botMeta, ...seen.countryMeta, ...cloudMeta };
    const metadata =
      Object.keys(metadataMerged).length > 0 ? (metadataMerged as Prisma.InputJsonValue) : undefined;

    await systemPrisma.$transaction([
      systemPrisma.trackingEvent.create({
        data: {
          userId: page.userId,
          presellPageId: page.id,
          eventType: "impression",
          source: attr.source || undefined,
          medium: attr.medium || undefined,
          campaign: attr.campaign || undefined,
          referrer: attr.referrer || undefined,
          country: seen.country ?? undefined,
          ipAddress: ip,
          userAgent,
          device,
          metadata,
        },
      }),
      systemPrisma.presellPage.update({
        where: { id: page.id },
        data: { impressions: { increment: 1 } },
      }),
    ]);

    return sendTrackingPixelGif(res);
  },

  /** BuyGoods Funnel Pixels (Checkout / Lander): `GET /track/funnel/checkout.gif?token=…&subid=…` */
  async funnelStepPixel(req: Request, res: Response) {
    return recordFunnelStepFromPixel(req, res);
  },

  async trackClick(req: Request, res: Response) {
    /** Soft: edge hop Ads não deve falhar por CGNAT rate-limit. */
    if (await earlyTrackRateLimit(req, res, { softForOfferHop: true })) return;
    const parsed = clickSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() });
    const {
      presell_id,
      source,
      medium,
      campaign,
      referrer,
      gclid,
      gbraid,
      wbraid,
      gad_source: bodyGadSource,
      gad_campaignid: bodyGadCampaignId,
      fbclid,
      fbp,
      ttclid,
      utm_term: bodyUtmTermRaw,
      utm_content: bodyUtmContentRaw,
      msclkid,
      utm_source,
      parent_click_id: parentClickIdRaw,
      redirect_to: redirectToRaw,
      sub1,
      sub2,
      sub3,
    } = parsed.data;
    const utm_term = realUtmDimensionBody(bodyUtmTermRaw);
    const utm_content = realUtmDimensionBody(bodyUtmContentRaw);

    // Get page owner
    const page = await findPresellWithOfferById(presell_id);
    if (!page) return res.status(404).json({ error: "Página não encontrada" });
    if (!(await assertPresellAllowedOnRequestHost(req, page.userId))) {
      return res.status(404).json({ error: "Página não encontrada" });
    }
    if (page.status !== "published") return res.status(403).json({ error: "Página indisponível para tracking" });
    if (
      shouldEnforceComplianceServeBlock({
        gate: page.complianceGate,
        pageType: page.type,
      })
    ) {
      return res.status(403).json({ error: "Página indisponível por conformidade" });
    }
    const accessCheck = await validateOwnerCanTrack(page.userId);
    if (!accessCheck.ok) return res.status(accessCheck.status).json({ error: accessCheck.message });

    // Worker autenticado: IP do visitante (não o egress CF→Railway).
    const ip = visitorIpFromTrustedTrackEdge(req) || extractClientIp(req);
    const userAgent = req.headers["user-agent"] || "";
    const guard = await enforceTrackingRules({
      ownerUserId: page.userId,
      presellPageId: presell_id,
      ip,
      userAgent,
      headers: req.headers as Record<string, string | string[] | undefined>,
      channel: "api_click",
      recordedEventType: "click",
      skipRateLimit: true,
    });
    if (!guard.ok) {
      const paidProxyBypass = shouldBypassProxyBlockForPaidClick({
        guardReason: guard.reason,
        gclid,
        gbraid,
        wbraid,
        msclkid,
        fbclid,
        ttclid,
        gad_source: bodyGadSource,
      });
      if (!paidProxyBypass) {
        return res.status(guard.status).json({ error: guard.error });
      }
      console.info("[track.click] proxy bypass com click-id pago", {
        presellId: presell_id,
        reason: guard.reason,
        ip,
      });
    }

    const seen = visitorClickPlace(req, ip);
    const fromEdge = requestFromTrustedTrackEdge(req);
    const cfCountry = fromEdge ? cloudflareVisitorCountryFromRequest(req) : null;
    const clickCountry = cfCountry ?? seen.country;
    const clickCountryMeta = cfCountry
      ? countrySourceMeta("cloudflare")
      : seen.countryMeta;
    const { device, botMeta } = deviceAndBotMeta(userAgent, { headers: req.headers as Record<string, string | string[] | undefined>, ip });

    const resolvedOffer = resolveEffectiveOfferForPresell({
      offer: page.offer ?? null,
      content: page.content,
      tracking: page.tracking,
    });
    const configuredOffer = resolvedOffer.ok ? resolvedOffer.destination : "";
    const redirectTo =
      redirectToRaw &&
      configuredOffer &&
      isRedirectAllowedForEffectiveOffer(
        redirectToRaw,
        configuredOffer,
        resolvedOffer.ok ? resolvedOffer.backupDestination : null,
        resolvedOffer.ok ? resolvedOffer.alternateDestinations : null,
      )
        ? redirectToRaw.trim()
        : configuredOffer || undefined;

    let rotatorParentMeta: Record<string, unknown> = {};
    let parentMetadata: unknown = null;
    if (parentClickIdRaw) {
      const parentEv = await systemPrisma.trackingEvent.findFirst({
        where: { id: parentClickIdRaw, eventType: "click" },
        select: { id: true, userId: true, metadata: true },
      });
      if (parentEv && parentEv.userId === page.userId) {
        parentMetadata = parentEv.metadata;
        rotatorParentMeta = { parent_click_id: parentEv.id };
        const linked = rotatorMetaFromParentClick({
          parentId: parentEv.id,
          parentUserId: parentEv.userId,
          ownerUserId: page.userId,
          parentMetadata: parentEv.metadata,
        });
        if (linked) {
          rotatorParentMeta = {
            ...rotatorParentMeta,
            parent_rotator_click_id: linked.parent_rotator_click_id,
            rotator_id: linked.rotator_id,
            ...(linked.rotator_arm_id ? { rotator_arm_id: linked.rotator_arm_id } : {}),
          };
        }
      }
    }
    const adIds = fillMissingAdClickIds(
      {
        gclid: cleanAdClickId(gclid),
        gbraid: cleanAdClickId(gbraid),
        wbraid: cleanAdClickId(wbraid),
        msclkid: cleanAdClickId(msclkid),
        fbclid: cleanAdClickId(fbclid),
        ttclid: cleanAdClickId(ttclid),
      },
      parentMetadata,
    );
    const clickTraffic = hopTrafficSource({ source, medium, ...adIds });

    const click = await systemPrisma.$transaction(async (tx) => {
      const ev = await tx.trackingEvent.create({
        data: {
          userId: page.userId,
          presellPageId: presell_id,
          eventType: "click",
          source: clickTraffic.source,
          medium: clickTraffic.medium,
          campaign,
          referrer,
          country: clickCountry ?? undefined,
          ipAddress: ip,
          userAgent,
          device,
          metadata: {
            gclid: adIds.gclid,
            gbraid: adIds.gbraid,
            wbraid: adIds.wbraid,
            gad_source:
              typeof bodyGadSource === "string" && bodyGadSource.trim()
                ? bodyGadSource.trim()
                : undefined,
            gad_campaignid:
              typeof bodyGadCampaignId === "string" && bodyGadCampaignId.trim()
                ? bodyGadCampaignId.trim()
                : undefined,
            fbclid: adIds.fbclid,
            fbp,
            ttclid: adIds.ttclid,
            msclkid: adIds.msclkid,
            utm_term,
            utm_content,
            utm_source: hopTrafficSource({ source: utm_source ?? source }).source,
            source: clickTraffic.source,
            medium: clickTraffic.medium,
            campaign,
            ...(redirectTo ? { redirect_to: redirectTo } : {}),
            ...(fromEdge ? { via_edge: true } : {}),
            ...(sub1 ? { sub1 } : {}),
            ...(sub2 ? { sub2 } : {}),
            ...(sub3 ? { sub3 } : {}),
            // Mesmo cloud/exclude_from_kpi que /track/r/ (edge worker usa este path).
            ...(seen.place ? datacenterClickMeta(ip) : reportCloudClickMeta(ip)),
            ...botMeta,
            ...clickCountryMeta,
            ...rotatorParentMeta,
          } as Prisma.InputJsonValue,
        },
      });
      await tx.presellPage.update({
        where: { id: presell_id },
        data: { clicks: { increment: 1 } },
      });
      return ev;
    });

    notifyTelegramClick(page.userId, {
      presellTitle: page.title,
      clickId: click.id,
      campaign,
    });

    res.json({ tracked: true, click_id: click.id });
  },

  async trackImpression(req: Request, res: Response) {
    const parsed = impressionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() });
    const { presell_id, referrer } = parsed.data;

    const page = await systemPrisma.presellPage.findUnique({ where: { id: presell_id } });
    if (!page) return res.status(404).json({ error: "Página não encontrada" });
    if (!(await assertPresellAllowedOnRequestHost(req, page.userId))) {
      return res.status(404).json({ error: "Página não encontrada" });
    }
    if (page.status !== "published") return res.status(403).json({ error: "Página indisponível para tracking" });
    if (
      shouldEnforceComplianceServeBlock({
        gate: page.complianceGate,
        pageType: page.type,
      })
    ) {
      return res.status(403).json({ error: "Página indisponível por conformidade" });
    }
    const accessCheck = await validateOwnerCanTrack(page.userId);
    if (!accessCheck.ok) return res.status(accessCheck.status).json({ error: accessCheck.message });

    const ip = extractClientIp(req);
    const userAgent = req.headers["user-agent"] || "";
    const guard = await enforceTrackingRules({
      ownerUserId: page.userId,
      presellPageId: presell_id,
      ip,
      userAgent,
      headers: req.headers as Record<string, string | string[] | undefined>,
      channel: "impression_api",
      recordedEventType: "other",
    });
    if (!guard.ok) {
      return res.status(guard.status).json({ error: guard.error });
    }

    const seen = visitorClickPlace(req, ip);
    const { device, botMeta } = deviceAndBotMeta(userAgent, { headers: req.headers as Record<string, string | string[] | undefined>, ip });
    const cloudMeta = seen.place ? datacenterClickMeta(ip) : reportCloudClickMeta(ip);
    const impressionMeta = { ...botMeta, ...seen.countryMeta, ...cloudMeta };

    await systemPrisma.$transaction([
      systemPrisma.trackingEvent.create({
        data: {
          userId: page.userId,
          presellPageId: presell_id,
          eventType: "impression",
          referrer,
          country: seen.country ?? undefined,
          ipAddress: ip,
          userAgent,
          device,
          metadata: Object.keys(impressionMeta).length ? (impressionMeta as Prisma.InputJsonValue) : undefined,
        },
      }),
      systemPrisma.presellPage.update({
        where: { id: presell_id },
        data: { impressions: { increment: 1 } },
      }),
    ]);

    res.json({ tracked: true });
  },

  async trackEvent(req: Request, res: Response) {
    const parsed = eventSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() });
    const {
      presell_id,
      event_type,
      metadata,
      value,
      currency,
      transaction_id,
      gclid,
      gbraid,
      wbraid,
      gad_source,
      gad_campaignid,
      fbclid,
      ttclid,
      msclkid,
      source,
      medium,
      campaign,
      referrer,
    } = parsed.data;

    if (isForbiddenPublicTrackEventType(event_type)) {
      return res.status(403).json({
        error:
          "POST /track/event só aceita pageview/impression. Cliques passam pelo hop /track/r/; vendas e leads pelo postback da rede ou Integrações.",
      });
    }

    const page = await systemPrisma.presellPage.findUnique({ where: { id: presell_id } });
    if (!page) return res.status(404).json({ error: "Página não encontrada" });
    if (!(await assertPresellAllowedOnRequestHost(req, page.userId))) {
      return res.status(404).json({ error: "Página não encontrada" });
    }
    if (page.status !== "published") return res.status(403).json({ error: "Página indisponível para tracking" });
    if (
      shouldEnforceComplianceServeBlock({
        gate: page.complianceGate,
        pageType: page.type,
      })
    ) {
      return res.status(403).json({ error: "Página indisponível por conformidade" });
    }
    const accessCheck = await validateOwnerCanTrack(page.userId);
    if (!accessCheck.ok) return res.status(accessCheck.status).json({ error: accessCheck.message });

    const evIp = extractClientIp(req);
    const evUa = req.headers["user-agent"] || "";
    const evGuard = await enforceTrackingRules({
      ownerUserId: page.userId,
      presellPageId: presell_id,
      ip: evIp,
      userAgent: evUa,
      headers: req.headers as Record<string, string | string[] | undefined>,
      channel: "track_event",
      recordedEventType: event_type === "click" ? "click" : "other",
    });
    if (!evGuard.ok) {
      return res.status(evGuard.status).json({ error: evGuard.error });
    }

    if (transaction_id) {
      const existing = await systemPrisma.trackingEvent.findFirst({
        where: {
          userId: page.userId,
          presellPageId: presell_id,
          eventType: event_type,
          metadata: { path: ["transaction_id"], equals: transaction_id },
        },
      });
      if (existing) return res.json({ tracked: true, duplicate: true });
    }

    const metaIn = (metadata || {}) as Record<string, unknown>;
    const metaStr = (k: string) => (typeof metaIn[k] === "string" ? (metaIn[k] as string) : undefined);
    const evGclid = preferCleanAdClickId(gclid, metaStr("gclid"));
    const evGbraid = preferCleanAdClickId(gbraid, metaStr("gbraid"));
    const evWbraid = preferCleanAdClickId(wbraid, metaStr("wbraid"));
    const evFbclid = preferCleanAdClickId(fbclid, metaStr("fbclid"));
    const evTtclid = preferCleanAdClickId(ttclid, metaStr("ttclid"));
    const evMsclkid = preferCleanAdClickId(msclkid, metaStr("msclkid"));
    const evGadSource = (gad_source ?? metaStr("gad_source"))?.trim() || undefined;
    const evGadCampaignId = (gad_campaignid ?? metaStr("gad_campaignid"))?.trim() || undefined;
    const evUtmTerm = realUtmDimensionBody(metaStr("utm_term"));
    const evUtmContent = realUtmDimensionBody(metaStr("utm_content"));
    const evUtmSource = metaStr("utm_source")?.trim() || undefined;
    const evUtmMedium = realUtmDimensionBody(metaStr("utm_medium")) || metaStr("utm_medium")?.trim() || undefined;
    const evUtmCampaign = realUtmDimensionBody(metaStr("utm_campaign")) || metaStr("utm_campaign")?.trim() || undefined;
    const evSource = source?.trim() || evUtmSource || undefined;
    const evMedium = medium?.trim() || evUtmMedium || undefined;
    const evCampaign = campaign?.trim() || evUtmCampaign || undefined;

    const seen = visitorClickPlace(req, evIp);
    const { device: evDevice, botMeta: evBotMeta } = deviceAndBotMeta(evUa, { headers: req.headers as Record<string, string | string[] | undefined>, ip: evIp });
    const cloudMeta = seen.place ? datacenterClickMeta(evIp) : reportCloudClickMeta(evIp);
    await systemPrisma.trackingEvent.create({
      data: {
        userId: page.userId,
        presellPageId: presell_id,
        eventType: event_type,
        source: evSource,
        medium: evMedium,
        campaign: evCampaign,
        referrer,
        country: seen.country ?? undefined,
        device: evDevice,
        metadata: compactTrackingMeta({
          ...metaIn,
          value,
          currency: currency?.toUpperCase(),
          transaction_id,
          /** O embed envia os click IDs dentro de `metadata`; vazio ou macro no topo não apaga o id real. */
          gclid: evGclid,
          gbraid: evGbraid,
          wbraid: evWbraid,
          gad_source: evGadSource,
          gad_campaignid: evGadCampaignId,
          fbclid: evFbclid,
          ttclid: evTtclid,
          msclkid: evMsclkid,
          utm_term: evUtmTerm,
          utm_content: evUtmContent,
          ...evBotMeta,
          ...seen.countryMeta,
          ...cloudMeta,
        }) as Prisma.InputJsonValue,
        ipAddress: evIp,
        userAgent: evUa,
      },
    });

    res.json({ tracked: true });
  },

  async postbackGoogleAds(req: Request, res: Response) {
    const auth = resolveAdsPostbackAuth(req, process.env.GOOGLE_POSTBACK_TOKEN);
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const tokenUserId = auth.userId;

    const parsed = z.object({
      presell_id: z.string().optional(),
      presell_slug: z.string().optional(),
      gclid: z.string().min(1),
      conversion_name: z.string().optional(),
      value: z.coerce.number().nonnegative().default(0),
      currency: z.string().min(3).max(3).default("USD"),
      transaction_id: z.string().optional(),
      source: z.string().optional(),
      medium: z.string().optional(),
      campaign: z.string().optional(),
      user_id: z.string().optional(),
    }).refine((data) => !!data.presell_id || !!data.presell_slug, {
      message: "presell_id ou presell_slug é obrigatório",
      path: ["presell_id"],
    }).safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const page = await systemPrisma.presellPage.findFirst({
      where: {
        userId: tokenUserId,
        ...(data.presell_id ? { id: data.presell_id } : { slug: data.presell_slug }),
      },
    });
    if (!page) return res.status(404).json({ error: "Página não encontrada" });
    if (page.userId !== tokenUserId) return res.status(403).json({ error: "Postback não autorizado para esta página" });

    const postbackIp = extractClientIp(req);
    const postbackSeen = visitorClickPlace(req, postbackIp);
    const postbackUa = req.headers["user-agent"] || "";
    const orderIdForGoogle = adsPostbackOrderId(data.transaction_id, data.gclid, data.conversion_name);
    const clickId = await findClickIdByAdClickParam({
      userId: page.userId,
      presellPageId: page.id,
      param: "gclid",
      value: data.gclid,
    });
    const ledger = await upsertConversionFromAdsPostback({
      userId: page.userId,
      presellId: page.id,
      clickId,
      amount: data.value,
      currency: data.currency,
      campaign: data.campaign,
      origin: "google_ads",
      transactionId: orderIdForGoogle,
      adClickId: data.gclid,
      conversionName: data.conversion_name,
    });
    if (ledger.duplicate) {
      const prev = await systemPrisma.conversion.findUnique({
        where: { id: ledger.conversionId },
        select: { googleAdsSync: true },
      });
      if (prev?.googleAdsSync !== "failed") {
        await logPostback({
          userId: page.userId,
          presellPageId: page.id,
          platform: "google_ads",
          status: "duplicate",
          message: "Evento duplicado (mesmo transaction_id / gclid)",
          payload: req.body,
        });
        return res.json({ tracked: true, duplicate: true, conversion_id: ledger.conversionId });
      }
    } else {
      await systemPrisma.$transaction([
        systemPrisma.trackingEvent.create({
          data: {
            userId: page.userId,
            presellPageId: page.id,
            eventType: "conversion",
            source: data.source || "google_ads",
            medium: data.medium || "cpc",
            campaign: data.campaign,
            country: postbackSeen.country ?? undefined,
            ipAddress: postbackIp,
            userAgent: postbackUa,
            device: detectDevice(postbackUa),
            metadata: {
              gclid: data.gclid,
              conversion_name: data.conversion_name,
              value: data.value,
              currency: data.currency.toUpperCase(),
              transaction_id: data.transaction_id,
              postback_origin: "google_ads",
              conversion_id: ledger.conversionId,
              ledger: "unified_ads_postback",
              ...postbackSeen.countryMeta,
            } as Prisma.InputJsonValue,
          },
        }),
        systemPrisma.presellPage.update({
          where: { id: page.id },
          data: { conversions: { increment: 1 } },
        }),
      ]);
    }

    let upload: { attempted: boolean; ok: boolean; error?: string } = {
      attempted: false,
      ok: false,
      error: "not_started",
    };
    try {
      upload = await syncDirectGclidConversionToGoogleAds({
        userId: page.userId,
        presellPageId: page.id,
        gclid: data.gclid,
        conversionValue: data.value,
        currencyCode: data.currency.toUpperCase(),
        orderId: orderIdForGoogle,
        conversionDateTime: new Date(),
      });
    } catch (err) {
      console.error("[syncDirectGclidConversionToGoogleAds]", err);
      upload = {
        attempted: true,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
    await recordDirectGoogleAdsUpload(ledger.conversionId, orderIdForGoogle, upload).catch((err) =>
      console.error("[recordDirectGoogleAdsUpload]", err),
    );

    await logPostback({
      userId: page.userId,
      presellPageId: page.id,
      platform: "google_ads",
      status: upload.ok ? "success" : upload.attempted ? "error" : "success",
      message: upload.ok
        ? "Postback processado e enviado ao Google Ads"
        : upload.attempted
          ? `Postback registado; upload Google falhou: ${upload.error || "erro"}`
          : "Postback processado (upload Google Ads ainda não pronto — ligue a conta em Integrações)",
      payload: req.body,
    });

    return res.json({
      tracked: true,
      google_ads_upload_attempted: upload.attempted,
      google_ads_upload_ok: upload.ok,
      google_ads_upload_error: upload.error ?? null,
      conversion_id: ledger.conversionId,
      conversion_created: ledger.created,
    });
  },

  async postbackMicrosoftAds(req: Request, res: Response) {
    const auth = resolveAdsPostbackAuth(
      req,
      process.env.MICROSOFT_POSTBACK_TOKEN || process.env.GOOGLE_POSTBACK_TOKEN,
    );
    if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    const tokenUserId = auth.userId;

    const parsed = z.object({
      presell_id: z.string().optional(),
      presell_slug: z.string().optional(),
      msclkid: z.string().min(1),
      conversion_name: z.string().optional(),
      value: z.coerce.number().nonnegative().default(0),
      currency: z.string().min(3).max(3).default("USD"),
      transaction_id: z.string().optional(),
      source: z.string().optional(),
      medium: z.string().optional(),
      campaign: z.string().optional(),
      user_id: z.string().optional(),
    }).refine((data) => !!data.presell_id || !!data.presell_slug, {
      message: "presell_id ou presell_slug é obrigatório",
      path: ["presell_id"],
    }).safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: "Payload inválido", details: parsed.error.flatten() });
    }

    const data = parsed.data;
    const page = await systemPrisma.presellPage.findFirst({
      where: {
        userId: tokenUserId,
        ...(data.presell_id ? { id: data.presell_id } : { slug: data.presell_slug }),
      },
    });
    if (!page) return res.status(404).json({ error: "Página não encontrada" });
    if (page.userId !== tokenUserId) return res.status(403).json({ error: "Postback não autorizado para esta página" });

    const msIp = extractClientIp(req);
    const msSeen = visitorClickPlace(req, msIp);
    const msUa = req.headers["user-agent"] || "";
    const orderIdForMs = adsPostbackOrderId(data.transaction_id, data.msclkid, data.conversion_name);
    const clickId = await findClickIdByAdClickParam({
      userId: page.userId,
      presellPageId: page.id,
      param: "msclkid",
      value: data.msclkid,
    });
    const ledger = await upsertConversionFromAdsPostback({
      userId: page.userId,
      presellId: page.id,
      clickId,
      amount: data.value,
      currency: data.currency,
      campaign: data.campaign,
      origin: "microsoft_ads",
      transactionId: orderIdForMs,
      adClickId: data.msclkid,
      conversionName: data.conversion_name,
    });
    if (ledger.duplicate) {
      const prev = await systemPrisma.conversion.findUnique({
        where: { id: ledger.conversionId },
        select: { microsoftAdsSync: true },
      });
      if (prev?.microsoftAdsSync !== "failed") {
        await logPostback({
          userId: page.userId,
          presellPageId: page.id,
          platform: "microsoft_ads",
          status: "duplicate",
          message: "Evento duplicado (mesmo transaction_id / msclkid)",
          payload: req.body,
        });
        return res.json({ tracked: true, duplicate: true, conversion_id: ledger.conversionId });
      }
    } else {
      await systemPrisma.$transaction([
        systemPrisma.trackingEvent.create({
          data: {
            userId: page.userId,
            presellPageId: page.id,
            eventType: "conversion",
            source: data.source || "microsoft_ads",
            medium: data.medium || "cpc",
            campaign: data.campaign,
            country: msSeen.country ?? undefined,
            ipAddress: msIp,
            userAgent: msUa,
            device: detectDevice(msUa),
            metadata: {
              msclkid: data.msclkid,
              conversion_name: data.conversion_name,
              value: data.value,
              currency: data.currency.toUpperCase(),
              transaction_id: data.transaction_id,
              postback_origin: "microsoft_ads",
              conversion_id: ledger.conversionId,
              ledger: "unified_ads_postback",
              ...msSeen.countryMeta,
            } as Prisma.InputJsonValue,
          },
        }),
        systemPrisma.presellPage.update({
          where: { id: page.id },
          data: { conversions: { increment: 1 } },
        }),
      ]);
    }

    let upload: { attempted: boolean; ok: boolean; error?: string } = {
      attempted: false,
      ok: false,
      error: "not_started",
    };
    try {
      upload = await syncDirectMsclkidConversionToMicrosoftAds({
        userId: page.userId,
        presellPageId: page.id,
        msclkid: data.msclkid,
        conversionValue: data.value,
        currencyCode: data.currency.toUpperCase(),
        orderId: orderIdForMs,
        conversionDateTime: new Date(),
        conversionName: data.conversion_name,
      });
    } catch (err) {
      console.error("[syncDirectMsclkidConversionToMicrosoftAds]", err);
      upload = {
        attempted: true,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
    await recordDirectMicrosoftAdsUpload(ledger.conversionId, orderIdForMs, upload).catch((err) =>
      console.error("[recordDirectMicrosoftAdsUpload]", err),
    );

    await logPostback({
      userId: page.userId,
      presellPageId: page.id,
      platform: "microsoft_ads",
      status: upload.ok ? "success" : upload.attempted ? "error" : "success",
      message: upload.ok
        ? "Postback processado e enviado ao Microsoft Ads"
        : upload.attempted
          ? `Postback registado; upload Microsoft falhou: ${upload.error || "erro"}`
          : "Postback processado (upload Microsoft Ads ainda não pronto — ligue a conta em Integrações)",
      payload: req.body,
    });

    return res.json({
      tracked: true,
      microsoft_ads_upload_attempted: upload.attempted,
      microsoft_ads_upload_ok: upload.ok,
      microsoft_ads_upload_error: upload.error ?? null,
      conversion_id: ledger.conversionId,
      conversion_created: ledger.created,
    });
  },

  /**
   * Debug do fluxo Google Ads → `/track/r/` → hoplink (sem gravar clique).
   * Ex.: GET /track/debug/ads-flow/:presellId?gad_source=1&gclid=teste_google_123&dry_run=1
   */
  async debugAdsFlow(req: Request, res: Response) {
    if (!req.user?.userId) return res.status(401).json({ error: "Não autenticado" });
    const userId = billingUserId(req);
    const presellId = req.params.presellId;
    if (!z.string().uuid().safeParse(presellId).success) {
      return res.status(400).json({ error: "presellId inválido (UUID)" });
    }
    const parsed = redirectSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        error: "Parâmetros inválidos",
        details: parsed.error.flatten(),
        hint: "Use ?gad_source=1&gclid=teste_google_123 (e opcionalmente &to=https://…)",
      });
    }
    const q = parsed.data;
    let page: {
      id: string;
      title: string;
      status: string;
      userId: string;
      content: unknown;
      tracking: unknown;
      settings: unknown;
      offer?: LinkedOfferSnapshot | null;
    } | null = null;
    try {
      page = await systemPrisma.presellPage.findFirst({
        where: { id: presellId, userId },
        select: {
          id: true,
          title: true,
          status: true,
          userId: true,
          content: true,
          tracking: true,
          settings: true,
          offer: {
            select: {
              id: true,
              hoplinkUrl: true,
              backupHoplinkUrl: true,
              network: true,
              validationStatus: true,
              isActive: true,
            },
          },
        },
      });
    } catch (e) {
      if (
        !(e instanceof Prisma.PrismaClientKnownRequestError) ||
        (e.code !== "P2021" && e.code !== "P2022")
      ) {
        throw e;
      }
      page = await systemPrisma.presellPage.findFirst({
        where: { id: presellId, userId },
        select: {
          id: true,
          title: true,
          status: true,
          userId: true,
          content: true,
          tracking: true,
          settings: true,
        },
      });
    }
    if (!page) return res.status(404).json({ error: "Presell não encontrada" });

    const resolvedOffer = resolveEffectiveOfferForPresell({
      offer: page.offer ?? null,
      content: page.content,
      tracking: page.tracking,
    });
    const configuredOffer = resolvedOffer.ok ? resolvedOffer.destination : "";
    const toCandidate =
      (typeof q.to === "string" && q.to.trim() && q.to !== "#" ? q.to.trim() : "") || configuredOffer;
    const toAllowed = toCandidate && configuredOffer
      ? isRedirectAllowedForEffectiveOffer(
          toCandidate,
          configuredOffer,
          resolvedOffer.ok ? resolvedOffer.backupDestination : null,
          resolvedOffer.ok ? resolvedOffer.alternateDestinations : null,
        )
      : false;
    const adIds = {
      gclid: cleanAdClickId(q.gclid),
      gbraid: cleanAdClickId(q.gbraid),
      wbraid: cleanAdClickId(q.wbraid),
      msclkid: cleanAdClickId(q.msclkid),
      fbclid: cleanAdClickId(q.fbclid),
      ttclid: cleanAdClickId(q.ttclid),
    };
    const gadSource =
      typeof q.gad_source === "string" && q.gad_source.trim() ? q.gad_source.trim() : undefined;
    const gadCampaignId =
      typeof q.gad_campaignid === "string" && q.gad_campaignid.trim()
        ? q.gad_campaignid.trim()
        : undefined;

    const sampleClickId = "00000000-0000-4000-8000-000000000001";
    const offerNetwork = await affiliateNetworkForRedirect({
      queryNetwork: q.network,
      userId: page.userId,
      presellId: page.id,
      offerNetwork: resolvedOffer.ok ? resolvedOffer.network : null,
    });
    const landed = toCandidate
      ? forwardAdQueryToUrl(toCandidate, {
          ...adIds,
          utm_source: q.utm_source ?? q.source,
          utm_medium: q.utm_medium ?? q.medium,
          utm_campaign: q.utm_campaign ?? q.campaign,
          utm_term: realUtmDimensionBody(q.utm_term),
          utm_content: realUtmDimensionBody(q.utm_content),
        })
      : "";
    const forwardPreview = hopOfferForwardParams(req.query as Record<string, unknown>, page.settings, {
      sub1: q.sub1,
      sub2: q.sub2,
    });
    const finalOfferPreview = landed
      ? forwardAdQueryToUrl(appendClickIdToAffiliateUrl(landed, sampleClickId, offerNetwork), forwardPreview)
      : "";

    const proxyBypass = shouldBypassProxyBlockForPaidClick({
      guardReason: "proxy_blocked",
      ...adIds,
      gad_source: gadSource,
    });

    const dryRun = String(req.query.dry_run ?? "1") !== "0";
    const usableTrackBase = await usableTrackApiBaseForUser(req, page.userId);
    const liveTrackUrl = (() => {
      if (!usableTrackBase) return null;
      try {
        const base = usableTrackBase.replace(/\/+$/, "");
        const u = new URL(`${base}/track/r/${page.id}`);
        if (toCandidate) u.searchParams.set("to", toCandidate);
        for (const [k, v] of Object.entries({
          gad_source: gadSource,
          gad_campaignid: gadCampaignId,
          gclid: adIds.gclid,
          gbraid: adIds.gbraid,
          wbraid: adIds.wbraid,
          msclkid: adIds.msclkid,
          fbclid: adIds.fbclid,
          ttclid: adIds.ttclid,
          utm_source: q.utm_source ?? q.source,
          utm_medium: q.utm_medium ?? q.medium,
          utm_campaign: q.utm_campaign ?? q.campaign,
        })) {
          if (v) u.searchParams.set(k, v);
        }
        for (const [k, v] of Object.entries(forwardPreview)) {
          if (!u.searchParams.has(k)) u.searchParams.set(k, v);
        }
        return u.toString();
      } catch {
        return null;
      }
    })();

    return res.json({
      ok: Boolean(configuredOffer && toAllowed && finalOfferPreview),
      dry_run: dryRun,
      presell: {
        id: page.id,
        title: page.title,
        status: page.status,
      },
      google_ads_params: {
        gad_source: gadSource ?? null,
        gad_campaignid: gadCampaignId ?? null,
        gclid: adIds.gclid ?? null,
        gbraid: adIds.gbraid ?? null,
        wbraid: adIds.wbraid ?? null,
        cleaned_macros_dropped: {
          gclid: Boolean(q.gclid && !adIds.gclid),
          gbraid: Boolean(q.gbraid && !adIds.gbraid),
          wbraid: Boolean(q.wbraid && !adIds.wbraid),
        },
      },
      offer: {
        offer_id: resolvedOffer.ok ? resolvedOffer.offerId : page.offer?.id ?? null,
        source: resolvedOffer.ok ? resolvedOffer.source : resolvedOffer.reason,
        configured: configuredOffer || null,
        requested_to: typeof q.to === "string" ? q.to : null,
        to_used: toCandidate || null,
        to_allowed: toAllowed,
        network: offerNetwork,
      },
      guards: {
        proxy_bypass_if_blockProxyClicks: proxyBypass,
        note:
          "Se blockProxyClicks estiver activo e o IP for marcado como proxy/VPN, o hop só continua com gclid/wbraid/gbraid reais ou gad_source.",
      },
      preview: {
        landed_with_ads_params: landed || null,
        final_affiliate_url_with_click_id: finalOfferPreview || null,
        sample_click_id: sampleClickId,
      },
      test: {
        live_redirect_url: liveTrackUrl,
        how_to:
          "Abra live_redirect_url no browser (grava clique real). Ou simule a lander: /p/{id}?gad_source=1&gclid=teste_google_123 e clique num CTA.",
      },
    });
  },

  async lookupGclid(req: Request, res: Response) {
    const gclid = req.params.gclid;
    if (!req.user?.userId) return res.status(401).json({ error: "Não autenticado" });
    const userId = billingUserId(req);

    const event = await prisma.trackingEvent.findFirst({
      where: {
        userId,
        metadata: { path: ["gclid"], equals: gclid },
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        campaign: true,
        source: true,
        medium: true,
        createdAt: true,
        metadata: true,
      },
    });

    if (!event) return res.status(404).json({ error: "GCLID não encontrado" });

    const metadata = (event.metadata || {}) as Record<string, unknown>;
    return res.json({
      id: event.id,
      campaign: event.campaign,
      source: event.source,
      medium: event.medium,
      created_at: event.createdAt.toISOString(),
      gclid,
      utm_term: metadata.utm_term || null,
      utm_content: metadata.utm_content || null,
    });
  },

  /** Script leve para pageview em presells hospedadas em `/p/{uuid}` (async-safe). */
  serveClickoraEmbed(_req: Request, res: Response) {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    /** Cache curto: correção de embed (CORS/gclid) chega rápido aos visitantes Ads. */
    res.setHeader("Cache-Control", "public, max-age=300, stale-while-revalidate=3600");
    res.setHeader("Access-Control-Allow-Origin", "*");
    return res.send(CLICKORA_EMBED_JS);
  },

  /**
   * Importa conversões a partir de CSV (ex.: Google Ads offline).
   * Corpo: texto CSV. Coluna de GCLID detectada pelo cabeçalho ou primeira coluna.
   * Fonte canónica: cria `Conversion` (externalOrderId = offline_csv:csv_gclid:…).
   * TrackingEvent(conversion) fica só como telemetria alinhada — não alimenta receita.
   */
  async conversionsCsv(req: Request, res: Response) {
    const token = req.query.token?.toString();
    const decoded = token ? verifyPostbackToken(token) : null;
    if (!decoded) return res.status(401).json({ error: "Token inválido ou ausente" });

    const userId = decoded.userId;
    const raw = typeof req.body === "string" ? req.body : "";
    if (!raw.trim()) return res.status(400).json({ error: "Corpo CSV vazio" });

    const rows = parseCsvSimple(raw);
    if (rows.length === 0) return res.status(400).json({ error: "Nenhuma linha no CSV" });

    const header = rows[0].map((c) => c.toLowerCase().replace(/"/g, "").trim());
    const hasHeader = header.some((h) => /gclid|google click id|click id/.test(h));
    let gclidCol = header.findIndex((h) => h === "gclid" || h.includes("google click id") || h === "click id");
    if (gclidCol < 0) gclidCol = 0;

    let valueCol = header.findIndex((h) =>
      /conversion value|conv\. value|value|valor/.test(h),
    );
    if (valueCol < 0) valueCol = 1;

    const CSV_MAX_ROWS = Math.max(100, Number(process.env.TRACK_CSV_MAX_ROWS ?? 5_000));
    const dataRowsAll = hasHeader ? rows.slice(1) : rows;
    const truncated = dataRowsAll.length > CSV_MAX_ROWS;
    const dataRows = truncated ? dataRowsAll.slice(0, CSV_MAX_ROWS) : dataRowsAll;

    type ParsedRow = { gclid: string; numVal: number };
    const parsed: ParsedRow[] = [];
    let skipped = 0;
    const seenGclidInFile = new Set<string>();

    for (const row of dataRows) {
      const gclid = (row[gclidCol] || "").replace(/^"|"$/g, "").trim();
      if (!gclid) {
        skipped++;
        continue;
      }
      if (seenGclidInFile.has(gclid)) {
        skipped++;
        continue;
      }
      seenGclidInFile.add(gclid);
      const rawVal = row[valueCol]?.replace(/^"|"$/g, "").trim() ?? "";
      const value = Number.parseFloat(rawVal.replace(",", "."));
      parsed.push({ gclid, numVal: Number.isFinite(value) ? value : 0 });
    }

    if (parsed.length === 0) {
      return res.json({ ok: true, imported: 0, skipped, truncated, max_rows: CSV_MAX_ROWS });
    }

    const gclids = parsed.map((p) => p.gclid);

    type ClickRow = {
      clickId: string;
      presellPageId: string | null;
      campaign: string | null;
      referrer: string | null;
      gclid: string;
    };
    const clickRows = await systemPrisma.$queryRaw<ClickRow[]>(Prisma.sql`
      SELECT DISTINCT ON (metadata->>'gclid')
        id AS "clickId",
        presell_page_id AS "presellPageId",
        campaign,
        referrer,
        metadata->>'gclid' AS gclid
      FROM tracking_events
      WHERE user_id = ${userId}
        AND event_type = 'click'
        AND metadata->>'gclid' IN (${Prisma.join(gclids)})
      ORDER BY metadata->>'gclid', created_at DESC
    `);
    const clickByGclid = new Map(clickRows.filter((c) => c.gclid).map((c) => [c.gclid, c]));

    const pageIds = [
      ...new Set(
        clickRows.map((c) => c.presellPageId).filter((id): id is string => Boolean(id)),
      ),
    ];
    const pages =
      pageIds.length === 0
        ? []
        : await systemPrisma.presellPage.findMany({
            where: { id: { in: pageIds } },
            select: { id: true, userId: true, status: true },
          });
    const pageById = new Map(pages.map((p) => [p.id, p]));

    const accessCheck = await validateOwnerCanTrack(userId);
    if (!accessCheck.ok) {
      return res.status(accessCheck.status).json({ error: accessCheck.message });
    }

    const externalIds = parsed.map((p) => offlineCsvExternalOrderId(p.gclid));
    const existingConversions = await systemPrisma.conversion.findMany({
      where: { userId, externalOrderId: { in: externalIds } },
      select: { externalOrderId: true },
    });
    const existingExternal = new Set(
      existingConversions.map((r) => r.externalOrderId).filter((x): x is string => Boolean(x)),
    );

    const csvIp = extractClientIp(req);
    const csvSeen = visitorClickPlace(req, csvIp);
    const csvUa = req.headers["user-agent"] || "";
    const device = detectDevice(csvUa);

    type PendingImport = {
      gclid: string;
      numVal: number;
      clickId: string;
      presellPageId: string;
      campaign: string | null;
      referrer: string | null;
      transaction_id: string;
    };
    const pending: PendingImport[] = [];

    for (const row of parsed) {
      const click = clickByGclid.get(row.gclid);
      if (!click?.presellPageId || !click.clickId) {
        skipped++;
        continue;
      }
      const page = pageById.get(click.presellPageId);
      if (!page || page.status !== "published" || page.userId !== userId) {
        skipped++;
        continue;
      }
      const externalOrderId = offlineCsvExternalOrderId(row.gclid);
      if (existingExternal.has(externalOrderId)) {
        skipped++;
        continue;
      }
      existingExternal.add(externalOrderId);
      pending.push({
        gclid: row.gclid,
        numVal: row.numVal,
        clickId: click.clickId,
        presellPageId: click.presellPageId,
        campaign: click.campaign,
        referrer: click.referrer,
        transaction_id: offlineCsvTelemetryTransactionId(row.gclid),
      });
    }

    if (pending.length === 0) {
      return res.json({
        ok: true,
        imported: 0,
        skipped,
        truncated,
        max_rows: CSV_MAX_ROWS,
        ledger: "conversion",
      });
    }

    let imported = 0;
    await systemPrisma.$transaction(async (tx) => {
      const eventsData: Prisma.TrackingEventCreateManyInput[] = [];
      const logsData: Prisma.PostbackLogCreateManyInput[] = [];
      const increments = new Map<string, number>();

      for (const row of pending) {
        const upserted = await upsertConversionFromOfflineCsv({
          userId,
          presellId: row.presellPageId,
          clickId: row.clickId,
          amount: row.numVal,
          currency: "USD",
          campaign: row.campaign,
          gclid: row.gclid,
          tx,
        });
        if (upserted.duplicate) {
          skipped++;
          continue;
        }
        imported++;
        eventsData.push({
          userId,
          presellPageId: row.presellPageId,
          eventType: "conversion",
          source: "google_ads",
          medium: "offline_csv",
          campaign: row.campaign,
          referrer: row.referrer,
          country: csvSeen.country ?? undefined,
          ipAddress: csvIp,
          userAgent: csvUa,
          device,
          metadata: {
            gclid: row.gclid,
            value: row.numVal,
            currency: "USD",
            transaction_id: row.transaction_id,
            conversion_id: upserted.conversionId,
            postback_origin: "offline_csv",
            ledger: "telemetry_only",
            ...csvSeen.countryMeta,
          } as Prisma.InputJsonValue,
        });
        logsData.push({
          userId,
          presellPageId: row.presellPageId,
          platform: "google_ads_csv",
          status: "success",
          message: "Conversão importada do CSV (ledger Conversion)",
          payload: {
            gclid: row.gclid,
            value: row.numVal,
            conversion_id: upserted.conversionId,
          } as Prisma.InputJsonValue,
        });
        increments.set(row.presellPageId, (increments.get(row.presellPageId) || 0) + 1);
      }

      if (eventsData.length > 0) {
        await tx.trackingEvent.createMany({ data: eventsData });
      }
      for (const [pageId, n] of increments) {
        await tx.presellPage.update({
          where: { id: pageId },
          data: { conversions: { increment: n } },
        });
      }
      if (logsData.length > 0) {
        await tx.postbackLog.createMany({ data: logsData });
      }
    });

    return res.json({
      ok: true,
      imported,
      skipped,
      truncated,
      max_rows: CSV_MAX_ROWS,
      ledger: "conversion",
    });
  },

  /** GET com ?token= — confirma que o token é válido (abrir no browser ou curl -G). A importação continua a ser POST. */
  async conversionsCsvPing(req: Request, res: Response) {
    const token = req.query.token?.toString();
    const decoded = token ? verifyPostbackToken(token) : null;
    if (!decoded) return res.status(401).json({ error: "Token inválido ou ausente" });

    return res.json({
      ok: true,
      message: "Token válido. Para importar conversões, usa POST com o corpo em texto CSV para este mesmo URL.",
      import_method: "POST",
      content_types: ["text/csv", "application/csv", "text/plain"],
    });
  },

  async getPostbackTemplates(req: Request, res: Response) {
    if (!req.user?.userId) return res.status(401).json({ error: "Não autenticado" });
    if (await denyIfCannotReadIntegrationSecrets(req, res)) return;
    const userId = billingUserId(req);

    const token = createPostbackToken(userId);
    if (!token) {
      return res.status(503).json({ error: "JWT_SECRET não configurado no servidor." });
    }
    const apiBase = publicApiBaseFromRequest(req);

    res.json({
      token,
      endpoints: {
        google_ads: `${apiBase}/track/postback/google-ads?token=${encodeURIComponent(token)}`,
        microsoft_ads: `${apiBase}/track/postback/microsoft-ads?token=${encodeURIComponent(token)}`,
      },
      examples: {
        google_ads: {
          method: "POST",
          body: {
            presell_id: "<presell_id>",
            gclid: "<gclid>",
            value: 49.9,
            currency: "USD",
            transaction_id: "<tx_id_unico>",
          },
        },
        microsoft_ads: {
          method: "POST",
          body: {
            presell_id: "<presell_id>",
            msclkid: "<msclkid>",
            value: 49.9,
            currency: "USD",
            transaction_id: "<tx_id_unico>",
          },
        },
      },
    });
  },

  /** GET /track/tools/ip-lookup?q= — GeoLite2 (cidade, país, timezone); só IP público com entrada na base. */
  async lookupIp(req: Request, res: Response) {
    if (!req.user?.userId) return res.status(401).json({ error: "Não autenticado" });
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      return res.status(400).json({ error: "Indica um endereço IP (parâmetro q)." });
    }
    const looked = lookupIpForTools(q);
    return res.json({ ok: true, ip: q, ...looked });
  },

  async getPostbackAudit(req: Request, res: Response) {
    if (!req.user?.userId) return res.status(401).json({ error: "Não autenticado" });
    const userId = billingUserId(req);
    const limit = Math.min(Number(req.query.limit) || 20, 100);
    const platform = req.query.platform?.toString();

    const logs = await prisma.postbackLog.findMany({
      where: {
        userId,
        ...(platform ? { platform } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        platform: true,
        status: true,
        message: true,
        createdAt: true,
        presellPageId: true,
        payload: true,
      },
    });

    return res.json(
      logs.map((l) => ({
        id: l.id,
        platform: l.platform,
        status: l.status,
        message: l.message,
        created_at: l.createdAt.toISOString(),
        presell_id: l.presellPageId,
        payload: l.payload ?? {},
      })),
    );
  },

  /**
   * Destino cacheado para worker edge (Cloudflare).
   * Não redirecciona — só JSON leve para aquecer o edge.
   */
  async getEdgeDest(req: Request, res: Response) {
    /** O edge autenticado partilha IPs de saída Cloudflare entre todos os visitantes. */
    /** Soft: só aquece cache do edge — um 429 aqui não deve travar visitantes de IP partilhado (CGNAT). */
    if (!requestFromTrustedTrackEdge(req) && (await earlyTrackRateLimit(req, res, { softForOfferHop: true }))) return;
    const presellId = req.params.presellId;
    if (!presellId || !/^[0-9a-f-]{36}$/i.test(presellId)) {
      return res.status(400).json({ error: "presellId inválido" });
    }
    /** Em produção o endpoint deixa de ser world-readable: TRACK_EDGE_SHARED_SECRET ou JWT_SECRET. */
    const secret = trackEdgeSharedSecret();
    if (secret) {
      if (!requestFromTrustedTrackEdge(req)) {
        return res.status(401).json({ error: "Não autorizado" });
      }
    }
    const dest = await resolveTrackEdgeDest(presellId);
    if (!dest || dest.status !== "published") {
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(404).json({ error: "Destino indisponível" });
    }
    res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
    res.setHeader("X-Clickora-Edge-Dest", "1");
    return res.json({
      destination: dest.destination,
      status: dest.status,
      network: dest.network,
      updated_at: dest.updatedAt,
    });
  },
};

function detectDevice(ua: string): string {
  return parseUserAgent(ua).device;
}

/** Dispositivo + qualidade (bot / fraud_score) no metadata do clique. */
function deviceAndBotMeta(
  userAgent: string,
  opts?: { headers?: Record<string, string | string[] | undefined>; ip?: string },
): { device: string; botMeta: Record<string, unknown> } {
  const parsed = parseUserAgent(userAgent);
  const q = assessClickQuality({
    userAgent,
    headers: opts?.headers,
    ip: opts?.ip,
  });
  const botMeta: Record<string, unknown> = {
    fraud_score: q.fraud_score,
    fraud_flags: q.fraud_flags,
    browser: parsed.browser,
    os: parsed.os,
    device_label: formatDeviceLabel(parsed),
  };
  if (q.is_bot) {
    botMeta.is_bot = true;
    botMeta.bot_label = q.bot_label;
  }
  if (q.is_proxy_suspect) {
    botMeta.is_proxy_suspect = true;
  }
  if (q.is_bot) {
    return { device: "bot", botMeta };
  }
  return { device: parsed.device, botMeta };
}

async function validateOwnerCanTrack(userId: string): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const owner = await systemPrisma.user.findUnique({
    where: { id: userId },
    include: { subscription: { include: { plan: true } } },
  });

  if (!owner) return { ok: false, status: 404, message: "Usuário proprietário não encontrado" };
  const access = evaluateSubscriptionAccess(owner.subscription);

  if (access.shouldMarkExpired && owner.subscription && owner.subscription.status !== "expired") {
    await systemPrisma.subscription.update({
      where: { id: owner.subscription.id },
      data: { status: "expired" },
    });
  }

  if (!access.allowed) {
    return { ok: false, status: 403, message: "Assinatura do proprietário está inativa." };
  }

  if (owner.subscription?.plan.maxClicksPerMonth != null) {
    const clicksThisMonth = await cachedPlanClicksThisMonth(userId);
    /**
     * Soft-cap: nunca devolver 429 no track — ads a pagar não podem falhar no redirect.
     * O painel (click_quota) mostra overage; upgrade/alerta comercial trata o excesso.
     */
    if (clicksThisMonth >= owner.subscription.plan.maxClicksPerMonth) {
      console.warn(
        `[track] soft-cap cliques excedido user=${userId} used=${clicksThisMonth} max=${owner.subscription.plan.maxClicksPerMonth}`,
      );
    }
  }

  return { ok: true };
}

async function logPostback(params: {
  userId: string;
  presellPageId?: string;
  platform: string;
  status: string;
  message?: string;
  payload?: unknown;
}) {
  await systemPrisma.postbackLog.create({
    data: {
      userId: params.userId,
      presellPageId: params.presellPageId,
      platform: params.platform,
      status: params.status,
      message: params.message,
      payload: (params.payload || {}) as Prisma.InputJsonValue,
    },
  });
}
