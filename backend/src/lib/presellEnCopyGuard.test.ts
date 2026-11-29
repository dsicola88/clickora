import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { articleEnLeaks, findEnBuyerLeaks } from "./presellEnCopyGuard";
import {
  buildDeterministicReviewCopy,
  EN_WHITE_DISCLOSURE,
  generatePresellReviewCopy,
  generateTriplePackCopy,
  type PresellCopyAngle,
} from "./presellReviewCopy";

const ANGLES: PresellCopyAngle[] = ["landing", "review", "advertorial"];
const NICHES = ["black", "white"] as const;

/** Grafia britânica/AU que não deve aparecer no texto base (mercado US/CA/AU em conjunto). */
const BRITISH_SPELLING = /\b(summaris|organis|personalis|colour|favour|centre\b|licence\b|programme)/i;

function visibleText(c: ReturnType<typeof buildDeterministicReviewCopy>): string {
  const a = c.article;
  return [
    c.title,
    c.subtitle,
    a.kicker,
    a.headline,
    a.intro,
    a.pillarsTitle,
    a.productNote,
    a.ctaLabel,
    ...a.pillars.flatMap((p) => [p.title, p.body]),
  ].join("\n");
}

describe("presellEnCopyGuard", () => {
  it("detecta vocabulário de bastidores", () => {
    for (const bad of [
      "Compare it with what the ad promised.",
      "the advertised brand",
      "In crowded ad markets",
      "the landing page",
      "via the tracked link",
      "our presell",
      "a sales funnel",
      "Clickora",
      "The price shown on the source page is $49.",
    ]) {
      assert.ok(findEnBuyerLeaks(bad).length > 0, bad);
    }
  });

  it("não dá falsos positivos em texto de produto normal", () => {
    for (const ok of [
      "Bamboo organizer with three compartments for pens and cables.",
      "GPS tracking and heart-rate sensors.",
      "Add the item to your cart and review the shipping address.",
      "Read the return policy before you pay.",
      "The listed price is $49; confirm it at checkout.",
      "Open-source firmware and a power source indicator.",
    ]) {
      assert.deepEqual(findEnBuyerLeaks(ok), [], ok);
    }
  });

  it("white: o corpo não pode falar de afiliado/comissão/independência", () => {
    assert.ok(findEnBuyerLeaks("We earn a commission.", { white: true }).length > 0);
    assert.ok(findEnBuyerLeaks("This independent page", { white: true }).length > 0);
    assert.deepEqual(findEnBuyerLeaks("We earn a commission."), []);
  });

  it("articleEnLeaks permite a divulgação no productNote do white", () => {
    const article = {
      kicker: "Product overview",
      headline: "Desk Organizer: product overview",
      intro: "Bamboo organizer with three compartments.",
      pillarsTitle: "Before you buy",
      pillars: [{ title: "Details", body: "Confirm the size at checkout." }],
      productNote: EN_WHITE_DISCLOSURE,
      ctaLabel: "See the offer",
    };
    assert.deepEqual(articleEnLeaks(article, true), []);
  });
});

describe("texto determinístico EN (black e white, todos os ângulos)", () => {
  for (const niche of NICHES) {
    for (const angle of ANGLES) {
      it(`${niche}/${angle}: sem fugas, sem grafia britânica, sem «official» no CTA`, () => {
        const c = buildDeterministicReviewCopy({
          productName: "Tidy Desk Organizer",
          language: "en",
          generationNiche: niche,
          offerFacts: "Bamboo organizer with three compartments for pens and cables.",
          priceMention: "$29.99",
          angle,
        });
        const text = visibleText(c);
        assert.deepEqual(findEnBuyerLeaks(text), [], text);
        assert.equal(BRITISH_SPELLING.test(text), false, text);
        assert.equal(/official/i.test(c.article.ctaLabel), false, c.article.ctaLabel);
        assert.equal(/\b(?:miracle|cure)\b/i.test(text), false, text);
        assert.equal(articleEnLeaks(c.article, niche === "white").length, 0);
        // Divulgação de comissão sempre presente (FTC) e com a mesma frase em todo o produto.
        assert.ok(c.article.productNote.startsWith(EN_WHITE_DISCLOSURE), c.article.productNote);
      });

      it(`${niche}/${angle}: sem factos nem preço também não vaza`, () => {
        const c = buildDeterministicReviewCopy({
          productName: "Tidy Desk Organizer",
          language: "en",
          generationNiche: niche,
          angle,
        });
        assert.deepEqual(findEnBuyerLeaks(visibleText(c)), []);
      });
    }
  }

  it("black não assume que o produto é suplemento (sem «ingredients»/«composition» fixos)", () => {
    for (const angle of ANGLES) {
      const c = buildDeterministicReviewCopy({
        productName: "Tidy Desk Organizer",
        language: "en",
        generationNiche: "black",
        angle,
      });
      const fixed = c.article.pillars.map((p) => `${p.title} ${p.body}`).join(" ");
      assert.equal(/composition/i.test(fixed), false, fixed);
      // «ingredients» só aparece condicionado («where they apply»).
      if (/ingredients/i.test(fixed)) assert.match(fixed, /where (they )?apply|where relevant/i);
    }
  });
});

describe("saída da IA em EN é validada antes de chegar ao comprador", () => {
  const realFetch = globalThis.fetch;
  const prevKey = process.env.OPENAI_API_KEY;
  afterEach(() => {
    globalThis.fetch = realFetch;
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevKey;
  });

  function mockOpenAi(content: unknown) {
    process.env.OPENAI_API_KEY = "test-key-not-real";
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(content) } }],
          usage: { prompt_tokens: 1, completion_tokens: 1 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      )) as typeof fetch;
  }

  const longIntro =
    "The Tidy Desk Organizer is a bamboo desk accessory with three compartments for pens, cables and small items. " +
    "It is designed to keep a work surface tidy and easy to use day to day. Check the dimensions and finish on the seller’s page before you order.";
  const pillars = [
    { title: "Details", body: "Confirm the size and finish with the seller before you order, and compare them with the photos shown above." },
    { title: "Delivery", body: "Delivery time and cost are shown at checkout. Read the return policy before you complete the purchase." },
    { title: "Support", body: "Keep your order confirmation and contact the seller if anything does not match what you expected to receive." },
  ];

  it("saída limpa é aceite; white força a divulgação fixa", async () => {
    mockOpenAi({
      title: "Tidy Desk Organizer",
      subtitle: "Product details and key information.",
      article: {
        kicker: "Product overview",
        headline: "Tidy Desk Organizer: product overview",
        intro: longIntro,
        pillars_title: "Before you buy",
        pillars,
        product_note: "Some other note the model invented.",
        cta_label: "See the offer",
      },
    });
    const c = await generatePresellReviewCopy({
      productName: "Tidy Desk Organizer",
      language: "en",
      generationNiche: "white",
    });
    assert.equal(c.source, "llm");
    assert.equal(c.article.productNote, EN_WHITE_DISCLOSURE);
    assert.equal(c.article.intro, longIntro);
  });

  it("saída com «ad»/«landing»/«tracked link» cai no texto determinístico", async () => {
    mockOpenAi({
      subtitle: "Match the ad with the landing page.",
      article: {
        kicker: "Guide",
        headline: "Tidy Desk Organizer: what to check",
        intro: `${longIntro} Compare it with what the ad promised on the landing page.`,
        pillars_title: "Checklist",
        pillars,
        product_note: "We may earn a commission via the tracked link.",
        cta_label: "Continue",
      },
    });
    const fb = buildDeterministicReviewCopy({ productName: "Tidy Desk Organizer", language: "en", generationNiche: "black" });
    const c = await generatePresellReviewCopy({
      productName: "Tidy Desk Organizer",
      language: "en",
      generationNiche: "black",
    });
    assert.deepEqual(c.article, fb.article);
    assert.equal(c.subtitle, fb.subtitle);
    assert.deepEqual(findEnBuyerLeaks(visibleText(c)), []);
  });

  it("white: corpo com «affiliate»/«commission» é rejeitado", async () => {
    mockOpenAi({
      article: {
        kicker: "Product overview",
        headline: "Tidy Desk Organizer: product overview",
        intro: `${longIntro} As an independent affiliate we earn a commission.`,
        pillars_title: "Before you buy",
        pillars,
        product_note: EN_WHITE_DISCLOSURE,
        cta_label: "See the offer",
      },
    });
    const fb = buildDeterministicReviewCopy({ productName: "Tidy Desk Organizer", language: "en", generationNiche: "white" });
    const c = await generatePresellReviewCopy({
      productName: "Tidy Desk Organizer",
      language: "en",
      generationNiche: "white",
    });
    assert.deepEqual(c.article, fb.article);
  });

  it("black: product_note sem divulgação recebe a frase fixa", async () => {
    mockOpenAi({
      article: {
        kicker: "Buyer’s guide",
        headline: "Tidy Desk Organizer: what to check",
        intro: longIntro,
        pillars_title: "Checklist",
        pillars,
        product_note: "General information only.",
        cta_label: "See the offer",
      },
    });
    const c = await generatePresellReviewCopy({
      productName: "Tidy Desk Organizer",
      language: "en",
      generationNiche: "black",
    });
    assert.equal(c.source, "llm");
    assert.ok(c.article.productNote.startsWith(EN_WHITE_DISCLOSURE));
  });

  it("pacote de 3 ângulos aplica a mesma guarda", async () => {
    const leaky = {
      subtitle: "Ad and landing should match.",
      article: {
        kicker: "Guide",
        headline: "Tidy Desk Organizer: guide",
        intro: `${longIntro} The ad and the landing should say the same thing.`,
        pillars_title: "Checklist",
        pillars,
        product_note: "We may earn a commission.",
        cta_label: "Continue",
      },
    };
    mockOpenAi({ landing: leaky, review: leaky, advertorial: leaky });
    const pack = await generateTriplePackCopy({
      productName: "Tidy Desk Organizer",
      language: "en",
      generationNiche: "black",
    });
    for (const angle of ANGLES) {
      assert.deepEqual(findEnBuyerLeaks(visibleText(pack[angle])), [], angle);
    }
  });
});
