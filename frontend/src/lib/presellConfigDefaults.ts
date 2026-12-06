import { isPresellCookieStyleId } from "@/lib/presellCookieBannerStyles";
import { isPresellPageStyleId } from "@/lib/presellPageStyles";

/** Definições opcionais da presell (painel) — alinhadas com `settings` na API. */
export type PresellConfigSettings = Record<string, string | boolean>;

export const DEFAULT_PRESELL_CONFIG_SETTINGS: PresellConfigSettings = {
  exitPopup: false,
  countdownTimer: false,
  socialProof: false,
  googleTrackingCode: "",
  googleConversionEvent: "",
  fbPixelId: "",
  fbTrackName: "",
  fbConversionApi: "disabled",
  /** Pixel TikTok Ads (só ID numérico / alfanumérico do Events Manager). */
  tiktokPixelId: "",
  /** Microsoft Advertising UET tag ID (só dígitos). */
  bingUetTagId: "",
  /**
   * Como instalar pixels de anúncios nesta presell:
   * - auto: IDs Meta / TikTok / Bing / Google → a app gera o script
   * - manual: colas o &lt;script&gt; completo (Events Manager, Google Ads, Bing, …)
   */
  adPixelsMode: "auto",
  headerCode: "",
  /** Snippet opcional (Google Ads / gtag / rede) — injeta no &lt;head&gt; da página publicada antes do restante código. */
  conversionTrackingScript: "",
  bodyCode: "",
  footerCode: "",
  customCss: "",
  /** Minutos para a barra de contagem regressiva (opcional presell). */
  countdownDurationMinutes: "15",
  /**
   * Parâmetros extra da URL da presell a copiar para o hoplink (vírgula ou espaço).
   * sub1 e sub2 são sempre considerados; sub3 fica livre para o clique da rede. Aqui só se acrescentam nomes (ex.: clickid, var1, txid).
   */
  offerQueryForwardAllowlist: "",
  /**
   * Mercado de anúncios / consent (ISO-3166 alpha-2).
   * Vazio = inferir do idioma (en → strict até US/CA estarem definidos).
   */
  marketCountry: "",
  /**
   * DESCONTINUADO — sem «página segura» nem bloqueio por país na landing (cloaking).
   * Mantidos só para compatibilidade de tipos; `hydratePresellConfigSettings` força-os a vazio,
   * por isso gravar uma presell antiga limpa a configuração legada.
   */
  enterpriseCloak: false,
  cloakSafeTitle: "",
  cloakSafeBody: "",
  cloakGeoDeny: "",
  /** Conformidade publicitária — identidade e privacidade (não inventar dados). */
  businessName: "",
  contactEmail: "",
  privacyPolicyUrl: "",
  cookiePolicyUrl: "",
  affiliateDisclosure: "",
  /**
   * Tipo cookies (opt-in, por defeito false): Aceitar → oferta rastreada (`/track/r/`) só por clique.
   * Fechar nunca navega. false / ausente = Aceitar só grava o consentimento.
   */
  cookieRedirectToOffer: false,
  /**
   * Rodapé POLICIES / identidade do afiliado na página pública.
   * Opt-in: false por defeito; chave ausente no hydrate também → false.
   */
  showAffiliateTrustFooter: false,
  /**
   * Pele visual da página (ortogonal ao tipo): classicLight, swissClean, editorialIvory, softTrust, nordicMist, darkCta, inkAuthority, shortCompact.
   * Só afecta layouts compostos Clickora — não o espelho HTML 1:1.
   */
  pageStyle: "classicLight",
};

/**
 * Hidrata `settings` da API → estado do painel sem perder campos (cloak, pixels, docs).
 * Sempre parte dos defaults para páginas antigas sem as chaves novas.
 */
export function hydratePresellConfigSettings(
  raw: Record<string, unknown> | null | undefined,
): PresellConfigSettings {
  const s = raw && typeof raw === "object" ? raw : {};
  const modeRaw = String(s.adPixelsMode ?? "auto").trim().toLowerCase();
  return {
    ...DEFAULT_PRESELL_CONFIG_SETTINGS,
    exitPopup: Boolean(s.exitPopup),
    countdownTimer: Boolean(s.countdownTimer),
    socialProof: Boolean(s.socialProof),
    googleTrackingCode: String(s.googleTrackingCode ?? ""),
    googleConversionEvent: String(s.googleConversionEvent ?? ""),
    fbPixelId: String(s.fbPixelId ?? ""),
    fbTrackName: String(s.fbTrackName ?? ""),
    fbConversionApi: String(s.fbConversionApi ?? "disabled"),
    tiktokPixelId: String(s.tiktokPixelId ?? ""),
    bingUetTagId: String(s.bingUetTagId ?? ""),
    adPixelsMode: modeRaw === "manual" ? "manual" : "auto",
    headerCode: String(s.headerCode ?? ""),
    conversionTrackingScript: String(s.conversionTrackingScript ?? ""),
    bodyCode: String(s.bodyCode ?? ""),
    footerCode: String(s.footerCode ?? ""),
    customCss: String(s.customCss ?? ""),
    countdownDurationMinutes: String(s.countdownDurationMinutes ?? "15"),
    offerQueryForwardAllowlist: String(s.offerQueryForwardAllowlist ?? ""),
    marketCountry: String(
      s.marketCountry ??
        s.market_country ??
        s.adsCountry ??
        s.ads_country ??
        s.targetCountry ??
        s.target_country ??
        s.countryCode ??
        s.country_code ??
        "",
    )
      .trim()
      .toUpperCase(),
    enterpriseCloak: false,
    cloakSafeTitle: "",
    cloakSafeBody: "",
    cloakGeoDeny: "",
    businessName: String(s.businessName ?? ""),
    contactEmail: String(s.contactEmail ?? ""),
    privacyPolicyUrl: String(s.privacyPolicyUrl ?? ""),
    cookiePolicyUrl: String(s.cookiePolicyUrl ?? ""),
    affiliateDisclosure: String(s.affiliateDisclosure ?? ""),
    // Estrito (opt-in): só true/1/"true"/"1" ligam; "false"/"0"/lixo ficam desligados.
    cookieRedirectToOffer:
      s.cookieRedirectToOffer === true ||
      s.cookieRedirectToOffer === 1 ||
      s.cookieRedirectToOffer === "true" ||
      s.cookieRedirectToOffer === "1",
    showAffiliateTrustFooter: Object.prototype.hasOwnProperty.call(s, "showAffiliateTrustFooter")
      ? !(
          s.showAffiliateTrustFooter === false ||
          s.showAffiliateTrustFooter === 0 ||
          s.showAffiliateTrustFooter === "false" ||
          s.showAffiliateTrustFooter === "0"
        )
      : false,
    ...(typeof s.operatorDocument === "string" && s.operatorDocument.trim()
      ? { operatorDocument: s.operatorDocument }
      : {}),
    /** Tipo cookies: predefinição do banner. Sem default aqui (não poluir presells de outros tipos). */
    ...(isPresellCookieStyleId(s.cookieBannerStyle) ? { cookieBannerStyle: s.cookieBannerStyle } : {}),
    pageStyle: isPresellPageStyleId(s.pageStyle)
      ? s.pageStyle
      : isPresellPageStyleId(s.page_style)
        ? s.page_style
        : isPresellPageStyleId(s.presellPageStyle)
          ? s.presellPageStyle
          : "classicLight",
  };
}
