/**
 * Vista do webhook de afiliados para quem não pode ver segredos (membros/viewers).
 * Mantém a configuração não sensível (e-mail de alertas, som, estado SMTP) e remove
 * todos os URLs que levam o token de postback da conta.
 */
export type AffiliateWebhookBaseInfo = {
  sale_notify_email: string;
  sale_chime: string;
  fallback_account_email: string;
  smtp_configured: boolean;
};

export function affiliateWebhookMemberView(base: AffiliateWebhookBaseInfo) {
  return {
    ...base,
    hook_url: null,
    /** Indica que o webhook existe sem revelar o URL (o assistente de configuração usa-o). */
    hook_configured: true,
    funnel: null,
    buygoods_funnel_pixels: null,
    secrets_visible: false,
  };
}
