import { describe, expect, it } from "vitest";
import { shapeEssentialsPublicCopy } from "./presellEssentialsCopy";

describe("shapeEssentialsPublicCopy", () => {
  it("mostra a fórmula e tira preço, morada e o texto de checkout", () => {
    const copy = shapeEssentialsPublicCopy(
      [
        "Trimoryn is a once-daily capsule for a steady wellness routine.",
        "• Berberine HCL, cinnamon bark extract and konjac fiber.",
        "• 60 day guarantee. Buy now. Total $358.",
        "Address: RedRock Fulfillment, PO Box 12730, Ogden, UT.",
        "Continue to checkout to see current pricing and payment options.",
      ].join("\n\n"),
    );
    expect(copy.lead).toMatch(/once-daily capsule/);
    expect(copy.facts.join(" ")).toMatch(/Berberine/);
    expect(`${copy.lead} ${copy.facts.join(" ")}`).not.toMatch(/\$|PO Box|checkout|guarantee/i);
    expect(copy.facts.length).toBeLessThanOrEqual(4);
  });

  it("não mostra «listing» nem «listed» ao comprador", () => {
    const copy = shapeEssentialsPublicCopy(
      "The listing presents it as a daily habit rather than a stimulant.\n\n• Berberine HCL and cinnamon bark are in the daily capsule for metabolic balance.",
    );
    expect(`${copy.lead} ${copy.facts.join(" ")}`).not.toMatch(/listing|listed/i);
    expect(copy.lead + copy.facts.join(" ")).toMatch(/Berberine/);
  });
});
