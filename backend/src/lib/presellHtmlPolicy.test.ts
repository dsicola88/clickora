import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectRestrictedHtml, findRestrictedHtmlChanges, hasActiveHtml } from "./presellHtmlPolicy";
import { sanitizeMirrorInContentRecord } from "./presellMirrorSanitizeContent";

const YOUTUBE_EMBED =
  '<div class="vsl"><iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ" allowfullscreen></iframe></div>';
const LEAD_FORM =
  '<form action="https://example.com/lead" method="post"><input name="email" type="email"><button>Enviar</button></form>';
const GTAG = '<script async src="https://www.googletagmanager.com/gtag/js?id=AW-123456789"></script>';

function doc(widgets: unknown[], extra: Record<string, unknown> = {}) {
  return {
    pageDocument: { sections: [{ id: "s1", columns: [{ id: "c1", widgets }] }] },
    ...extra,
  };
}
const htmlWidget = (id: string, code: string) => ({ id, type: "html", content: { code } });
const textWidget = (id: string, html: string) => ({ id, type: "text", content: { html } });

describe("hasActiveHtml", () => {
  const active = [
    "<script>alert(1)</script>",
    '<img src=x onerror="fetch(\'//evil\')">',
    "<svg/onload=alert(1)>",
    '<a href="javascript:alert(1)">x</a>',
    '<a href="jav&#x61;script:alert(1)">x</a>',
    '<a href="  java\tscript:alert(1)">x</a>',
    "javascript:alert(document.cookie)",
    '<iframe srcdoc="<script>parent.alert(1)</script>"></iframe>',
    '<object data="data:text/html;base64,PHNjcmlwdD4="></object>',
    '<base href="https://evil.example/">',
    '<meta http-equiv="refresh" content="0;url=javascript:alert(1)">',
    YOUTUBE_EMBED,
  ];
  for (const sample of active) {
    it(`deteta: ${sample.slice(0, 48)}`, () => assert.equal(hasActiveHtml(sample), true));
  }

  const inert = [
    "Texto simples da oferta",
    "<p><strong>Oferta</strong> com <a href=\"https://example.com/offer\">link</a></p>",
    "Learn javascript: the basics",
    "Preço = 49 USD, one = two",
    "<ul><li>Benefício 1</li><li>Benefício 2</li></ul>",
    "https://example.com/track/r/abc?gclid=x",
  ];
  for (const sample of inert) {
    it(`não deteta: ${sample.slice(0, 48)}`, () => assert.equal(hasActiveHtml(sample), false));
  }
});

describe("collectRestrictedHtml", () => {
  it("classifica widget HTML, código personalizado, espelho e texto ativo", () => {
    const kinds = collectRestrictedHtml({
      ...doc([htmlWidget("h1", LEAD_FORM), textWidget("t1", "<img src=x onerror=alert(1)>"), textWidget("t2", "ok")]),
      importMirrorSrcDoc: "<html><body>espelho</body></html>",
      tracking: { customHeadCode: GTAG },
    }).map((e) => e.kind);
    assert.deepEqual(kinds.sort(), ["active_html", "custom_code", "html_widget", "mirror_html"].sort());
  });

  it("código de tracking em texto simples conta como código (é executado como script)", () => {
    const kinds = collectRestrictedHtml({
      headerCode: "gtag('config','AW-1')",
      bodyCode: "x()",
      footerCode: "y()",
      conversionTrackingScript: "z()",
    }).map((e) => e.kind);
    assert.deepEqual(kinds, ["custom_code", "custom_code", "custom_code", "custom_code"]);
  });

  it("IDs estruturados de pixels (gerados e escapados no público) não são restritos", () => {
    const entries = collectRestrictedHtml({
      googleTrackingCode: "AW-123456789",
      fbPixelId: "1234567890",
      tiktokPixelId: "C9ABCDEF",
      customCss: ".hero{color:red}",
    });
    assert.equal(entries.length, 0);
  });

  it("widget HTML vazio não conta", () => {
    assert.equal(collectRestrictedHtml(doc([htmlWidget("h1", "   ")])).length, 0);
  });
});

describe("findRestrictedHtmlChanges", () => {
  const stored = {
    content: doc([htmlWidget("h1", YOUTUBE_EMBED), htmlWidget("h2", LEAD_FORM), textWidget("t1", "Olá")]),
    settings: { headerCode: GTAG },
    tracking: {},
  };

  it("guardar sem alterar o HTML existente é permitido", () => {
    const next = {
      content: doc([htmlWidget("h1", YOUTUBE_EMBED), htmlWidget("h2", LEAD_FORM), textWidget("t1", "Olá, novo texto")]),
      settings: { headerCode: GTAG },
    };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), []);
  });

  it("reordenar ou mover widgets HTML existentes é permitido", () => {
    const next = { content: doc([textWidget("t1", "Olá"), htmlWidget("h2", LEAD_FORM), htmlWidget("h1", YOUTUBE_EMBED)]) };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), []);
  });

  it("diferenças só de espaços não contam como edição", () => {
    const next = { content: doc([htmlWidget("h1", `  ${YOUTUBE_EMBED.replace("> <", ">\n  <")}\n`), htmlWidget("h2", LEAD_FORM)]) };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), []);
  });

  it("remover um widget HTML não é criação nem edição", () => {
    const next = { content: doc([htmlWidget("h1", YOUTUBE_EMBED), textWidget("t1", "Olá")]) };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), []);
  });

  it("editar o código de um widget HTML é violação", () => {
    const next = { content: doc([htmlWidget("h1", YOUTUBE_EMBED + "<p>extra</p>"), htmlWidget("h2", LEAD_FORM)]) };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), [{ kind: "html_widget", blob: "content" }]);
  });

  it("adicionar um widget HTML novo é violação", () => {
    const next = { content: doc([htmlWidget("h1", YOUTUBE_EMBED), htmlWidget("h2", LEAD_FORM), htmlWidget("h3", "<p>novo</p>")]) };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), [{ kind: "html_widget", blob: "content" }]);
  });

  it("duplicar um widget HTML existente dentro da página é violação", () => {
    const next = { content: doc([htmlWidget("h1", YOUTUBE_EMBED), htmlWidget("h1b", YOUTUBE_EMBED), htmlWidget("h2", LEAD_FORM)]) };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), [{ kind: "html_widget", blob: "content" }]);
  });

  it("injetar HTML ativo num widget de texto é violação (sem atalho pelo texto rico)", () => {
    const next = { content: doc([htmlWidget("h1", YOUTUBE_EMBED), htmlWidget("h2", LEAD_FORM), textWidget("t1", '<img src=x onerror="alert(1)">')]) };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), [{ kind: "active_html", blob: "content" }]);
  });

  it("alterar código de tracking nas settings é violação", () => {
    const next = { settings: { headerCode: GTAG + "<script>evil()</script>" } };
    assert.deepEqual(findRestrictedHtmlChanges(next, stored), [{ kind: "custom_code", blob: "settings" }]);
  });

  it("blob ausente no pedido não é comparado", () => {
    assert.deepEqual(findRestrictedHtmlChanges({ content: stored.content }, stored), []);
  });

  it("documento novo (criar/duplicar) com HTML restrito é violação", () => {
    const v = findRestrictedHtmlChanges({ content: stored.content, settings: stored.settings }, null);
    assert.deepEqual(
      v.map((x) => x.kind).sort(),
      ["custom_code", "html_widget", "html_widget"].sort(),
    );
  });

  it("documento novo sem HTML restrito passa", () => {
    assert.deepEqual(findRestrictedHtmlChanges({ content: doc([textWidget("t1", "<p>Olá</p>")]) }, null), []);
  });
});

describe("presell HTML só pelo dono: ligação nas rotas", () => {
  const controllers = join(dirname(fileURLToPath(import.meta.url)), "..", "controllers");
  const presell = readFileSync(join(controllers, "presell.controller.ts"), "utf8");
  const ai = readFileSync(join(controllers, "presellAi.controller.ts"), "utf8");
  const workspace = readFileSync(join(controllers, "workspace.controller.ts"), "utf8");

  for (const op of ["create", "update", "duplicate"]) {
    it(`presell.${op} aplica denyRestrictedPresellHtml antes de gravar`, () => {
      const start = presell.indexOf(`async ${op}(`);
      assert.ok(start > 0);
      const body = presell.slice(start, start + 6000);
      const gate = body.indexOf(`operation: "${op}"`);
      assert.ok(gate > 0, `gate em falta em ${op}`);
      const write = body.search(/presellPage\.(create|update)\(/);
      assert.ok(write === -1 || gate < write, `gate deve vir antes da escrita em ${op}`);
    });
  }

  it("pacote de variantes aplica o gate antes de criar irmãs", () => {
    const start = ai.indexOf("async spawnVariantPack(");
    const body = ai.slice(start);
    assert.ok(body.indexOf('operation: "variant_pack"') > 0);
    assert.ok(body.indexOf('operation: "variant_pack"') < body.indexOf("presellPage.create("));
  });

  it("o gate deixa passar só o dono e regista a recusa na auditoria", () => {
    const start = workspace.indexOf("export async function denyRestrictedPresellHtml");
    const body = workspace.slice(start, start + 2000);
    assert.match(body, /if \(await requestActsAsAccountOwner\(req\)\) return false/);
    assert.match(body, /presell\.restricted_html_denied/);
    assert.match(body, /presell_html_owner_only/);
  });

  it("API key só conta como dono se foi o dono a criá-la (admins não contornam pela API)", () => {
    const start = workspace.indexOf("async function requestActsAsAccountOwner");
    const body = workspace.slice(start, start + 900);
    assert.match(body, /if \(actorUserId\(req\) !== owner\) return false/);
    assert.match(body, /if \(!req\.apiKeyId\) return true/);
    assert.match(body, /req\.apiKeyCreatedByUserId === owner/);
    assert.match(body, /role: "admin"/);
    const apiKeys = readFileSync(join(controllers, "apiKeys.controller.ts"), "utf8");
    assert.match(apiKeys, /createdByUserId: actorUserId\(req\)/);
    const auth = readFileSync(join(controllers, "..", "middleware", "authenticateJwtOrApiKey.ts"), "utf8");
    assert.match(auth, /req\.apiKeyCreatedByUserId = matched\.createdByUserId \?\? null/);
  });

  it("domínios personalizados: verify e health-check exigem requireDomainWrite", () => {
    const routes = readFileSync(join(controllers, "..", "routes", "customDomain.routes.ts"), "utf8");
    assert.match(routes, /post\("\/:id\/verify",\s*requireDomainWrite,/);
    assert.match(routes, /post\("\/:id\/health-check",\s*requireDomainWrite,/);
  });

  it("spawnVariantPack preserva offerId e isola editorWorkingDocument/manualVisualEdit", () => {
    assert.match(ai, /"editorWorkingDocument"/);
    assert.match(ai, /"manualVisualEdit"/);
    const start = ai.indexOf("async spawnVariantPack(");
    const body = ai.slice(start);
    assert.match(body, /offerId:\s*base\.offerId/);
  });
});

describe("sanitizeMirrorInContentRecord: widgets HTML seguros", () => {
  it("remove meta refresh, base, iframe srcdoc e javascript:/formaction mantendo YouTube", () => {
    const dirty = [
      '<meta http-equiv="refresh" content="0;url=https://evil.example">',
      '<base href="https://evil.example/">',
      '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
      '<a href="  java\tscript:alert(1)">Click</a>',
      '<form action="javascript:alert(1)"><button formaction="vbscript:evil()">Go</button></form>',
      YOUTUBE_EMBED,
    ].join("");
    const cleaned = sanitizeMirrorInContentRecord(doc([htmlWidget("h1", dirty)]));
    const out = (((cleaned.pageDocument as { sections: Array<{ columns: Array<{ widgets: Array<{ content: { code: string } }> }> }> })
      .sections[0].columns[0].widgets[0].content.code));
    assert.ok(!/http-equiv=["']?refresh/i.test(out));
    assert.ok(!/<base\b/i.test(out));
    assert.ok(!/srcdoc=/i.test(out));
    assert.ok(!/javascript:|vbscript:/i.test(out));
    assert.ok(out.includes("youtube.com/embed/dQw4w9WgXcQ"));
  });
});
