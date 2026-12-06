import { Router } from "express";
import { integrationsController } from "../controllers/integrations.controller";
import { authenticate } from "../middleware/authenticate";
import { tenantIsolation } from "../middleware/tenantIsolation";
import { requireActiveSubscription } from "../middleware/requireActiveSubscription";
import { requireWorkspaceIntegrationsWrite } from "../middleware/requireWorkspaceIntegrationsWrite";

export const integrationsRouter = Router();

integrationsRouter.get("/affiliate-webhook", integrationsController.affiliateWebhook);
integrationsRouter.post("/affiliate-webhook", integrationsController.affiliateWebhook);
integrationsRouter.get("/google-ads/oauth/callback", integrationsController.googleAdsOAuthCallback);
integrationsRouter.get("/microsoft-ads/oauth/callback", integrationsController.microsoftAdsOAuthCallback);

const authed = Router();
authed.use(authenticate, tenantIsolation, requireActiveSubscription);
authed.get("/affiliate-webhook-info", integrationsController.getAffiliateWebhookInfo);
authed.get("/google-ads", integrationsController.getGoogleAdsSettings);
authed.get("/google-ads/accounts", integrationsController.listGoogleAdsAccounts);
authed.patch("/google-ads", requireWorkspaceIntegrationsWrite, integrationsController.patchGoogleAdsSettings);
authed.post("/google-ads/oauth/begin", requireWorkspaceIntegrationsWrite, integrationsController.beginGoogleAdsOAuth);
authed.post("/google-ads/bootstrap", requireWorkspaceIntegrationsWrite, integrationsController.bootstrapGoogleAds);
authed.get("/microsoft-ads", integrationsController.getMicrosoftAdsSettings);
authed.patch("/microsoft-ads", requireWorkspaceIntegrationsWrite, integrationsController.patchMicrosoftAdsSettings);
authed.post(
  "/microsoft-ads/oauth/begin",
  requireWorkspaceIntegrationsWrite,
  integrationsController.beginMicrosoftAdsOAuth,
);
authed.get("/meta-capi", integrationsController.getMetaCapiSettings);
authed.patch("/meta-capi", requireWorkspaceIntegrationsWrite, integrationsController.patchMetaCapiSettings);
authed.get("/tiktok-events", integrationsController.getTiktokEventsSettings);
authed.patch("/tiktok-events", requireWorkspaceIntegrationsWrite, integrationsController.patchTiktokEventsSettings);
authed.get("/affiliate-secrets", integrationsController.getAffiliateSecrets);
authed.patch("/affiliate-secrets", requireWorkspaceIntegrationsWrite, integrationsController.patchAffiliateSecrets);
authed.post("/test-sale-email", requireWorkspaceIntegrationsWrite, integrationsController.testSaleNotificationEmail);
authed.post(
  "/test-affiliate-postback",
  requireWorkspaceIntegrationsWrite,
  integrationsController.testAffiliatePostback,
);
/** Diagnóstico: cliques OK mas vendas não aparecem no relatório. */
authed.get("/diagnose-sales", integrationsController.diagnoseSalesPipeline);
authed.patch("/notification-email", requireWorkspaceIntegrationsWrite, integrationsController.patchNotificationEmail);
authed.get("/telegram", integrationsController.getTelegramSettings);
authed.patch("/telegram", requireWorkspaceIntegrationsWrite, integrationsController.patchTelegramSettings);
authed.post("/telegram/test", requireWorkspaceIntegrationsWrite, integrationsController.testTelegramIntegration);
authed.get("/push", integrationsController.getWebPushConfig);
authed.post("/push/subscribe", requireWorkspaceIntegrationsWrite, integrationsController.subscribeWebPush);
authed.post("/push/unsubscribe", requireWorkspaceIntegrationsWrite, integrationsController.unsubscribeWebPush);
authed.post("/push/test", requireWorkspaceIntegrationsWrite, integrationsController.testWebPush);
authed.get("/blacklist", integrationsController.listBlacklist);
authed.post("/blacklist", requireWorkspaceIntegrationsWrite, integrationsController.addBlacklist);
authed.delete("/blacklist/:id", requireWorkspaceIntegrationsWrite, integrationsController.removeBlacklist);
authed.get("/whitelist", integrationsController.listWhitelist);
authed.post("/whitelist", requireWorkspaceIntegrationsWrite, integrationsController.addWhitelist);
authed.delete("/whitelist/:id", requireWorkspaceIntegrationsWrite, integrationsController.removeWhitelist);
authed.get("/tracking-guards", integrationsController.getTrackingGuards);
authed.patch("/tracking-guards", requireWorkspaceIntegrationsWrite, integrationsController.patchTrackingGuards);
authed.get("/affiliate-automizer", integrationsController.getAffiliateAutomizer);
authed.patch(
  "/affiliate-automizer",
  requireWorkspaceIntegrationsWrite,
  integrationsController.patchAffiliateAutomizer,
);
authed.get("/conversion-sync/queue", integrationsController.getConversionSyncQueue);
authed.post(
  "/conversion-sync/retry",
  requireWorkspaceIntegrationsWrite,
  integrationsController.retryConversionSyncDead,
);

integrationsRouter.use(authed);
