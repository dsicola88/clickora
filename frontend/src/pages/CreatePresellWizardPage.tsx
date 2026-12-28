import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { APP_PAGE_SHELL } from "@/lib/appPageLayout";
import { cn } from "@/lib/utils";
import { campaignsService } from "@/services/campaignsService";
import { GoogleAdsPresellUrlBlock } from "@/components/tracking/GoogleAdsPresellUrlBlock";
import { buildGoogleAdsPresellUrlParts } from "@/lib/googleAdsPresellUrl";
import { presellService } from "@/services/presellService";
import { useCustomDomains } from "@/hooks/useCustomDomains";
import { trafficRotatorsService } from "@/services/trafficRotatorsService";
import {
  adsHostname,
  getPublicPresellFullUrl,
  isCustomDomainHttpsPendingForPresell,
  listVerifiedHostingDomains,
} from "@/lib/publicPresellOrigin";
import { resolveManualPresellVideoUrl, resolveVideoEmbedSrc } from "@/lib/youtubeEmbed";
import { PresellTypeCombobox } from "@/components/presell/PresellTypeCombobox";
import { getPresellTypeOption } from "@/lib/presellTypeOptions";
import { PRESELL_CREATION_LANGUAGES, type PresellLocaleKey } from "@/lib/presellUiStrings";
import { isDiscountPresellType, isVideoPresellType } from "@/lib/presellTypeMeta";
import { useAuth } from "@/contexts/AuthContext";
import { PresellReviewStage } from "@/components/presell/PresellReviewStage";
import {
  IMPORT_PRESENTATION_OPTIONS,
  type PresellImportPresentation,
} from "@/lib/presellImportPresentation";
import {
  PRESELL_NICHE_OPTIONS,
  applyImportedPolicyToSettings,
  presellTypeForNichePresentation,
  defaultAbPresellTypeB,
  type PresellGenerationNiche,
} from "@/lib/presellGenerationNiche";
import { buildEditablePageDocument } from "@/lib/presellVisualEdit";
import {
  defaultPresellLanguageForAdCountry,
  presellLanguageFromImport,
} from "@/lib/presellCampaignLanguage";
import { userCanAccessDpilotAds } from "@/lib/dpilotAccess";
import { dpilotAdsHandoffHref } from "@/lib/dpilotPresellHandoff";
import { buildClickoraEmbedScriptHtml } from "@/lib/clickoraEmbedScript";
import { mergeClickoraTrackingIntoHeader } from "@/lib/presellTrackingMerge";
import { resolveTrackApiBaseForExport, resolveTrackApiBaseForPanelEmbed } from "@/lib/apiOrigin";
import { defaultAffiliateDisclosureSetting } from "@/lib/presellPublicComplianceCopy";
import { sanitizeImportedPolicyUrls } from "@/lib/presellFooterPolicies";
import { readBrandKitPro } from "@/lib/brandKitPro";
import { bakeAndMaybePublishPresell } from "@/lib/publishPresellFlow";
import {
  PresellPublishReadiness,
  type PublishReadinessItem,
} from "@/components/PresellPublishReadiness";
import { buildEliteQualityBar } from "@/lib/presellEliteQuality";
import { cleanImportedSalesPageUrl, looksLikeAffiliateHopOnlyUrl } from "@/lib/presellAffiliateHop";
import { OFFER_MARKET_OPTIONS, type OfferMarketCode } from "@/lib/offerMarket";
import {
  PRESELL_EN_MARKET_PACKS,
  getPresellEnMarketPack,
  resolvePresellEnMarketPackFromCountry,
  type PresellEnMarketPackId,
} from "@/lib/presellEnMarketPacks";
import { useAppLocale } from "@/i18n/AppLocaleProvider";
import { CookieBannerStylePicker } from "@/components/presell/CookieBannerStylePicker";
import { PresellPageStylePicker } from "@/components/presell/PresellPageStylePicker";
import {
  DEFAULT_PRESELL_COOKIE_STYLE,
  type PresellCookieStyleId,
} from "@/lib/presellCookieBannerStyles";
import {
  DEFAULT_PRESELL_PAGE_STYLE,
  getPresellPageStyle,
  type PresellPageStyleId,
} from "@/lib/presellPageStyles";
import { fill } from "@/i18n";

function detectPlatform(url: string): string | null {
  const u = url.toLowerCase();
  if (u.includes("knownwalk")) return "Knownwalk (Everflow)";
  if (u.includes("digistore")) return "Digistore24";
  if (u.includes("hotmart")) return "Hotmart";
  if (u.includes("clickbank")) return "ClickBank";
  if (u.includes("buygoods") || u.includes("buy-goods")) return "BuyGoods";
  if (u.includes("smartadv")) return "SmartAdv";
  if (u.includes("maxweb") || u.includes("mwzenith")) return "MaxWeb";
  if (u.includes("mwebkivo") || u.includes("mwebinsight")) return "BuyGoods / MaxWeb";
  return null;
}

function slugFromTitle(title: string) {
  return (
    title
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48) || `presell-${Date.now().toString(36)}`
  );
}

/**
 * Fluxo: Oferta → Campanha → Tipo/idioma → Tracking → Publicar.
 * Tipos iguais ao formulário completo (cookies, desconto, VSL, etc.).
 * Opcional: A/B com 2 landers + rotador 50/50.
 */
export default function CreatePresellWizardPage() {
  const { t } = useAppLocale();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, isSuperAdmin } = useAuth();
  const canAdvertiseDpilot = userCanAccessDpilotAds(user, isSuperAdmin);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  /** Identidade real do operador — nunca inventar CNPJ/marca. */
  const [businessName, setBusinessName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [operatorDocument, setOperatorDocument] = useState("");
  /** Rodapé POLICIES — desligado por defeito (página limpa, como SuperPresell). */
  const [showAffiliateTrustFooter, setShowAffiliateTrustFooter] = useState(false);
  const [offerUrl, setOfferUrl] = useState("");
  /** Página de vendas a clonar (visual). Se vazio, usa o hoplink. */
  const [productPageUrl, setProductPageUrl] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [trafficSource, setTrafficSource] = useState("Google Ads");
  const [country, setCountry] = useState("US");
  const [language, setLanguage] = useState<PresellLocaleKey>(
    () => defaultPresellLanguageForAdCountry("US") ?? "en",
  );
  /** Pacote de mercado (US/UK/AU/CA/DE/CH/NL): país, oferta, disclosure e sugestões de pele/modo. */
  const [enMarketPackId, setEnMarketPackId] = useState<PresellEnMarketPackId | "">("US");
  /** Mercado comercial da oferta (US, CA, AU, UK) — independente de consentimento/privacidade. */
  const [offerMarket, setOfferMarket] = useState<"" | OfferMarketCode>("US");
  const [generationNiche, setGenerationNiche] = useState<PresellGenerationNiche>("black");
  /** White: essentials | firstFold | mirror — alinhado ao pack activo (US → firstFold). */
  const [whiteImportPresentation, setWhiteImportPresentation] = useState<PresellImportPresentation>(
    () => getPresellEnMarketPack("US")?.suggestedImportPresentation ?? "mirror",
  );
  const [presellType, setPresellType] = useState("cookies");
  const [enableAbTest, setEnableAbTest] = useState(false);
  /** Pacote landing (tsl) + review + advertorial — estilo SuperPresell. */
  const [enableTriplePack, setEnableTriplePack] = useState(false);
  const [abTypeB, setAbTypeB] = useState("desconto");
  const [cookiePolicyUrl, setCookiePolicyUrl] = useState("");
  /** Tipo cookies: Aceitar → oferta rastreada (opt-in; por defeito desligado). */
  const [cookieRedirectToOffer, setCookieRedirectToOffer] = useState(false);
  const [cookieBannerStyle, setCookieBannerStyle] = useState<PresellCookieStyleId>(DEFAULT_PRESELL_COOKIE_STYLE);
  /** Pele visual — inicia na sugestão do pack US (evita pack≠estilo). */
  const [pageStyle, setPageStyle] = useState<PresellPageStyleId>(
    () => getPresellEnMarketPack("US")?.suggestedPageStyle ?? DEFAULT_PRESELL_PAGE_STYLE,
  );
  /** Tipo segmentação: textos e destinos opcionais (vazio = hoplink + co_seg). */
  const [segTitle, setSegTitle] = useState("");
  const [segReviewLabel, setSegReviewLabel] = useState("");
  const [segOfficialLabel, setSegOfficialLabel] = useState("");
  const [segReviewUrl, setSegReviewUrl] = useState("");
  const [segOfficialUrl, setSegOfficialUrl] = useState("");
  const [segAllowClose, setSegAllowClose] = useState(true);
  const [minAge, setMinAge] = useState("18");
  const [manualYoutubeUrl, setManualYoutubeUrl] = useState("");
  const [campaignId, setCampaignId] = useState<string | null>(null);
  /** Vazio = domínio padrão da conta. As duas variantes A/B usam o mesmo. */
  const [customDomainId, setCustomDomainId] = useState("");
  const [presellId, setPresellId] = useState<string | null>(null);
  const [presellIdB, setPresellIdB] = useState<string | null>(null);
  const [publicUrl, setPublicUrl] = useState<string | null>(null);
  const [reviewVariant, setReviewVariant] = useState<"a" | "b">("a");
  const [rotatorAdUrl, setRotatorAdUrl] = useState<string | null>(null);
  const [genPhase, setGenPhase] = useState<"idle" | "import" | "publish" | "ab" | "rotator">("idle");
  const [mirrorFidelityOk, setMirrorFidelityOk] = useState(true);
  const [wizardReadiness, setWizardReadiness] = useState<PublishReadinessItem[]>([]);
  const [importedImageCount, setImportedImageCount] = useState(0);
  const [lastMirrorHtmlLen, setLastMirrorHtmlLen] = useState(0);

  useEffect(() => {
    const next = defaultPresellLanguageForAdCountry(country);
    if (next) setLanguage(next);
    const pack = resolvePresellEnMarketPackFromCountry(country);
    setEnMarketPackId(pack?.id ?? "");
    if (pack) setOfferMarket(pack.offerMarket);
  }, [country]);

  const applyEnMarketPack = (id: PresellEnMarketPackId) => {
    const pack = getPresellEnMarketPack(id);
    if (!pack) return;
    setEnMarketPackId(pack.id);
    setCountry(pack.marketCountry);
    setOfferMarket(pack.offerMarket);
    setLanguage(pack.language);
    setPageStyle(pack.suggestedPageStyle);
    if (generationNiche === "white") {
      setWhiteImportPresentation(pack.suggestedImportPresentation);
      setPresellType((prev) =>
        presellTypeForNichePresentation(prev, "white", pack.suggestedImportPresentation),
      );
    }
  };

  const activeEnPack = enMarketPackId ? getPresellEnMarketPack(enMarketPackId) : undefined;

  useEffect(() => {
    if (!user) return;
    const mail =
      (typeof user.sale_notify_email === "string" && user.sale_notify_email.trim()) ||
      (typeof user.email === "string" ? user.email.trim() : "");
    setContactEmail((prev) => prev || mail);
    if (generationNiche === "black") {
      const name = typeof user.name === "string" ? user.name.trim() : "";
      setBusinessName((prev) => prev || name);
    }
  }, [user, generationNiche]);

  const platform = useMemo(() => detectPlatform(offerUrl), [offerUrl]);
  const typeDetail = getPresellTypeOption(presellType);

  const { data: customDomains = [] } = useCustomDomains();

  const { data: aiQuota } = useQuery({
    queryKey: ["presell-ai-quota"],
    queryFn: async () => {
      const { data } = await presellService.getAiQuota();
      return data ?? null;
    },
    staleTime: 30_000,
  });

  const saveCampaign = useMutation({
    mutationFn: async () => {
      const { data, error } = await campaignsService.create({
        name: campaignName.trim(),
        traffic_source: trafficSource,
        country,
        language,
        offer_url: offerUrl.trim(),
        platform,
        status: "draft",
      });
      if (error || !data) throw new Error(error || t("pages.createPresell.failCreateCampaign"));
      return data;
    },
    onSuccess: (c) => {
      setCampaignId(c.id);
      void qc.invalidateQueries({ queryKey: ["campaigns"] });
      setStep(3);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const createPresell = useMutation({
    mutationFn: async () => {
      const type = presellType;
      const titleSeed = campaignName.trim() || t("pages.createPresell.defaultTitle");
      const offer = offerUrl.trim();
      /** Knownwalk/SmartAdv: se não houver sales page, o backend resolve o hop no browser (como BuyGoods). */
      const productPage = productPageUrl.trim() || offer;

      setGenPhase("import");
      const imported = await presellService.importFromUrl({
        product_url: productPage,
        language,
        affiliate_link: offer || productPage,
        generation_niche: generationNiche,
        ...(offerMarket ? { offer_market: offerMarket } : {}),
      });
      if (imported.error || !imported.data) {
        throw new Error(
          imported.error ||
            t("pages.createPresell.readProductError"),
        );
      }

      const importLanguage = presellLanguageFromImport(
        language,
        imported.data.detected_language,
        imported.data.detected_language_confidence,
      );
      if (importLanguage !== language) {
        setLanguage(importLanguage);
        const conf = imported.data.detected_language_confidence ?? "medium";
        toast.message(
          `Idioma da sales page: ${importLanguage} (detecção ${conf}). CMP e textos gerados nesse idioma.`,
          { duration: 6000 },
        );
      }

      /** Hop afiliado → sales page: preenche o 2.º campo para white/espelho nas próximas criações. */
      const resolvedSource = cleanImportedSalesPageUrl(String(imported.data.source_url || "").trim());
      if (
        !productPageUrl.trim() &&
        resolvedSource &&
        resolvedSource.replace(/\/$/, "") !== offer.replace(/\/$/, "")
      ) {
        setProductPageUrl(resolvedSource);
      }

      const buildContent = (typeForPage: string) => {
        let content: Record<string, unknown>;
        let video_url: string | null = null;
        let mirrorOk = false;
        let pageTitle = titleSeed.slice(0, 200);

        if (imported.data) {
          const data = imported.data;
          const isDiscount = isDiscountPresellType(typeForPage);
          const hasMirror =
            typeof data.import_mirror_src_doc === "string" && data.import_mirror_src_doc.length > 200;
          /** White publica o visual da origem (espelho). Black publica o artigo informativo com fotos reais. */
          mirrorOk = data.publishable === true;
          const importedTitle = String(data.title || data.product_name || "").trim();
          const titleLooksWeak =
            importedTitle.length < 3 ||
            /^(home|welcome|example domain|document|nova presell|new page)$/i.test(importedTitle);
          const resolvedTitle = titleLooksWeak ? pageTitle : importedTitle || pageTitle;
          pageTitle = resolvedTitle.slice(0, 200);
          content = {
            title: resolvedTitle,
            subtitle: data.subtitle,
            salesText: data.sales_text,
            ctaText: isDiscount ? data.official_buy_cta : data.cta_text,
            /** Hoplink do formulário primeiro — a sales page (tryvisivra…) não pode substituir o hop MaxWeb. */
            affiliateLink: offer || data.affiliate_link,
            productName: titleLooksWeak ? pageTitle : data.product_name || resolvedTitle,
            productImages: data.images,
            sourceUrl: cleanImportedSalesPageUrl(data.source_url || productPage) || productPage,
            generationNiche: data.generation_niche ?? generationNiche,
            ...(offerMarket || data.offer_market ? { offerMarket: offerMarket || data.offer_market } : {}),
            policyUrls: sanitizeImportedPolicyUrls(data.policy_urls) ?? undefined,
            storefrontTheme: data.storefront_theme,
            storefrontHeroTint: data.storefront_hero_tint,
            mirrorShowSpotlight: false,
            ...(hasMirror &&
            generationNiche === "white" &&
            (whiteImportPresentation === "mirror" || whiteImportPresentation === "firstFold")
              ? { importMirrorSrcDoc: data.import_mirror_src_doc }
              : {}),
            ...(generationNiche === "white"
              ? { importPresentation: whiteImportPresentation }
              : {}),
            ...(generationNiche === "white" && whiteImportPresentation === "essentials"
              ? { pageDocument: undefined }
              : {}),
            ...(typeof data.source_page_title === "string" && data.source_page_title.trim()
              ? { sourcePageTitle: data.source_page_title.trim() }
              : {}),
            ...(typeof data.favicon_url === "string" && data.favicon_url.trim()
              ? { faviconUrl: data.favicon_url.trim() }
              : {}),
            importMode: data.import_mode,
            ...(data.rating_from_source
              ? {
                  ratingValue: data.rating_value,
                  ratingStars: data.rating_stars ?? 5,
                  ratingFromSource: true,
                }
              : {}),
            ...(isDiscount
              ? {
                  discountHeadline: data.discount_headline || data.title,
                  ...(data.social_proof ? { socialProofLine: data.social_proof } : {}),
                  urgencyTimerSeconds: data.urgency_timer_seconds > 0 ? data.urgency_timer_seconds : 0,
                }
              : {}),
          };
          if (isVideoPresellType(typeForPage)) {
            if (data.video_url) {
              video_url = resolveVideoEmbedSrc(data.video_url) || null;
            } else if (manualYoutubeUrl.trim()) {
              const embed = resolveManualPresellVideoUrl(manualYoutubeUrl.trim());
              if (!embed) throw new Error(t("pages.createPresell.youtubeInvalid"));
              video_url = embed;
            }
          }
        }

        if (!(generationNiche === "white" && whiteImportPresentation === "essentials")) {
          content.pageDocument = buildEditablePageDocument({
            title: pageTitle,
            type: typeForPage,
            videoUrl: video_url,
            language: importLanguage,
            content,
          });
        }

        return { content, video_url, mirrorOk, pageTitle };
      };

      const operatorName =
        businessName.trim() ||
        (typeof user?.name === "string" ? user.name.trim() : "") ||
        "";
      const operatorEmail =
        contactEmail.trim() ||
        (typeof user?.sale_notify_email === "string" && user.sale_notify_email.trim()) ||
        (typeof user?.email === "string" ? user.email.trim() : "") ||
        "";
      if (
        showAffiliateTrustFooter &&
        generationNiche === "black" &&
        (!operatorName || !operatorEmail)
      ) {
        throw new Error(
          t("pages.createPresell.footerBlackRequired"),
        );
      }
      const policyFromImport = imported.data?.policy_urls;
      const identityFromSource = {
        businessName: imported.data?.source_business_name || imported.data?.product_name,
        contactEmail: imported.data?.source_contact_email,
      };
      const importedProduct = String(imported.data?.product_name || imported.data?.title || "").trim();
      const brandKit = readBrandKitPro();
      const whiteBusinessName =
        businessName.trim() ||
        brandKit.brandName.trim() ||
        identityFromSource.businessName ||
        importedProduct ||
        operatorName ||
        campaignName.trim();
      const whiteContactEmail =
        contactEmail.trim() ||
        brandKit.supportEmail.trim() ||
        identityFromSource.contactEmail ||
        operatorEmail;
      if (
        showAffiliateTrustFooter &&
        generationNiche === "white" &&
        (!whiteBusinessName || !whiteContactEmail)
      ) {
        throw new Error(
          t("pages.createPresell.footerWhiteRequired"),
        );
      }
      // Black: identidade do afiliado. White: produto + contacto real (quando o rodapé está ligado).
      const settingsBase =
        generationNiche === "black"
          ? {
              // Cookie do visitante: URL dedicada de cookies (ou vazio → /aviso-cookies). Privacidade SaaS fica em /privacidade.
              cookiePolicyUrl: cookiePolicyUrl.trim(),
              privacyPolicyUrl: cookiePolicyUrl.trim(),
              termsUrl: "/termos",
              ...(showAffiliateTrustFooter
                ? {
                    businessName: operatorName,
                    contactEmail: operatorEmail,
                    ...(operatorDocument.trim() ? { operatorDocument: operatorDocument.trim() } : {}),
                  }
                : {}),
            }
          : {
              cookiePolicyUrl: cookiePolicyUrl.trim(),
              privacyPolicyUrl: cookiePolicyUrl.trim(),
              termsUrl: "/termos",
              ...(showAffiliateTrustFooter
                ? {
                    businessName: whiteBusinessName,
                    contactEmail: whiteContactEmail,
                  }
                : {}),
            };
      const settings: Record<string, unknown> = applyImportedPolicyToSettings(
        {
          ...settingsBase,
          /** País do anúncio (passo campanha) → consent / Consent Mode na página pública. */
          ...(country.trim()
            ? { marketCountry: country.trim().toUpperCase().slice(0, 2) }
            : {}),
          showAffiliateTrustFooter,
          pageStyle,
          /** Disclosure sempre para EN US/UK/AU; com rodapé, também nos outros idiomas. */
          ...(resolvePresellEnMarketPackFromCountry(country) || showAffiliateTrustFooter
            ? {
                affiliateDisclosure: defaultAffiliateDisclosureSetting(
                  importLanguage,
                  country.trim().toUpperCase().slice(0, 2) || undefined,
                ),
              }
            : {}),
          minAge: minAge.trim() || "18",
          ...(type === "cookies" ? { cookieRedirectToOffer, cookieBannerStyle } : {}),
          ...(type === "segmentacao"
            ? {
                ...(segTitle.trim() ? { segmentationTitle: segTitle.trim() } : {}),
                ...(segReviewLabel.trim() ? { segmentationReviewLabel: segReviewLabel.trim() } : {}),
                ...(segOfficialLabel.trim()
                  ? { segmentationOfficialLabel: segOfficialLabel.trim() }
                  : {}),
                ...(segReviewUrl.trim() ? { segmentationReviewUrl: segReviewUrl.trim() } : {}),
                ...(segOfficialUrl.trim() ? { segmentationOfferUrl: segOfficialUrl.trim() } : {}),
                segmentationAllowClose: segAllowClose,
              }
            : {}),
        },
        policyFromImport,
      );
      const uid = user?.id;
      if (uid) {
        const embed = buildClickoraEmbedScriptHtml({
          apiBase: resolveTrackApiBaseForPanelEmbed(customDomains),
          userId: uid,
        });
        settings.headerCode = mergeClickoraTrackingIntoHeader(String(settings.headerCode ?? ""), embed);
      }

      const a = buildContent(type);
      const slug = `${slugFromTitle(a.pageTitle || titleSeed)}-${Date.now().toString(36).slice(-4)}`;
      const autoCampaign =
        (() => {
          try {
            const host = new URL(productPageUrl.trim() || offer).hostname.replace(/^www\./, "");
            return `${host} — ${trafficSource}`;
          } catch {
            return "";
          }
        })();
      if (
        campaignId &&
        a.pageTitle &&
        (campaignName.trim() === autoCampaign || /^.+\s—\s(Google Ads|Meta Ads|TikTok Ads|Native|Email|Outra)$/i.test(campaignName.trim()))
      ) {
        setCampaignName(a.pageTitle);
        void campaignsService.update(campaignId, { name: a.pageTitle }).catch(() => undefined);
      }
      setGenPhase("publish");
      /** Cria em draft → bake CTAs com id real → publica se readiness OK. */
      const { data: pageA, error: errA } = await presellService.create({
        title: a.pageTitle,
        slug,
        type,
        language: importLanguage,
        status: "draft",
        video_url: a.video_url,
        tracking: {
          offerUrl: offer,
          affiliateNetwork: platform ?? undefined,
        },
        content: a.content,
        settings,
        ...(customDomainId ? { custom_domain_id: customDomainId } : {}),
      } as never);
      if (errA || !pageA) throw new Error(errA || t("pages.createPresell.failCreatePresell"));

      const publicUrlA = getPublicPresellFullUrl(customDomains, pageA.custom_domain_id ?? null, pageA);
      const pubA = await bakeAndMaybePublishPresell({
        page: pageA,
        content: a.content as Record<string, unknown>,
        affiliateLink: String((a.content as Record<string, unknown>).affiliateLink || offer),
        wantPublished: a.mirrorOk,
        publicUrl: publicUrlA,
        trackApiBase: resolveTrackApiBaseForExport(customDomains, publicUrlA),
        customDomainHttpsPending: isCustomDomainHttpsPendingForPresell(
          customDomains,
          pageA.custom_domain_id ?? null,
        ),
      });
      const pageALive = pubA.page;
      const complianceBlocked = pubA.complianceBlocked;
      const readinessBlocked = pubA.readinessBlocked;
      if (pubA.block && a.mirrorOk) {
        toast.warning(fill(t("pages.createPresell.toastDraftBlock"), { label: pubA.block.label, hint: pubA.block.hint || "" }).trim(), {
          duration: 8000,
        });
      } else if (complianceBlocked) {
        toast.warning(
          t("pages.createPresell.toastDraftCompliance"),
          { duration: 10000 },
        );
      }

      // Velocidade: enriquecer texto (review/advertorial/tsl) sem forçar se já for longo.
      if (["review", "advertorial", "tsl", "dtc"].includes(type)) {
        try {
          await presellService.generateReviewCopy(pageALive.id, {
            force: false,
            angle:
              type === "advertorial" ? "advertorial" : type === "tsl" || type === "dtc" ? "landing" : "review",
          });
        } catch {
          /* não bloqueia a criação */
        }
      }

      let pageB: typeof pageA | null = null;
      let rotatorUrl: string | null = null;
      let triplePackNote: string | null = null;

      if (enableTriplePack) {
        setGenPhase("ab");
        const { data: pack, error: packErr } = await presellService.spawnVariantPack(pageALive.id, {
          create_rotator: true,
          deterministic_only: !(aiQuota?.openai_configured ?? false),
        });
        if (packErr || !pack) {
          toast.warning(packErr || t("pages.createPresell.toastPackFail"));
        } else {
          triplePackNote = fill(t("pages.createPresell.toastPackNote"), { source: pack.source, landing: pack.pages.landing.slug, review: pack.pages.review.slug, advertorial: pack.pages.advertorial.slug });
          toast.success(triplePackNote, { duration: 9000 });

          // Bake + publicar irmãs (cada uma com o seu track id) + rotador 33/33/34.
          const packPages = [pack.pages.landing, pack.pages.review, pack.pages.advertorial];
          const loadedEarly = await Promise.all(
            packPages.map(async (p) => {
              const { data, error } = await presellService.getById(p.id);
              if (error) return null;
              return data;
            }),
          );
          const packPublishFailures: string[] = [];
          for (const full of loadedEarly) {
            if (!full) {
              packPublishFailures.push("página indisponível");
              continue;
            }
            const c = (full.content || {}) as Record<string, unknown>;
            const pubUrl = getPublicPresellFullUrl(
              customDomains,
              full.custom_domain_id ?? pageALive.custom_domain_id ?? null,
              full,
            );
            const pubRes = await bakeAndMaybePublishPresell({
              page: full,
              content: c,
              affiliateLink: String(c.affiliateLink || offer),
              wantPublished: pubA.published,
              publicUrl: pubUrl,
              trackApiBase: resolveTrackApiBaseForExport(customDomains, pubUrl),
              customDomainHttpsPending: isCustomDomainHttpsPendingForPresell(
                customDomains,
                full.custom_domain_id ?? null,
              ),
            });
            if (pubA.published && !pubRes.published) {
              packPublishFailures.push(
                `${full.slug || full.id}: ${pubRes.block?.label || (pubRes.complianceBlocked ? "conformidade" : "rascunho")}`,
              );
            }
          }
          if (packPublishFailures.length > 0) {
            toast.warning(
              fill(t("pages.createPresell.toastVariantsRotator"), {
                error: packPublishFailures.join(" · "),
              }),
            );
          }
          if (pubA.published && packPublishFailures.length === 0) {
            setGenPhase("rotator");
            const loaded = await Promise.all(
              packPages.map(async (p) => {
                const { data, error } = await presellService.getById(p.id);
                if (error) return null;
                return data;
              }),
            );
            const byId = new Map(loaded.filter(Boolean).map((p) => [p!.id, p!] as const));
            const armFor = (
              p: { id: string },
              label: string,
              order: number,
              weight: number,
            ) => {
              const full = byId.get(p.id) || pageALive;
              const url = getPublicPresellFullUrl(
                customDomains,
                full.custom_domain_id ?? pageALive.custom_domain_id ?? null,
                full,
              );
              return { destination_url: url, label, order_index: order, weight };
            };
            const rotSlug = `pack-${slugFromTitle(a.pageTitle || titleSeed)}-${Date.now().toString(36).slice(-5)}`;
            const { data: rotator, error: rotErr } = await trafficRotatorsService.create({
              name: `3 variantes · ${titleSeed}`.slice(0, 120),
              slug: rotSlug,
              mode: "weighted",
              context_presell_id: pageALive.id,
              is_active: true,
              sticky_session: true,
              arms: [
                armFor(pack.pages.landing, "Landing · TSL", 0, 33),
                armFor(pack.pages.review, "Review", 1, 33),
                armFor(pack.pages.advertorial, "Advertorial", 2, 34),
              ],
            });
            if (!rotErr && rotator?.public_click_url) {
              rotatorUrl = rotator.public_click_url;
            } else if (rotErr) {
              toast.warning(fill(t("pages.createPresell.toastVariantsRotator"), { error: rotErr }));
            }
          }
        }
      }

      if (enableAbTest && !enableTriplePack && pubA.published) {
        setGenPhase("ab");
        const typeB = abTypeB === type ? defaultAbPresellTypeB(type, generationNiche) : abTypeB;
        const b = buildContent(typeB);
        const slugB = `${slugFromTitle(a.pageTitle || titleSeed)}-b-${Date.now().toString(36).slice(-4)}`;
        const settingsB: Record<string, unknown> = {
          ...settings,
          ...(typeB === "cookies" ? { cookieRedirectToOffer, cookieBannerStyle } : {}),
        };
        if (typeB !== "cookies") {
          delete settingsB.cookieRedirectToOffer;
          delete settingsB.cookieBannerStyle;
        }
        const { data: createdB, error: errB } = await presellService.create({
          title: `${a.pageTitle} (B)`,
          slug: slugB,
          type: typeB,
          language: importLanguage,
          status: "draft",
          video_url: b.video_url,
          tracking: {
            offerUrl: offer,
            affiliateNetwork: platform ?? undefined,
          },
          content: b.content,
          settings: settingsB,
          ...(customDomainId ? { custom_domain_id: customDomainId } : {}),
        } as never);
        if (errB || !createdB) throw new Error(errB || t("pages.createPresell.failVariantB"));
        const publicUrlB = getPublicPresellFullUrl(customDomains, createdB.custom_domain_id ?? null, createdB);
        const pubB = await bakeAndMaybePublishPresell({
          page: createdB,
          content: b.content as Record<string, unknown>,
          affiliateLink: String((b.content as Record<string, unknown>).affiliateLink || offer),
          wantPublished: b.mirrorOk,
          publicUrl: publicUrlB,
          trackApiBase: resolveTrackApiBaseForExport(customDomains, publicUrlB),
          customDomainHttpsPending: isCustomDomainHttpsPendingForPresell(
            customDomains,
            createdB.custom_domain_id ?? null,
          ),
        });
        pageB = pubB.page;

        if (pubB.published) {
          setGenPhase("rotator");
          const urlA = getPublicPresellFullUrl(customDomains, pageALive.custom_domain_id ?? null, pageALive);
          const urlB = getPublicPresellFullUrl(customDomains, pageB.custom_domain_id ?? null, pageB);
          const rotSlug = `ab-${slugFromTitle(a.pageTitle || titleSeed)}-${Date.now().toString(36).slice(-5)}`;
          const { data: rotator, error: rotErr } = await trafficRotatorsService.create({
            name: `A/B · ${titleSeed}`.slice(0, 120),
            slug: rotSlug,
            mode: "weighted",
            context_presell_id: pageALive.id,
            is_active: true,
            sticky_session: true,
            arms: [
              {
                destination_url: urlA,
                label: `A · ${getPresellTypeOption(type)?.name ?? type}`,
                order_index: 0,
                weight: 50,
              },
              {
                destination_url: urlB,
                label: `B · ${getPresellTypeOption(typeB)?.name ?? typeB}`,
                order_index: 1,
                weight: 50,
              },
            ],
          });
          if (!rotErr && rotator?.public_click_url) {
            rotatorUrl = rotator.public_click_url;
          }
          // Se o rotador falhar após A/B publicados, não abortar: onSuccess avança com URL A e toast.
        }
      }

      const imgs = Array.isArray(imported.data?.images) ? imported.data.images.length : 0;
      const mirrorLen =
        typeof imported.data?.import_mirror_src_doc === "string"
          ? imported.data.import_mirror_src_doc.length
          : 0;
      return {
        page: pageALive,
        pageB,
        mirrorOk: pubA.published,
        importPublishable: a.mirrorOk,
        complianceBlocked,
        readinessBlocked,
        rotatorUrl,
        importNotes: imported.data?.import_notes ?? [],
        readinessItems: pubA.readiness,
        imageCount: imgs,
        mirrorHtmlLen: mirrorLen,
      };
    },
    onSuccess: async (
      {
        page,
        pageB,
        mirrorOk,
        importPublishable,
        complianceBlocked,
        readinessBlocked,
        rotatorUrl,
        importNotes,
        readinessItems,
        imageCount,
        mirrorHtmlLen,
      },
      _vars,
      _ctx,
    ) => {
      setGenPhase("idle");
      setPresellId(page.id);
      setPresellIdB(pageB?.id ?? null);
      setMirrorFidelityOk(mirrorOk);
      setWizardReadiness(readinessItems ?? []);
      setImportedImageCount(imageCount ?? 0);
      setLastMirrorHtmlLen(mirrorHtmlLen ?? 0);
      const url = getPublicPresellFullUrl(customDomains, page.custom_domain_id ?? null, page);
      setPublicUrl(url);
      setReviewVariant("a");
      setRotatorAdUrl(rotatorUrl);
      if (campaignId) {
        const { error: campUpdErr } = await campaignsService.update(campaignId, {
          presell_id: page.id,
          status: mirrorOk ? "active" : "draft",
        });
        if (campUpdErr) {
          toast.warning(campUpdErr);
        }
      }
      void qc.invalidateQueries({ queryKey: ["presells"] });
      void qc.invalidateQueries({ queryKey: ["campaigns"] });
      void qc.invalidateQueries({ queryKey: ["traffic-rotators"] });
      setStep(4);
      const wantedAb = enableAbTest && !enableTriplePack;
      const wantedPack = enableTriplePack;
      if (wantedPack && !rotatorUrl && mirrorOk) {
        toast.warning(
          t("pages.createPresell.toastPackNoRotator"),
          { duration: 10000 },
        );
      } else if (wantedPack && rotatorUrl) {
        toast.success(t("pages.createPresell.toastPackReady"));
      } else if (wantedAb && !rotatorUrl) {
        toast.error(
          t("pages.createPresell.toastAbNoRotator"),
          { duration: 10000 },
        );
      } else if (wantedAb && rotatorUrl) {
        toast.success(t("pages.createPresell.toastAbReady"));
      } else if (mirrorOk) {
        toast.success(
          t("pages.createPresell.toastPublished"),
        );
      } else if (complianceBlocked) {
        toast.warning(
          t("pages.createPresell.toastComplianceDraft"),
          { duration: 10000 },
        );
      } else if (readinessBlocked) {
        toast.warning(t("pages.createPresell.toastStillDraft"), { duration: 10000 });
      } else if (importNotes.length > 0) {
        toast.warning(importNotes.join(" "));
      } else if (importPublishable) {
        toast.warning(
          t("pages.createPresell.toastStillDraft"),
        );
      } else {
        toast.warning(
          t("pages.createPresell.toastDraftMissing"),
        );
      }
    },
    onError: (e: Error) => {
      setGenPhase("idle");
      toast.error(e.message);
    },
  });

  const adsLandingBase = rotatorAdUrl || publicUrl;
  const adsFinalUrlForDpilot = useMemo(() => {
    const base = adsLandingBase?.trim();
    const name = campaignName.trim();
    if (!base || !name) return "";
    return buildGoogleAdsPresellUrlParts(base, name, trafficSource).finalUrl;
  }, [adsLandingBase, campaignName, trafficSource]);

  const steps = [
    { n: 1 as const, label: t("pages.createPresell.stepOffer") },
    { n: 2 as const, label: t("pages.createPresell.stepCampaign") },
    { n: 3 as const, label: t("pages.createPresell.stepTypeLang") },
    { n: 4 as const, label: t("pages.createPresell.stepTracking") },
    { n: 5 as const, label: t("pages.createPresell.stepReview") },
  ];

  const genLabel =
    genPhase === "import"
      ? t("pages.createPresell.phaseImport")
      : genPhase === "publish"
        ? t("pages.createPresell.phasePublish")
        : genPhase === "ab"
          ? enableTriplePack
            ? t("pages.createPresell.phaseTriple")
            : t("pages.createPresell.phaseVariantB")
          : genPhase === "rotator"
            ? enableTriplePack
              ? t("pages.createPresell.phaseRotatorTriple")
              : t("pages.createPresell.phaseRotatorAb")
            : createPresell.isPending
              ? t("pages.createPresell.phaseGenerating")
              : enableTriplePack
                ? t("pages.createPresell.actionTriple")
                : enableAbTest
                  ? t("pages.createPresell.actionAb")
                  : t("pages.createPresell.actionGenerate");

  return (
    <div className={cn(APP_PAGE_SHELL, "max-w-2xl")}>
      <PageHeader
        title={t("pages.createPresell.title")}
        description={t("pages.createPresell.intro")}
        actions={
          <Button variant="outline" onClick={() => navigate("/presells")}>
            {t("common.cancel")}
          </Button>
        }
      />

      <ol className="flex flex-wrap gap-2 mb-6">
        {steps.map((s) => (
          <li
            key={s.n}
            className={cn(
              "flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium",
              step === s.n
                ? "bg-primary text-primary-foreground"
                : step > s.n
                  ? "bg-primary/15 text-foreground"
                  : "bg-muted text-muted-foreground",
            )}
          >
            <span className="tabular-nums">{s.n}</span>
            {s.label}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <div className="space-y-4 rounded-xl border border-border/60 bg-card p-5">
          <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
            <Label>{t("pages.createPresell.nicheLabel")}</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {PRESELL_NICHE_OPTIONS.map((opt) => {
                const active = generationNiche === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setGenerationNiche(opt.id);
                      const pack =
                        enMarketPackId ? getPresellEnMarketPack(enMarketPackId) : undefined;
                      const presentation =
                        opt.id === "white" && pack
                          ? pack.suggestedImportPresentation
                          : whiteImportPresentation;
                      if (opt.id === "white" && pack) {
                        setWhiteImportPresentation(pack.suggestedImportPresentation);
                        setPageStyle(pack.suggestedPageStyle);
                      }
                      setPresellType((prev) =>
                        presellTypeForNichePresentation(prev, opt.id, presentation),
                      );
                      if (enableAbTest) setAbTypeB(defaultAbPresellTypeB(presellType, opt.id));
                    }}
                    className={cn(
                      "rounded-lg border px-3 py-2.5 text-left text-xs",
                      active
                        ? "border-primary bg-primary/10"
                        : "border-border/70 bg-card hover:border-primary/40",
                    )}
                  >
                    <p className="font-semibold text-foreground text-sm">{opt.name}</p>
                    <p className="mt-1 text-muted-foreground leading-relaxed">{opt.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {generationNiche === "white" ? (
            <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-3">
              <Label>{t("pages.createPresell.importPresentationLabel")}</Label>
              <div className="grid gap-2 sm:grid-cols-1 md:grid-cols-3">
                {IMPORT_PRESENTATION_OPTIONS.map((opt) => {
                  const active = whiteImportPresentation === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setWhiteImportPresentation(opt.id);
                        setPresellType((prev) => presellTypeForNichePresentation(prev, "white", opt.id));
                        if (opt.id === "mirror" && getPresellPageStyle(pageStyle).mirrorClip === "firstFold") {
                          setPageStyle(DEFAULT_PRESELL_PAGE_STYLE);
                        }
                        if (opt.id === "firstFold" && getPresellPageStyle(pageStyle).mirrorClip !== "firstFold") {
                          setPageStyle("foldTall");
                        }
                      }}
                      className={cn(
                        "rounded-lg border px-3 py-2.5 text-left text-xs",
                        active
                          ? "border-primary bg-primary/10"
                          : "border-border/70 bg-card hover:border-primary/40",
                      )}
                    >
                      <p className="font-semibold text-foreground text-sm">{t(opt.nameKey)}</p>
                      <p className="mt-1 text-muted-foreground leading-relaxed">{t(opt.descriptionKey)}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="space-y-2">
            <Label htmlFor="offer">{t("pages.createPresell.offerLabel")}</Label>
            <Input
              id="offer"
              placeholder={t("pages.createPresell.offerPlaceholder")}
              value={offerUrl}
              onChange={(e) => setOfferUrl(e.target.value)}
              autoFocus
            />
            {platform ? (
              <p className="text-xs text-muted-foreground">{fill(t("pages.createPresell.networkDetected"), { name: platform })}</p>
            ) : null}
            {looksLikeAffiliateHopOnlyUrl(offerUrl) ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {t("pages.createPresell.hopOnlyOfferHint")}
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="product-page">
              {generationNiche === "black"
                ? t("pages.createPresell.productBlackLabel")
                : t("pages.createPresell.productWhiteLabel")}
            </Label>
            <Input
              id="product-page"
              placeholder={t("pages.createPresell.productPlaceholder")}
              value={productPageUrl}
              onChange={(e) => setProductPageUrl(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {generationNiche === "black"
                ? t("pages.createPresell.productBlackHint")
                : t("pages.createPresell.productWhiteHint")}
            </p>
            {looksLikeAffiliateHopOnlyUrl(offerUrl) && !productPageUrl.trim() ? (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                {t("pages.createPresell.hopOnlyNeedProductHint")}
              </p>
            ) : null}
          </div>
          <div className="space-y-2 max-w-sm">
            <Label htmlFor="wizard-offer-market">{t("pages.presells.offerMarketLabel")}</Label>
            <Select
              value={offerMarket || "auto"}
              onValueChange={(v) => setOfferMarket(v === "auto" ? "" : (v as OfferMarketCode))}
            >
              <SelectTrigger id="wizard-offer-market">
                <SelectValue placeholder={t("pages.presells.offerMarketAuto")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">{t("pages.presells.offerMarketAuto")}</SelectItem>
                {OFFER_MARKET_OPTIONS.map((opt) => (
                  <SelectItem key={opt.code} value={opt.code}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t("pages.presells.offerMarketHint")}</p>
          </div>
          <Button
            className="w-full sm:w-auto"
            disabled={!/^https?:\/\//i.test(offerUrl.trim())}
            onClick={() => {
              if (!campaignName) {
                try {
                  const host = new URL(productPageUrl.trim() || offerUrl).hostname.replace(/^www\./, "");
                  setCampaignName(`${host} — ${trafficSource}`);
                } catch {
                  setCampaignName(t("pages.createPresell.defaultCampaign"));
                }
              }
              setStep(2);
            }}
          >
            Continuar <ChevronRight className="ml-1 h-4 w-4" />
          </Button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4 rounded-xl border border-border/60 bg-card p-5">
          <div className="space-y-2">
            <Label>{t("pages.createPresell.campaignNameLabel")}</Label>
            <Input
              value={campaignName}
              onChange={(e) => setCampaignName(e.target.value)}
              placeholder={t("pages.createPresell.campaignNamePlaceholder")}
            />
            <p className="text-xs text-muted-foreground">
              {t("pages.createPresell.campaignNameHint")}
            </p>
          </div>
          <div className="space-y-2">
            <Label>{t("pages.createPresell.trafficSource")}</Label>
            <Select value={trafficSource} onValueChange={setTrafficSource}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[
                  { value: "Google Ads", label: "Google Ads" },
                  { value: "Meta Ads", label: "Meta Ads" },
                  { value: "TikTok Ads", label: "TikTok Ads" },
                  { value: "Native", label: "Native" },
                  { value: "Email", label: "Email" },
                  { value: "Outra", label: t("pages.createPresell.sourceOther") },
                ].map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-3 rounded-lg border border-border/60 bg-muted/15 p-3">
            <div className="space-y-1">
              <Label>{t("pages.createPresell.enMarketPackLabel")}</Label>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t("pages.createPresell.enMarketPackHint")}
              </p>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {PRESELL_EN_MARKET_PACKS.map((pack) => {
                const active = enMarketPackId === pack.id;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => applyEnMarketPack(pack.id)}
                    className={cn(
                      "rounded-lg border px-3 py-2.5 text-left text-xs transition-colors",
                      active
                        ? "border-primary bg-primary/10"
                        : "border-border/70 bg-card hover:border-primary/40",
                    )}
                  >
                    <p className="font-semibold text-sm text-foreground">
                      {t(`pages.createPresell.enMarketPack${pack.id}`)}
                    </p>
                    <p className="mt-1 text-muted-foreground leading-snug">
                      {pack.consentMode === "strict"
                        ? t("pages.createPresell.enMarketPackConsentStrict")
                        : t("pages.createPresell.enMarketPackConsentFlexible")}
                    </p>
                    <p className="mt-1 text-[10px] text-muted-foreground/90 leading-snug">
                      {fill(t("pages.createPresell.enMarketPackSuggests"), {
                        style: t(`pages.presellPageStyle.${pack.suggestedPageStyle}Name`),
                        mode: t(
                          pack.suggestedImportPresentation === "essentials"
                            ? "pages.createPresell.importPresentationEssentials"
                            : pack.suggestedImportPresentation === "firstFold"
                              ? "pages.createPresell.importPresentationFirstFold"
                              : "pages.createPresell.importPresentationMirror",
                        ),
                      })}
                    </p>
                  </button>
                );
              })}
            </div>
            {activeEnPack ? (
              <p className="text-[11px] text-muted-foreground leading-relaxed border-t border-border/50 pt-2">
                {fill(t("pages.createPresell.enMarketPackSummary"), {
                  country: activeEnPack.marketCountry,
                  offer: activeEnPack.offerMarket,
                  lang: activeEnPack.htmlLang,
                })}
              </p>
            ) : null}
          </div>
          <div className="space-y-2 max-w-[8rem]">
            <Label>{t("pages.createPresell.countryLabel")}</Label>
            <Input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} />
          </div>
          {listVerifiedHostingDomains(customDomains).length > 1 ? (
            <div className="space-y-2 max-w-xl">
              <Label>{t("pages.createPresell.adDomain")}</Label>
              <Select
                value={customDomainId || "default"}
                onValueChange={(v) => setCustomDomainId(v === "default" ? "" : v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder={t("pages.createPresell.defaultDomain")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">{t("pages.createPresell.defaultDomain")}</SelectItem>
                  {listVerifiedHostingDomains(customDomains).map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {adsHostname(d)}
                        {d.is_default ? t("pages.createPresell.defaultSuffix") : ""}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {t("pages.createPresell.domainSplitHint")}
              </p>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setStep(1)}>
              <ChevronLeft className="mr-1 h-4 w-4" /> Voltar
            </Button>
            <Button
              disabled={!campaignName.trim() || saveCampaign.isPending}
              onClick={() => saveCampaign.mutate()}
            >
              {saveCampaign.isPending ? t("pages.createPresell.saving") : t("pages.createPresell.continue")}
            </Button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5 rounded-xl border border-border/60 bg-card p-5">
          <div className="space-y-2">
            <Label>{t("pages.createPresell.pageLanguage")}</Label>
            <Select value={language} onValueChange={(v) => setLanguage(v as PresellLocaleKey)}>
              <SelectTrigger className="max-w-md">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRESELL_CREATION_LANGUAGES.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t("pages.createPresell.pageLanguageHint")}</p>
          </div>

          <div className="space-y-2">
            <Label>{t("pages.createPresell.presellType")}</Label>
            <PresellTypeCombobox
              value={presellType}
              generationNiche={generationNiche}
              onValueChange={(v) => {
                setPresellType(v);
                if (enableAbTest) setAbTypeB(defaultAbPresellTypeB(v, generationNiche));
              }}
            />
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {t("pages.createPresell.typeSearchHint")}
            </p>
            {typeDetail ? (
              <div className="rounded-lg border border-border/60 bg-muted/20 px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground/90">{typeDetail.name}</p>
                <p className="mt-1">{typeDetail.description}</p>
              </div>
            ) : null}
          </div>

          <PresellPageStylePicker
            value={pageStyle}
            onChange={(id) => {
              setPageStyle(id);
              if (generationNiche === "white" && getPresellPageStyle(id).mirrorClip === "firstFold") {
                setWhiteImportPresentation("firstFold");
                setPresellType((prev) => presellTypeForNichePresentation(prev, "white", "firstFold"));
              }
            }}
            idPrefix="wizard-page-style"
            suggestedId={activeEnPack?.suggestedPageStyle}
          />

          <div className="rounded-lg border border-border/60 bg-muted/15 p-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">{t("pages.createPresell.tripleTitle")}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{t("pages.createPresell.tripleHint")}</p>
                {aiQuota ? (
                  <p className="text-[11px] text-muted-foreground mt-1.5 tabular-nums">
                    {fill(t("pages.createPresell.aiQuotaLine"), {
                      used: aiQuota.used,
                      limit: aiQuota.limit == null ? "" : ` / ${aiQuota.limit}`,
                      remaining:
                        aiQuota.remaining != null
                          ? fill(t("pages.createPresell.aiQuotaRemaining"), { n: aiQuota.remaining })
                          : t("pages.createPresell.aiQuotaUnlimited"),
                      openai: aiQuota.openai_configured
                        ? t("pages.createPresell.aiQuotaOn")
                        : t("pages.createPresell.aiQuotaOff"),
                    })}
                  </p>
                ) : null}
              </div>
              <Switch
                checked={enableTriplePack}
                onCheckedChange={(v) => {
                  setEnableTriplePack(v);
                  if (v) setEnableAbTest(false);
                }}
                aria-label={t("pages.createPresell.tripleAria")}
              />
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-border/40 pt-3">
              <div>
                <p className="text-sm font-medium">{t("pages.createPresell.abTitle")}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{t("pages.createPresell.abHint")}</p>
              </div>
              <Switch
                checked={enableAbTest}
                disabled={enableTriplePack}
                onCheckedChange={(v) => {
                  setEnableAbTest(v);
                  if (v) {
                    setEnableTriplePack(false);
                    setAbTypeB(defaultAbPresellTypeB(presellType, generationNiche));
                  }
                }}
                aria-label={t("pages.createPresell.abTitle")}
              />
            </div>
            {enableAbTest ? (
              <div className="space-y-2">
                <Label>{t("pages.createPresell.abTypeLabel")}</Label>
                <PresellTypeCombobox
                  value={abTypeB}
                  generationNiche={generationNiche}
                  onValueChange={setAbTypeB}
                />
              </div>
            ) : null}
          </div>

          <div className="rounded-lg border border-border/60 bg-card p-4 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium text-foreground">
                  {t("pages.createPresell.footerTitle")}
                </p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{t("pages.createPresell.footerHint")}</p>
              </div>
              <Switch
                checked={showAffiliateTrustFooter}
                onCheckedChange={setShowAffiliateTrustFooter}
                aria-label={t("pages.createPresell.footerAria")}
              />
            </div>
            {showAffiliateTrustFooter ? (
              generationNiche === "black" ? (
                <div className="space-y-3 border-t border-border/50 pt-3">
                  <p className="text-xs text-muted-foreground leading-relaxed">{t("pages.createPresell.footerBlackHint")}</p>
                  <div className="space-y-2">
                    <Label htmlFor="bizName">{t("pages.createPresell.bizNameLabel")}</Label>
                    <Input
                      id="bizName"
                      placeholder={user?.name || t("pages.createPresell.bizNamePlaceholder")}
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="bizEmail">{t("pages.createPresell.bizEmailLabel")}</Label>
                    <Input
                      id="bizEmail"
                      type="email"
                      placeholder={user?.email || t("pages.createPresell.bizEmailPlaceholder")}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="bizDoc">{t("pages.createPresell.bizDocLabel")}</Label>
                    <Input
                      id="bizDoc"
                      placeholder={t("pages.createPresell.bizDocPlaceholder")}
                      value={operatorDocument}
                      onChange={(e) => setOperatorDocument(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
                <div className="space-y-3 border-t border-border/50 pt-3">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {t("pages.createPresell.footerWhiteHint")}
                  </p>
                  <div className="space-y-2">
                    <Label htmlFor="whiteBizName">{t("pages.createPresell.whiteNameLabel")}</Label>
                    <Input
                      id="whiteBizName"
                      placeholder={campaignName.trim() || t("pages.createPresell.productNamePlaceholder")}
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="whiteBizEmail">{t("pages.createPresell.bizEmailLabel")}</Label>
                    <Input
                      id="whiteBizEmail"
                      type="email"
                      placeholder={user?.email || t("pages.createPresell.bizEmailPlaceholder")}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                    />
                  </div>
                </div>
              )
            ) : null}
          </div>

          <div className="rounded-lg border border-dashed border-border/60 bg-muted/15 p-4 space-y-3">
            <p className="text-sm font-medium text-foreground">{t("pages.createPresell.typeOptions")}</p>
            {presellType === "cookies" ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-foreground">{t("pages.createPresell.cookieDirectTitle")}</p>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">{t("pages.createPresell.cookieDirectHint")}</p>
                  </div>
                  <Switch
                    checked={cookieRedirectToOffer}
                    onCheckedChange={setCookieRedirectToOffer}
                    aria-label={t("pages.createPresell.cookieDirectAria")}
                  />
                </div>
                <CookieBannerStylePicker
                  value={cookieBannerStyle}
                  onChange={setCookieBannerStyle}
                  idPrefix="wizard-cookie-style"
                />
                {generationNiche === "black" ? (
                  <div className="space-y-2">
                    <Label htmlFor="cookiePolicy">{t("pages.createPresell.cookiePolicyLabel")}</Label>
                    <Input
                      id="cookiePolicy"
                      type="url"
                      placeholder="https://…"
                      value={cookiePolicyUrl}
                      onChange={(e) => setCookiePolicyUrl(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}
            {presellType === "segmentacao" ? (
              <div className="space-y-3">
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {t("pages.createPresell.segHint")}
                </p>
                <div className="space-y-2">
                  <Label htmlFor="segTitle">{t("pages.createPresell.segTitle")}</Label>
                  <Input
                    id="segTitle"
                    placeholder={t("pages.createPresell.segTitlePh")}
                    value={segTitle}
                    onChange={(e) => setSegTitle(e.target.value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="segReviewLabel">{t("pages.createPresell.segReviewLabel")}</Label>
                    <Input
                      id="segReviewLabel"
                      placeholder={t("pages.createPresell.segReviewLabelPh")}
                      value={segReviewLabel}
                      onChange={(e) => setSegReviewLabel(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="segOfficialLabel">{t("pages.createPresell.segOfficialLabel")}</Label>
                    <Input
                      id="segOfficialLabel"
                      placeholder={t("pages.createPresell.segOfficialLabelPh")}
                      value={segOfficialLabel}
                      onChange={(e) => setSegOfficialLabel(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="segReviewUrl">{t("pages.createPresell.segReviewUrl")}</Label>
                  <Input
                    id="segReviewUrl"
                    type="url"
                    placeholder="https://…"
                    value={segReviewUrl}
                    onChange={(e) => setSegReviewUrl(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="segOfficialUrl">{t("pages.createPresell.segOfficialUrl")}</Label>
                  <Input
                    id="segOfficialUrl"
                    type="url"
                    placeholder="https://…"
                    value={segOfficialUrl}
                    onChange={(e) => setSegOfficialUrl(e.target.value)}
                  />
                </div>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm font-medium text-foreground">{t("pages.createPresell.segAllowClose")}</p>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {t("pages.createPresell.segAllowCloseHint")}
                    </p>
                  </div>
                  <Switch
                    checked={segAllowClose}
                    onCheckedChange={setSegAllowClose}
                    aria-label={t("pages.createPresell.segAllowClose")}
                  />
                </div>
              </div>
            ) : null}
            {["idade", "idade_sexo", "idade_pais"].includes(presellType) ? (
              <div className="space-y-2 max-w-[8rem]">
                <Label htmlFor="minAge">{t("pages.createPresell.minAge")}</Label>
                <Input
                  id="minAge"
                  value={minAge}
                  onChange={(e) => setMinAge(e.target.value.replace(/\D/g, "").slice(0, 2))}
                />
              </div>
            ) : null}
            {isVideoPresellType(presellType) ? (
              <div className="space-y-2">
                <Label htmlFor="yt">{t("pages.createPresell.youtubeLabel")}</Label>
                <Input
                  id="yt"
                  placeholder={t("pages.createPresell.youtubePlaceholder")}
                  value={manualYoutubeUrl}
                  onChange={(e) => setManualYoutubeUrl(e.target.value)}
                />
              </div>
            ) : null}
            {isDiscountPresellType(presellType) ? (
              <p className="text-xs text-muted-foreground">
                {t("pages.createPresell.discountHint")}
              </p>
            ) : null}
            {presellType === "fantasma" ? (
              <p className="text-xs text-muted-foreground">
                {t("pages.createPresell.ghostHint")}
              </p>
            ) : null}
            {!["cookies", "segmentacao", "idade", "idade_sexo", "idade_pais", "fantasma"].includes(
              presellType,
            ) &&
            !isVideoPresellType(presellType) &&
            !isDiscountPresellType(presellType) ? (
              <p className="text-xs text-muted-foreground">{t("pages.createPresell.noExtraOptions")}</p>
            ) : null}
          </div>

          {createPresell.isPending ? (
            <p className="text-xs text-muted-foreground">
              {genPhase === "import"
                ? t("pages.createPresell.extracting")
                : t("pages.createPresell.publishingPresell")}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setStep(2)} disabled={createPresell.isPending}>
              {t("common.back")}
            </Button>
            <Button disabled={createPresell.isPending} onClick={() => createPresell.mutate()}>
              {genLabel}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("pages.createPresell.preferQuickBefore")}{" "}
            <strong className="text-foreground/90">{t("pages.createPresell.quickFormStrong")}</strong>.
          </p>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4 rounded-xl border border-border/60 bg-card p-5">
          <p className="font-semibold">{t("pages.createPresell.stepTracking")}</p>
          {!mirrorFidelityOk ? (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 px-3 py-3 text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
              {t("pages.createPresell.draftBannerBefore")}{" "}
              <strong>{t("pages.createPresell.draftBannerStrong")}</strong>
              {t("pages.createPresell.draftBannerAfter")}
            </div>
          ) : null}

          {adsLandingBase && campaignName.trim() ? (
            <div
              className="rounded-xl border border-emerald-600/30 bg-emerald-600/5 p-4 space-y-3"
              data-testid="presell-final-ads-url"
            >
              <div>
                <p className="text-sm font-semibold text-foreground">{t("pages.createPresell.finalUrlTitle")}</p>
                <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                  {t("pages.createPresell.finalUrlBefore")}{" "}
                  <strong className="text-foreground/90">{t("pages.createPresell.finalUrlStrong")}</strong>{" "}
                  {t("pages.createPresell.finalUrlAfter")}
                </p>
                {rotatorAdUrl ? (
                  <p className="mt-2 text-[11px] text-muted-foreground leading-relaxed">
                    {enableTriplePack
                      ? t("pages.createPresell.rotatorTripleAdsHint")
                      : t("pages.createPresell.rotatorAbAdsHint")}
                  </p>
                ) : null}
              </div>
              <GoogleAdsPresellUrlBlock
                basePresellUrl={adsLandingBase}
                campaignName={campaignName.trim()}
                trafficSource={trafficSource}
                disabled={!mirrorFidelityOk}
              />
              {!mirrorFidelityOk ? (
                <p className="text-[11px] text-amber-800 dark:text-amber-200">
                  {t("pages.createPresell.publishFirst")}
                </p>
              ) : null}
            </div>
          ) : null}

          <ul className="space-y-2 text-sm">
            {[
              [t("pages.createPresell.rowAdClicks"), t("pages.createPresell.rowAdClicksVal")],
              [t("pages.createPresell.rowClickId"), t("pages.createPresell.rowClickIdVal")],
              [
                t("pages.createPresell.rowSales"),
                t("pages.createPresell.rowSalesVal"),
              ],
              [t("pages.createPresell.rowPage"), mirrorFidelityOk ? t("pages.createPresell.rowPageLive") : t("pages.createPresell.rowPageDraft")],
            ].map(([k, v]) => (
              <li key={k} className="flex items-center justify-between gap-3 border-b border-border/40 py-2">
                <span className="text-muted-foreground">{k}</span>
                <span className="inline-flex items-center gap-1.5 font-medium text-right max-w-[60%]">
                  {k === t("pages.createPresell.rowSales") || (k === t("pages.createPresell.rowPage") && !mirrorFidelityOk) ? (
                    <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" aria-hidden />
                  ) : (
                    <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  )}
                  {v}
                </span>
              </li>
            ))}
          </ul>
          <div className="rounded-lg border border-border/50 bg-muted/30 px-3 py-3 text-xs text-muted-foreground leading-relaxed">
            <p className="font-medium text-foreground mb-1">{t("pages.createPresell.alreadyTracksTitle")}</p>
            <p>
              {t("pages.createPresell.alreadyTracksBefore")}{" "}
              <strong className="text-foreground/90">{t("pages.createPresell.alreadyTracksStrong")}</strong>{" "}
              {t("pages.createPresell.alreadyTracksAfter")}
            </p>
          </div>
          {wizardReadiness.length ? <PresellPublishReadiness items={wizardReadiness} /> : null}
          {(() => {
            const kit = readBrandKitPro();
            const ctaOk = wizardReadiness.some((i) => i.id === "cta_track" && i.ok);
            /** Espelho sintetico: length real do import + marker de bake se o gate de CTA passou. */
            const mirrorProxy =
              (ctaOk ? '<a href="/api/track/r/baked">cta</a>' : "") +
              (lastMirrorHtmlLen > 0 ? "m".repeat(Math.min(lastMirrorHtmlLen, 1600)) : "");
            const elite = buildEliteQualityBar({
              niche: generationNiche,
              affiliateLink: offerUrl,
              status: mirrorFidelityOk ? "published" : "draft",
              publicUrl,
              customDomainId: customDomainId || null,
              businessName,
              contactEmail,
              brandKitName: kit.brandName,
              hasAffiliateDisclosure: true,
              showAffiliateTrustFooter,
              productImagesCount: importedImageCount,
              mirrorHtml: mirrorProxy,
            });
            return (
              <div className="rounded-xl border border-border/60 bg-card p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">{t("pages.createPresell.eliteTitle")}</h3>
                  <span
                    className={`text-[11px] tabular-nums font-medium ${
                      elite.ready ? "text-emerald-600" : "text-muted-foreground"
                    }`}
                  >
                    {elite.score}%
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {elite.ready
                    ? t("pages.createPresell.eliteReady")
                    : t("pages.createPresell.eliteIncomplete")}
                </p>
                <ul className="space-y-1.5">
                  {elite.items
                    .filter((i) => !["published", "domain"].includes(i.id))
                    .slice(0, 6)
                    .map((i) => (
                      <li key={i.id} className="flex justify-between gap-2 text-[11px]">
                        <span className={i.ok ? "text-muted-foreground" : "text-foreground"}>{i.label}</span>
                        <span className="tabular-nums shrink-0">{i.ok ? "OK" : "—"}</span>
                      </li>
                    ))}
                </ul>
              </div>
            );
          })()}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild>
              <Link to="/integracoes/postback">{t("pages.createPresell.setupPostback")}</Link>
            </Button>
            {presellId ? (
              <Button variant="outline" asChild>
                <Link to={`/presell/builder/${presellId}`}>{t("pages.createPresell.editPresell")}</Link>
              </Button>
            ) : null}
            <Button className="w-full sm:w-auto" onClick={() => setStep(5)}>
              {t("pages.createPresell.continueReview")}
            </Button>
            {mirrorFidelityOk && adsFinalUrlForDpilot && canAdvertiseDpilot ? (
              <Button
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() => navigate(dpilotAdsHandoffHref(adsFinalUrlForDpilot))}
              >
                {t("pages.createPresell.advertiseGoogle")}
              </Button>
            ) : null}
          </div>
        </div>
      )}

      {step === 5 && presellId ? (
        <PresellReviewStage
          pageId={presellId}
          pageIdB={presellIdB}
          variant={reviewVariant}
          onVariant={setReviewVariant}
          published={mirrorFidelityOk}
          basePresellUrl={adsLandingBase}
          campaignName={campaignName.trim() || "campanha"}
          trafficSource={trafficSource}
          onEdit={() => navigate(`/presell/builder/${reviewVariant === "b" && presellIdB ? presellIdB : presellId}`)}
          onAdvertise={
            mirrorFidelityOk && adsFinalUrlForDpilot && canAdvertiseDpilot
              ? () => navigate(dpilotAdsHandoffHref(adsFinalUrlForDpilot))
              : undefined
          }
          onClose={() => navigate("/presells")}
        />
      ) : null}
    </div>
  );
}
