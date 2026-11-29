/**
 * Isolamento de widgets HTML num iframe sandbox (fase 2, atrás de `VITE_HTML_WIDGET_SANDBOX=1`).
 *
 * Sem `allow-same-origin` o documento do iframe tem origem opaca: scripts correm, mas não leem
 * cookies, localStorage, sessão nem o DOM do painel/presell. Links e formulários abrem no topo
 * (`<base target="_top">`), para que CTAs → `/track/r/` continuem a navegar a página inteira.
 */

export const HTML_SANDBOX_FLAGS = [
  "allow-scripts",
  "allow-forms",
  "allow-popups",
  "allow-popups-to-escape-sandbox",
  "allow-top-navigation-by-user-activation",
].join(" ");

/** Permissões que embeds legítimos (vídeo) pedem ao iframe pai. */
export const HTML_SANDBOX_ALLOW = "autoplay; encrypted-media; fullscreen; picture-in-picture";

export const HTML_FRAME_HEIGHT_MESSAGE = "clickora:html-frame-height";

export const HTML_FRAME_MAX_HEIGHT = 20000;

export function isHtmlWidgetSandboxEnabled(): boolean {
  return String(import.meta.env.VITE_HTML_WIDGET_SANDBOX ?? "").trim() === "1";
}

export function safeFrameId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80) || "frame";
}

/** `documentElement.scrollHeight` nunca desce abaixo da altura actual do iframe — mede-se a caixa do `<html>`. */
function heightReporterScript(frameId: string): string {
  const id = JSON.stringify(safeFrameId(frameId));
  const type = JSON.stringify(HTML_FRAME_HEIGHT_MESSAGE);
  return (
    "<script>(function(){" +
    `var id=${id},type=${type};` +
    "function send(){var d=document.documentElement,b=document.body;" +
    "var h=Math.ceil(Math.max(d?d.getBoundingClientRect().height:0,b?b.scrollHeight:0));" +
    "try{parent.postMessage({type:type,id:id,height:h},'*');}catch(e){}}" +
    "if(typeof ResizeObserver!=='undefined'){try{var ro=new ResizeObserver(send);ro.observe(document.documentElement);if(document.body)ro.observe(document.body);}catch(e){}}" +
    "window.addEventListener('load',send);setTimeout(send,0);setTimeout(send,400);" +
    "})();</script>"
  );
}

const HEAD_BITS =
  '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<base target="_top"><style>html,body{margin:0;padding:0;}</style>';

/** Documento completo para `srcdoc`, com alvo de navegação no topo e reporte de altura. */
export function buildSandboxSrcDoc(code: string, frameId: string): string {
  const reporter = heightReporterScript(frameId);
  const raw = code ?? "";
  if (/<html[\s>]/i.test(raw)) {
    let doc = raw;
    if (/<head[^>]*>/i.test(doc)) doc = doc.replace(/<head[^>]*>/i, (m) => `${m}${HEAD_BITS}`);
    else doc = doc.replace(/<html[^>]*>/i, (m) => `${m}<head>${HEAD_BITS}</head>`);
    if (/<\/body>/i.test(doc)) doc = doc.replace(/<\/body>/i, `${reporter}</body>`);
    else doc = `${doc}${reporter}`;
    return /^\s*<!doctype/i.test(doc) ? doc : `<!doctype html>${doc}`;
  }
  return `<!doctype html><html><head>${HEAD_BITS}</head><body>${raw}${reporter}</body></html>`;
}

/**
 * Players de vídeo/mapas não funcionam dentro do sandbox opaco (o sandbox propaga-se ao iframe filho).
 * Quando o widget é só um embed destes fornecedores, o iframe é renderizado directamente: fica na origem
 * do fornecedor (cross-origin, sem acesso ao painel) e com sandbox próprio.
 */
export const TRUSTED_EMBED_SANDBOX =
  "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms";

const TRUSTED_EMBED_HOSTS: Array<{ host: RegExp; path?: RegExp }> = [
  { host: /^(www\.)?youtube(-nocookie)?\.com$/, path: /^\/embed\// },
  { host: /^player\.vimeo\.com$/, path: /^\/video\// },
  { host: /^fast\.wistia\.(net|com)$/, path: /^\/embed\// },
  { host: /^(www|maps)\.google\.com$/, path: /^\/maps\/embed/ },
  { host: /^(www\.)?loom\.com$/, path: /^\/embed\// },
  { host: /^(www\.)?dailymotion\.com$/, path: /^\/embed\// },
  { host: /^geo\.dailymotion\.com$/, path: /^\/player/ },
];

const TRUSTED_ALLOW_TOKENS = new Set([
  "autoplay",
  "encrypted-media",
  "fullscreen",
  "picture-in-picture",
  "clipboard-write",
  "accelerometer",
  "gyroscope",
  "web-share",
]);

const EMBED_WRAPPER_TAGS = new Set(["DIV", "P", "CENTER", "FIGURE", "SPAN", "BR"]);

export type TrustedEmbed = { src: string; title: string; allow: string; aspectRatio: number; maxWidth: number | null };

export function isTrustedEmbedSrc(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw.trim().startsWith("//") ? `https:${raw.trim()}` : raw.trim());
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return TRUSTED_EMBED_HOSTS.some((p) => p.host.test(url.hostname) && (!p.path || p.path.test(url.pathname)));
}

function positivePx(raw: string | null): number | null {
  if (!raw || !/^\s*\d+(\.\d+)?\s*(px)?\s*$/i.test(raw)) return null;
  const n = parseFloat(raw);
  return n > 0 ? n : null;
}

/** `null` quando o código tem algo além de embeds confiáveis (texto, scripts, outros elementos) → sandbox. */
export function extractTrustedEmbeds(code: string): TrustedEmbed[] | null {
  if (!code || !/<iframe[\s>]/i.test(code) || typeof DOMParser === "undefined") return null;
  const doc = new DOMParser().parseFromString(code, "text/html");
  if (doc.head.children.length > 0) return null;
  const embeds: TrustedEmbed[] = [];
  const walk = (node: Node): boolean => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === Node.COMMENT_NODE) continue;
      if (child.nodeType === Node.TEXT_NODE) {
        if ((child.textContent ?? "").trim()) return false;
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) return false;
      const el = child as Element;
      if (el.tagName === "IFRAME") {
        const src = el.getAttribute("src") ?? "";
        if (!isTrustedEmbedSrc(src) || el.hasAttribute("srcdoc")) return false;
        const w = positivePx(el.getAttribute("width"));
        const h = positivePx(el.getAttribute("height"));
        const allow = (el.getAttribute("allow") ?? "")
          .split(";")
          .map((t) => t.trim().split(/\s+/)[0]?.toLowerCase() ?? "")
          .filter((t) => TRUSTED_ALLOW_TOKENS.has(t));
        if (el.hasAttribute("allowfullscreen") && !allow.includes("fullscreen")) allow.push("fullscreen");
        embeds.push({
          src: src.trim().startsWith("//") ? `https:${src.trim()}` : src.trim(),
          title: (el.getAttribute("title") ?? "").slice(0, 200) || "Embedded video",
          allow: allow.join("; "),
          aspectRatio: w && h ? w / h : 16 / 9,
          maxWidth: w,
        });
        continue;
      }
      if (!EMBED_WRAPPER_TAGS.has(el.tagName)) return false;
      if (Array.from(el.attributes).some((a) => /^on/i.test(a.name))) return false;
      if (!walk(el)) return false;
    }
    return true;
  };
  if (!walk(doc.body)) return null;
  return embeds.length > 0 ? embeds : null;
}

export function parseFrameHeightMessage(data: unknown, frameId: string): number | null {
  if (!data || typeof data !== "object") return null;
  const d = data as { type?: unknown; id?: unknown; height?: unknown };
  if (d.type !== HTML_FRAME_HEIGHT_MESSAGE || d.id !== safeFrameId(frameId)) return null;
  const h = Number(d.height);
  if (!Number.isFinite(h) || h < 0) return null;
  return Math.min(Math.ceil(h), HTML_FRAME_MAX_HEIGHT);
}
