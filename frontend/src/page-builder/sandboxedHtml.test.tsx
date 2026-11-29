import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import {
  HTML_FRAME_HEIGHT_MESSAGE,
  HTML_FRAME_MAX_HEIGHT,
  HTML_SANDBOX_FLAGS,
  TRUSTED_EMBED_SANDBOX,
  buildSandboxSrcDoc,
  extractTrustedEmbeds,
  isHtmlWidgetSandboxEnabled,
  isTrustedEmbedSrc,
  parseFrameHeightMessage,
  safeFrameId,
} from "./sandboxedHtml";
import { SandboxedHtmlFrame } from "./widgets/SandboxedHtmlFrame";
import { HtmlWidget } from "./widgets/HtmlWidget";
import type { WidgetNode } from "./types";

const FORM = '<form action="/track/r/abc" method="get"><input name="email"><button>Go</button></form>';

describe("sandbox de widgets HTML: flags", () => {
  it("nunca inclui allow-same-origin (origem opaca: sem cookies, storage nem DOM do painel)", () => {
    expect(HTML_SANDBOX_FLAGS).not.toContain("allow-same-origin");
    expect(HTML_SANDBOX_FLAGS).toContain("allow-scripts");
    expect(HTML_SANDBOX_FLAGS).toContain("allow-forms");
    expect(HTML_SANDBOX_FLAGS).toContain("allow-top-navigation-by-user-activation");
    expect(HTML_SANDBOX_FLAGS).not.toMatch(/allow-top-navigation(\s|$)/);
  });
});

describe("buildSandboxSrcDoc", () => {
  it("fragmento: documento completo com alvo _top, código e reporte de altura", () => {
    const doc = buildSandboxSrcDoc(FORM, "w1");
    expect(doc.startsWith("<!doctype html>")).toBe(true);
    expect(doc).toContain('<base target="_top">');
    expect(doc).toContain(FORM);
    expect(doc).toContain(HTML_FRAME_HEIGHT_MESSAGE);
    expect(doc.indexOf(FORM)).toBeLessThan(doc.indexOf(HTML_FRAME_HEIGHT_MESSAGE));
  });

  it("documento completo: injeta no <head> e antes de </body>, mantendo o <base href> do espelho", () => {
    const page = '<html lang="en"><head><base href="https://cdn.example.com/"><title>x</title></head><body><p>ok</p></body></html>';
    const doc = buildSandboxSrcDoc(page, "w2");
    expect(doc).toMatch(/<head><meta charset="utf-8">.*<base target="_top">.*<base href="https:\/\/cdn\.example\.com\/">/s);
    expect(doc.indexOf(HTML_FRAME_HEIGHT_MESSAGE)).toBeLessThan(doc.indexOf("</body>"));
  });

  it("id do frame não permite fechar o script de reporte", () => {
    expect(safeFrameId('a"</script><script>alert(1)//')).toBe("ascriptscriptalert1");
    expect(buildSandboxSrcDoc("<p>x</p>", '"</script>')).not.toContain('"</script>"');
  });
});

describe("extractTrustedEmbeds (players fora do sandbox opaco)", () => {
  const YT = '<iframe width="560" height="315" src="https://www.youtube.com/embed/M7lc1UVf-VE" title="VSL" allow="accelerometer; autoplay; camera; encrypted-media" allowfullscreen></iframe>';

  it("YouTube puro e com wrapper responsivo", () => {
    const [e] = extractTrustedEmbeds(YT)!;
    expect(e.src).toBe("https://www.youtube.com/embed/M7lc1UVf-VE");
    expect(e.allow).toBe("accelerometer; autoplay; encrypted-media; fullscreen");
    expect(e.aspectRatio).toBeCloseTo(560 / 315);
    expect(e.maxWidth).toBe(560);
    const wrapped = `<div style="position:relative;padding-bottom:56.25%"><!-- vsl -->\n${YT.replace('width="560" height="315" ', 'style="position:absolute;width:100%;height:100%" ')}</div>`;
    expect(extractTrustedEmbeds(wrapped)).toHaveLength(1);
    expect(extractTrustedEmbeds('<iframe src="https://player.vimeo.com/video/76979871"></iframe>')).toHaveLength(1);
    expect(extractTrustedEmbeds('<iframe src="https://www.google.com/maps/embed?pb=x"></iframe>')).toHaveLength(1);
  });

  it("qualquer coisa além do embed confiável → sandbox", () => {
    expect(extractTrustedEmbeds(`${YT}<p>Texto</p>`)).toBeNull();
    expect(extractTrustedEmbeds(`${YT}<script>alert(1)</script>`)).toBeNull();
    expect(extractTrustedEmbeds(`<div onclick="x()">${YT}</div>`)).toBeNull();
    expect(extractTrustedEmbeds(`${YT}<a href="/track/r/x">CTA</a>`)).toBeNull();
    expect(extractTrustedEmbeds('<iframe src="https://www.youtube.com/embed/x" srcdoc="<script>1</script>"></iframe>')).toBeNull();
    expect(extractTrustedEmbeds("<p>sem iframe</p>")).toBeNull();
  });

  it("só https e hosts/caminhos da allowlist", () => {
    expect(isTrustedEmbedSrc("http://www.youtube.com/embed/x")).toBe(false);
    expect(isTrustedEmbedSrc("https://www.youtube.com.evil.com/embed/x")).toBe(false);
    expect(isTrustedEmbedSrc("https://evil.com/?u=https://www.youtube.com/embed/x")).toBe(false);
    expect(isTrustedEmbedSrc("https://www.youtube.com/watch?v=x")).toBe(false);
    expect(isTrustedEmbedSrc("javascript:alert(1)")).toBe(false);
    expect(isTrustedEmbedSrc("https://user@www.youtube.com/embed/x")).toBe(false);
    expect(isTrustedEmbedSrc("//www.youtube-nocookie.com/embed/x")).toBe(true);
    expect(isTrustedEmbedSrc("https://fast.wistia.net/embed/iframe/abc")).toBe(true);
  });
});

describe("parseFrameHeightMessage", () => {
  it("aceita só o tipo e o id esperados, com limite máximo", () => {
    expect(parseFrameHeightMessage({ type: HTML_FRAME_HEIGHT_MESSAGE, id: "w1", height: 321.2 }, "w1")).toBe(322);
    expect(parseFrameHeightMessage({ type: HTML_FRAME_HEIGHT_MESSAGE, id: "w2", height: 300 }, "w1")).toBeNull();
    expect(parseFrameHeightMessage({ type: "other", id: "w1", height: 300 }, "w1")).toBeNull();
    expect(parseFrameHeightMessage({ type: HTML_FRAME_HEIGHT_MESSAGE, id: "w1", height: -5 }, "w1")).toBeNull();
    expect(parseFrameHeightMessage({ type: HTML_FRAME_HEIGHT_MESSAGE, id: "w1", height: 9e9 }, "w1")).toBe(HTML_FRAME_MAX_HEIGHT);
    expect(parseFrameHeightMessage("x", "w1")).toBeNull();
  });
});

describe("SandboxedHtmlFrame", () => {
  it("renderiza iframe sandbox com o código em srcdoc", () => {
    const { container } = render(<SandboxedHtmlFrame code={FORM} frameId="w1" title="Embedded content" />);
    const frame = container.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe(HTML_SANDBOX_FLAGS);
    expect(frame.getAttribute("srcdoc")).toContain(FORM);
    expect(frame.style.pointerEvents).toBe("");
  });

  it("no canvas do builder não captura cliques", () => {
    const { container } = render(<SandboxedHtmlFrame code={FORM} frameId="w1" title="x" interactive={false} />);
    expect(container.querySelector("iframe")!.style.pointerEvents).toBe("none");
  });

  it("altura só muda com mensagem do próprio iframe", () => {
    const { container } = render(<SandboxedHtmlFrame code={FORM} frameId="w1" title="x" />);
    const frame = container.querySelector("iframe")!;
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data: { type: HTML_FRAME_HEIGHT_MESSAGE, id: "w1", height: 900 }, source: window }));
    });
    expect(frame.style.height).toBe("150px");
    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { type: HTML_FRAME_HEIGHT_MESSAGE, id: "w1", height: 480 },
          source: frame.contentWindow,
        }),
      );
    });
    expect(frame.style.height).toBe("480px");
  });
});

describe("HtmlWidget com e sem a flag", () => {
  afterEach(() => vi.unstubAllEnvs());
  const widget = { id: "w-html", type: "html", content: { code: FORM }, styles: {} } as unknown as WidgetNode;

  it("sem flag: shadow DOM (comportamento actual), sem iframe", () => {
    vi.stubEnv("VITE_HTML_WIDGET_SANDBOX", "");
    expect(isHtmlWidgetSandboxEnabled()).toBe(false);
    const { container } = render(<HtmlWidget widget={widget} device="desktop" />);
    expect(container.querySelector("iframe")).toBeNull();
    expect(container.querySelector('[data-presell-html-fold="1"]')).not.toBeNull();
  });

  it("com flag: iframe sandbox", () => {
    vi.stubEnv("VITE_HTML_WIDGET_SANDBOX", "1");
    expect(isHtmlWidgetSandboxEnabled()).toBe(true);
    const { container } = render(<HtmlWidget widget={widget} device="desktop" />);
    const frame = container.querySelector("iframe")!;
    expect(frame).not.toBeNull();
    expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
  });

  it("com flag e embed YouTube puro: iframe directo do fornecedor, sem srcdoc", () => {
    vi.stubEnv("VITE_HTML_WIDGET_SANDBOX", "1");
    const yt = { ...widget, content: { code: '<iframe src="https://www.youtube.com/embed/M7lc1UVf-VE"></iframe>' } } as WidgetNode;
    const { container } = render(<HtmlWidget widget={yt} device="desktop" />);
    const frame = container.querySelector("iframe")!;
    expect(frame.getAttribute("data-presell-html-trusted-embed")).toBe("1");
    expect(frame.getAttribute("src")).toBe("https://www.youtube.com/embed/M7lc1UVf-VE");
    expect(frame.hasAttribute("srcdoc")).toBe(false);
    expect(frame.getAttribute("sandbox")).toBe(TRUSTED_EMBED_SANDBOX);
  });
});
