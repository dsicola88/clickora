import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildEssentialsSalesText, essentialsSubtitle } from "./presellEssentialsCopy.js";

const LETTER = `
Featuring ingredients such as Berberine HCL, Cinnamon Bark Extract, Konjac Fiber and Alpha Lipoic Acid, the formula is designed to support a daily wellness routine.

Rather than relying on harsh stimulants, Trimoryn is a once-daily capsule that is simple to keep in a routine.

60 day guarantee Buy now Total $358. Save 50% OFF. FREE SHIPPING.

Order Status Inquiries: +1 (323) 391-7425
Address: RedRock Fulfillment, PO Box 12730, Ogden, UT 84412

The content on this website is provided for informational purposes only and is not intended to diagnose, treat, or prevent any disease.

Continue to checkout to see current pricing and payment options. Availability and pricing can change. Check the latest details before you order.
`;

describe("buildEssentialsSalesText", () => {
  it("fica na fórmula e corta preço, morada, garantia e checkout", () => {
    const out = buildEssentialsSalesText({
      productName: "Trimoryn",
      paragraphs: LETTER.split(/\n\n+/),
    });
    assert.match(out, /Berberine HCL/i);
    assert.match(out, /once-daily capsule/i);
    assert.doesNotMatch(out, /\$|guarantee|PO Box|391-7425|checkout|informational purposes|Availability/i);
    assert.ok(out.length < 700);
    const bullets = out.split("\n").filter((l) => l.startsWith("• "));
    assert.ok(bullets.length <= 4);
  });

  it("tira a voz de bastidor que um comprador dos EUA lê como fuga", () => {
    const out = buildEssentialsSalesText({
      productName: "Trimoryn",
      paragraphs: [
        "The listing presents it as a daily habit rather than a stimulant.",
        "Berberine HCL and cinnamon bark are in the daily capsule for metabolic balance.",
      ],
    });
    assert.doesNotMatch(out, /listing|listed|seller|this page/i);
    assert.match(out, /Berberine HCL/);
  });

  it("não inventa o texto explicativo do modelo", () => {
    const out = buildEssentialsSalesText({
      productName: "Trimoryn",
      description: "A short daily capsule with a published ingredient list.",
      paragraphs: ["What this page covers. Confirm the product name before you buy."],
    });
    assert.doesNotMatch(out, /What this page covers|before you buy|Continue to checkout/i);
    assert.match(out, /ingredient list/i);
  });
});

describe("essentialsSubtitle", () => {
  it("descarta a manchete de venda longa", () => {
    assert.equal(
      essentialsSubtitle("Trimoryn: What Women Over 40 Should Know Before Buying", "Trimoryn"),
      "",
    );
    assert.equal(essentialsSubtitle("Once-daily capsule.", "Trimoryn"), "Once-daily capsule.");
  });
});
