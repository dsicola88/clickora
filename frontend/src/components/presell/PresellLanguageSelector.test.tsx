import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PresellLanguageSelector } from "./PresellLanguageSelector";

describe("PresellLanguageSelector", () => {
  it("em páginas EN não mostra texto em português", () => {
    render(<PresellLanguageSelector language="en" override={null} onModeChange={vi.fn()} />);
    expect(screen.getByText("Interface language")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Idioma|página|Automático/);
  });

  it("em páginas PT mantém os rótulos em português", () => {
    render(<PresellLanguageSelector language="pt-BR" override={null} onModeChange={vi.fn()} />);
    expect(screen.getByText("Idioma da interface")).toBeTruthy();
  });
});
