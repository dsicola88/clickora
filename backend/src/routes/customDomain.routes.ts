import { Router, type RequestHandler } from "express";
import { authenticate } from "../middleware/authenticate";
import { tenantIsolation } from "../middleware/tenantIsolation";
import { requireActiveSubscription } from "../middleware/requireActiveSubscription";
import { customDomainController } from "../controllers/customDomain.controller";
import { isolatedLanderController } from "../controllers/isolatedLander.controller";
import { denyIfCannotWriteDomains } from "../controllers/workspace.controller";

export const customDomainRouter = Router();

customDomainRouter.use(authenticate, tenantIsolation, requireActiveSubscription);

const requireDomainWrite: RequestHandler = async (req, res, next) => {
  if (await denyIfCannotWriteDomains(req, res)) return;
  next();
};

customDomainRouter.get("/", customDomainController.list);
customDomainRouter.get("/quota", customDomainController.quota);
customDomainRouter.get("/routing-events", customDomainController.routingEvents);
customDomainRouter.post("/", requireDomainWrite, customDomainController.create);
customDomainRouter.post("/rollback-primary", requireDomainWrite, customDomainController.rollbackPrimary);
customDomainRouter.post(
  "/isolated-sync/:presellId",
  requireDomainWrite,
  (req, res, next) => void isolatedLanderController.syncPresell(req, res).catch(next),
);
customDomainRouter.get("/:id/go-live", customDomainController.goLive);
customDomainRouter.post("/:id/verify", requireDomainWrite, customDomainController.verify);
customDomainRouter.post("/:id/health-check", requireDomainWrite, customDomainController.healthCheck);
customDomainRouter.post("/:id/promote-primary", requireDomainWrite, customDomainController.promotePrimary);
customDomainRouter.patch("/:id/default", requireDomainWrite, customDomainController.setDefault);
customDomainRouter.patch("/:id/purpose", requireDomainWrite, customDomainController.setPurpose);
customDomainRouter.patch("/:id/hosting-mode", requireDomainWrite, customDomainController.setHostingMode);
customDomainRouter.post(
  "/:id/isolated-snapshot",
  requireDomainWrite,
  (req, res, next) => void isolatedLanderController.putSnapshot(req, res).catch(next),
);
customDomainRouter.patch("/:id/default-tracking", requireDomainWrite, customDomainController.setDefaultTracking);
customDomainRouter.patch("/:id/root-presell", requireDomainWrite, customDomainController.setRootPresell);
customDomainRouter.patch("/:id/active", requireDomainWrite, customDomainController.setActive);
customDomainRouter.patch("/:id/routing", requireDomainWrite, customDomainController.setRouting);
customDomainRouter.delete("/:id", requireDomainWrite, customDomainController.remove);
