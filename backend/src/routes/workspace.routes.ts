import { Router } from "express";
import { authenticate } from "../middleware/authenticate";
import { tenantIsolation } from "../middleware/tenantIsolation";
import { requireActiveSubscription } from "../middleware/requireActiveSubscription";
import { workspaceController } from "../controllers/workspace.controller";
import { workspaceInviteController } from "../controllers/workspaceInvite.controller";

export const workspaceRouter = Router();

workspaceRouter.use(authenticate, tenantIsolation, requireActiveSubscription);

workspaceRouter.get("/", workspaceController.listMine);
workspaceRouter.get("/invites/mine", workspaceInviteController.listMine);
workspaceRouter.post("/invites/:inviteId/accept", workspaceInviteController.accept);
workspaceRouter.post("/invites/:inviteId/decline", workspaceInviteController.decline);
workspaceRouter.post("/:workspaceId/switch", workspaceController.switchWorkspace);
workspaceRouter.get("/:workspaceId/members", workspaceController.listMembers);
workspaceRouter.patch("/:workspaceId/members/:userId", workspaceController.patchMemberPermissions);
workspaceRouter.get("/:workspaceId/audit", workspaceController.audit);
workspaceRouter.post("/:workspaceId/members", workspaceController.addMember);
workspaceRouter.delete("/:workspaceId/members/:userId", workspaceController.removeMember);
workspaceRouter.get("/:workspaceId/invites", workspaceInviteController.listForWorkspace);
workspaceRouter.delete("/:workspaceId/invites/:inviteId", workspaceInviteController.revoke);
