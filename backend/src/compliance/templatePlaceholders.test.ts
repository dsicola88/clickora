import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateCompliance } from "./evaluate";
import { extractPresellSignals } from "./extractPresellSignals";
import { findTemplatePlaceholders, placeholderWarningsForPage } from "./templatePlaceholders";
import { buildDeterministicReviewCopy } from "../lib/presellReviewCopy";

/** Documento do editor com a mesma forma que o construtor guarda (secções → colunas → widgets). */
function doc(widgets: unknown[]) {
  return { sections: [{ columns: [{ widgets }] }] };
}
const w = (type: string, content: Record<string, unknown>) => ({ type, content });

describe("findTemplatePlaceholders", () => {
  it("apanha as instruções e os testemunhos fictícios reais dos modelos", () => {
    const samples = [
      "Edit this text to match the official offer you imported",
      "Edit this headline and body to match your offer",
      "Edit this benefit.",
      "Edit the guarantee: unused bottles, refund window",
      "Replace this advertorial copy.",
      "Replace this panel with your formula graphic.",
      "Replace with your offer bullets",
      "Replace with a real review you are allowed to use.",
      "Replace with serving size and timing from the label.",
      "Replace with facility / country of manufacture.",
      "Replace with label directions.",
      "Placeholder quote from a practitioner.",
      "Second placeholder review.",
      "Third placeholder review.",
      "Use this section to describe Aurora Kettle the same way the official offer does.",
      "Do not paste claims from another catalog product.",
      "Edit refund rules. Purple band matches the original layout.",
      "Replace name Edit role / quote in the text widget.",
      "Replace photos and names with your formula.",
      "Summarize why someone would order today.",
      "Explain the mechanism in plain language.",
      "Name 1",
      "Name 2",
      "Edite este texto com a sua oferta",
      "Substitua por o seu produto",
      "Texto de exemplo",
    ];
    for (const s of samples) assert.ok(findTemplatePlaceholders(s).length > 0, s);
  });

  it("não dá falsos positivos em copy legítima de produto", () => {
    const ok = [
      "Bamboo organizer with three compartments for pens and cables.",
      "Replace the filter every three months for best results.",
      "You can replace with a new battery if needed.",
      "Edit your photos with the included software.",
      "Contact the seller and name one item you want to return.",
      "The guarantee covers unused bottles within 60 days.",
      "Our team name is Alpha 1 Studio.",
    ];
    for (const s of ok) assert.deepEqual(findTemplatePlaceholders(s), [], s);
  });

  it("devolve expressões distintas e respeita o limite", () => {
    const text = "Edit this text. Edit this text. Name 1. Name 2. Name 3. Name 4. Name 5.";
    const found = findTemplatePlaceholders(text, 3);
    assert.equal(found.length, 3);
    assert.equal(new Set(found.map((f) => f.toLowerCase())).size, 3);
  });

  it("a copy gerada em inglês (black e white) nunca contém marcadores", () => {
    for (const niche of ["black", "white"] as const) {
      for (const angle of ["landing", "review", "advertorial"] as const) {
        const c = buildDeterministicReviewCopy({
          productName: "Tidy Desk Organizer",
          language: "en",
          generationNiche: niche,
          angle,
          offerFacts: "Bamboo organizer with three compartments.",
        });
        assert.deepEqual(findTemplatePlaceholders(c.salesText), [], `${niche}/${angle}`);
      }
    }
  });
});

describe("placeholderWarningsForPage", () => {
  const base = { title: "Visivra", language: "en", category: null, settings: {}, videoUrl: null };

  it("builder com testemunho fictício e instrução por editar → avisos", () => {
    const warnings = placeholderWarningsForPage({
      ...base,
      type: "builder",
      content: {
        pageDocument: doc([
          w("text", { html: "<p>Visivra is presented on this independent affiliate landing. Edit this text to match the offer.</p>" }),
          w("testimonials", {
            items: [
              { name: "Name 1", quote: "Replace with a real review you are allowed to use." },
              { name: "Name 2", quote: "Second placeholder review." },
            ],
          }),
        ]),
      },
    });
    assert.ok(warnings.length >= 3, warnings.join("|"));
    assert.ok(warnings.some((x) => /edit this text/i.test(x)));
    assert.ok(warnings.some((x) => /name 2/i.test(x)));
  });

  it("builder já editado (texto real) → sem avisos", () => {
    const warnings = placeholderWarningsForPage({
      ...base,
      type: "builder",
      content: {
        pageDocument: doc([
          w("text", { html: "<p>Visivra is a bamboo desk organizer with three compartments. Dimensions are listed at checkout.</p>" }),
          w("testimonials", { items: [{ name: "Sarah M.", quote: "It keeps my desk tidy and the finish looks great." }] }),
        ]),
      },
    });
    assert.deepEqual(warnings, []);
  });

  it("muda quando o operador edita (dinâmico, nada fixo)", () => {
    const withPlaceholder = {
      ...base,
      type: "builder",
      content: { pageDocument: doc([w("text", { html: "<p>Edit this headline and body.</p>" })]) },
    };
    const edited = {
      ...base,
      type: "builder",
      content: { pageDocument: doc([w("text", { html: "<p>A real headline and a real body written for this product.</p>" })]) },
    };
    assert.ok(placeholderWarningsForPage(withPlaceholder).length > 0);
    assert.deepEqual(placeholderWarningsForPage(edited), []);
  });

  it("páginas geradas sem documento do editor não são analisadas", () => {
    assert.deepEqual(
      placeholderWarningsForPage({ ...base, type: "review", content: { sales_text: "Edit this text." } }),
      [],
    );
  });

  it("conteúdo inválido nunca lança erro", () => {
    for (const content of [null, undefined, "x", 42, [], { pageDocument: "not-an-object" }]) {
      assert.deepEqual(placeholderWarningsForPage({ ...base, type: "builder", content }), []);
    }
  });
});

describe("OC-004 usa o mesmo detetor", () => {
  function oc004(widgets: unknown[]) {
    const signals = extractPresellSignals({
      title: "Visivra",
      type: "builder",
      language: "en",
      content: { product_name: "Visivra", pageDocument: doc(widgets) },
      settings: {},
    });
    return evaluateCompliance({ signals }).results.find((r) => r.ruleId === "OC-004");
  }

  it("FAIL com marcadores de modelo, listando-os na evidência", () => {
    const r = oc004([w("text", { html: "<p>Edit this text to match your offer.</p>" })]);
    assert.equal(r?.status, "FAIL");
    assert.ok(r?.evidence.details?.some((d) => /marcador_de_modelo=.*edit this text/i.test(d)));
  });

  it("PASS sem marcadores", () => {
    const r = oc004([w("text", { html: "<p>A bamboo desk organizer with three compartments.</p>" })]);
    assert.equal(r?.status, "PASS");
  });
});
