import { Router } from "express";
import { presellController } from "../controllers/presell.controller";
import { brandingController } from "../controllers/branding.controller";
import { plansLandingController } from "../controllers/plansLanding.controller";
import { publicAvatarController } from "../controllers/publicAvatar.controller";
import { isolatedLanderController } from "../controllers/isolatedLander.controller";

export const publicRouter = Router();

publicRouter.get("/presells/id/:id", presellController.getPublicById);
/** HTML estático LCP — rewrite Vercel `/l/:id` → este endpoint. */
publicRouter.get("/presells/id/:id/html", (req, res, next) => {
  Promise.resolve(presellController.getPublicHtml(req, res)).catch(next);
});
publicRouter.get("/presells/slug/:slug", presellController.getPublicBySlug);
publicRouter.get("/custom-domain/root-presell", presellController.getRootPresellForHost);
/** HTML estático para lander-worker Cloudflare (hosting isolado). */
publicRouter.get("/isolated-lander", (req, res, next) => {
  void isolatedLanderController.getPublicHtml(req, res).catch(next);
});
publicRouter.get("/branding", brandingController.getMeta);
publicRouter.get("/branding/favicon", brandingController.getFavicon);
publicRouter.get("/plans-landing", plansLandingController.getPublic);
publicRouter.get("/plans-landing/hero-image", plansLandingController.getHeroImage);
publicRouter.get("/plans-landing/gallery-image/:filename", plansLandingController.getGalleryImage);
publicRouter.get("/avatar/:userId", publicAvatarController.getByUserId);
publicRouter.get(
  "/presell-builder/:userId/:filename",
  presellController.getBuilderMediaFile,
);
