import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  inviteExpiresAt,
  inviteRespondBlock,
  isInviteActive,
  normalizeInviteEmail,
  WORKSPACE_INVITE_TTL_MS,
} from "./workspaceInvite";

const now = new Date("2026-11-29T10:00:00Z");
const future = new Date(now.getTime() + 60_000);
const past = new Date(now.getTime() - 1);

describe("workspaceInvite", () => {
  it("normaliza e-mail para comparar convites", () => {
    assert.equal(normalizeInviteEmail("  Ana@Exemplo.COM "), "ana@exemplo.com");
  });

  it("expira em 7 dias", () => {
    assert.equal(inviteExpiresAt(now).getTime() - now.getTime(), WORKSPACE_INVITE_TTL_MS);
  });

  it("convite de outro e-mail não se revela (not_found)", () => {
    const block = inviteRespondBlock({
      invite: { email: "ana@x.test", status: "pending", expiresAt: future },
      userEmail: "bruno@x.test",
      now,
    });
    assert.equal(block, "not_found");
  });

  it("convite inexistente → not_found", () => {
    assert.equal(inviteRespondBlock({ invite: null, userEmail: "a@x.test", now }), "not_found");
  });

  it("só o convidado com o mesmo e-mail (sem diferença de maiúsculas) pode responder", () => {
    assert.equal(
      inviteRespondBlock({
        invite: { email: "ana@x.test", status: "pending", expiresAt: future },
        userEmail: "ANA@x.test",
        now,
      }),
      null,
    );
  });

  it("convite já respondido ou revogado → already_responded", () => {
    for (const status of ["accepted", "declined", "revoked"]) {
      assert.equal(
        inviteRespondBlock({ invite: { email: "a@x.test", status, expiresAt: future }, userEmail: "a@x.test", now }),
        "already_responded",
      );
    }
  });

  it("convite expirado → expired (mesmo se pendente)", () => {
    assert.equal(
      inviteRespondBlock({ invite: { email: "a@x.test", status: "pending", expiresAt: past }, userEmail: "a@x.test", now }),
      "expired",
    );
  });

  it("isInviteActive exige pendente e dentro do prazo", () => {
    assert.equal(isInviteActive({ email: "a", status: "pending", expiresAt: future }, now), true);
    assert.equal(isInviteActive({ email: "a", status: "pending", expiresAt: past }, now), false);
    assert.equal(isInviteActive({ email: "a", status: "revoked", expiresAt: future }, now), false);
  });
});

describe("convites: adicionar membro não cria acesso direto", () => {
  it("addMember cria convite e não grava workspace_members", () => {
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "controllers", "workspace.controller.ts"),
      "utf8",
    );
    assert.match(src, /workspaceInvite\.create\(/);
    assert.doesNotMatch(src, /workspaceMember\.create\(/);
  });
});

describe("convites: quota do aceite é atómica por workspace", () => {
  const controllersDir = join(dirname(fileURLToPath(import.meta.url)), "..", "controllers");

  it("aceite bloqueia a linha do workspace antes de contar membros dentro da transação", () => {
    const src = readFileSync(join(controllersDir, "workspaceInvite.controller.ts"), "utf8");
    const lock = src.indexOf('FOR UPDATE');
    const count = src.indexOf("tx.workspaceMember.count");
    const create = src.indexOf("tx.workspaceMember.create");
    assert.ok(lock > 0, "lock FOR UPDATE em falta");
    assert.ok(lock < count && count < create, "lock deve vir antes da contagem e da criação");
    assert.doesNotMatch(src, /assertWorkspaceSeatAvailable/, "contagem fora da transação não pode voltar");
  });
});

describe("verificação de e-mail: caminhos que já provam o endereço", () => {
  const controllersDir = join(dirname(fileURLToPath(import.meta.url)), "..", "controllers");

  it("recuperação de senha confirma o e-mail", () => {
    const src = readFileSync(join(controllersDir, "auth.controller.ts"), "utf8");
    const reset = src.slice(src.indexOf("async resetPassword"));
    assert.match(reset, /emailVerifiedAt: new Date\(\)/);
  });

  it("utilizador criado pela compra Hotmart nasce com e-mail confirmado", () => {
    const src = readFileSync(join(controllersDir, "webhook.controller.ts"), "utf8");
    const create = src.slice(src.indexOf("await tx.user.create"), src.indexOf("await tx.user.create") + 300);
    assert.match(create, /emailVerifiedAt: new Date\(\)/);
  });
});

describe("convites: responder não exige subscrição ativa", () => {
  const routesFile = join(dirname(fileURLToPath(import.meta.url)), "..", "routes", "workspace.routes.ts");

  it("rotas de convite ficam antes do gate de subscrição e o restante continua protegido", () => {
    const src = readFileSync(routesFile, "utf8");
    const gate = src.indexOf("workspaceRouter.use(requireActiveSubscription)");
    assert.ok(gate > 0, "gate de subscrição em falta");
    for (const route of [
      'workspaceRouter.get("/invites/mine"',
      'workspaceRouter.post("/invites/:inviteId/accept"',
      'workspaceRouter.post("/invites/:inviteId/decline"',
    ]) {
      const at = src.indexOf(route);
      assert.ok(at > 0 && at < gate, `${route} deve estar antes do gate`);
    }
    for (const route of ['workspaceRouter.get("/", ', 'workspaceRouter.post("/:workspaceId/members"']) {
      assert.ok(src.indexOf(route) > gate, `${route} deve continuar atrás do gate`);
    }
  });

  it("aceite com limite atingido não pede upgrade a quem aceita", () => {
    const src = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "controllers", "workspaceInvite.controller.ts"),
      "utf8",
    );
    assert.match(src, /Peça ao dono para libertar um lugar/);
    const accept = src.slice(src.indexOf("async accept("), src.indexOf("async decline("));
    assert.doesNotMatch(accept, /Faça upgrade/);
  });
});
