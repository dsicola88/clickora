/**
 * HTML personalizado em presells: só o dono da conta o cria ou altera.
 *
 * Restrito, em `content`, `settings` e `tracking`:
 * - `html_widget`: código de widgets `type: "html"` do builder;
 * - `custom_code`: código de tracking/personalizado (texto simples é embrulhado em <script> no público);
 * - `mirror_html`: páginas espelhadas importadas (HTML completo);
 * - `active_html`: qualquer outro texto com conteúdo executável (script, handlers on*, javascript:, iframe…),
 *   para que widgets de texto rico não sirvam de atalho.
 *
 * Quem não é dono pode manter o que já existe (guardar, mover, reordenar sem alterar o valor),
 * mas não introduzir, editar nem duplicar estes valores.
 */

export type RestrictedHtmlKind = "html_widget" | "custom_code" | "mirror_html" | "active_html";

export type RestrictedHtmlBlobs = {
  content?: unknown;
  settings?: unknown;
  tracking?: unknown;
};

const CUSTOM_CODE_KEYS = new Set([
  "headerCode",
  "header_code",
  "bodyCode",
  "body_code",
  "footerCode",
  "footer_code",
  "conversionTrackingScript",
  "conversion_tracking_script",
  "headCode",
  "head_code",
  "customCode",
  "custom_code",
  "customHeadCode",
  "custom_head_code",
  "customBodyCode",
  "custom_body_code",
]);

const MIRROR_KEYS = new Set(["importMirrorSrcDoc", "import_mirror_src_doc", "mirrorHtml", "mirror_html"]);

const EXECUTABLE_TAG_RE = /<\s*(script|iframe|frame|frameset|object|embed|applet|base|meta)\b/i;
const EVENT_OR_SRCDOC_ATTR_RE = /<[^>]*[\s/"'](on[a-z]+|srcdoc|formaction)\s*=/i;
const DANGEROUS_URL_ATTR_RE =
  /(href|src|action|formaction|xlink:href|data|poster|background|content)=["']?(javascript|vbscript|data:text\/html)/;
const DANGEROUS_URL_VALUE_RE = /^(javascript|vbscript|data:text\/html)/;

function decodeEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&colon;/gi, ":")
    .replace(/&tab;/gi, "\t")
    .replace(/&newline;/gi, "\n")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'");
}

/** Texto que o browser executaria se fosse injetado como HTML ou usado como URL. */
export function hasActiveHtml(value: string): boolean {
  if (!value) return false;
  if (EXECUTABLE_TAG_RE.test(value) || EVENT_OR_SRCDOC_ATTR_RE.test(value)) return true;
  let compact: string;
  try {
    compact = decodeEntities(value);
  } catch {
    compact = value;
  }
  compact = compact.replace(/[\u0000-\u0020\u007f]+/g, "").toLowerCase();
  if (EXECUTABLE_TAG_RE.test(compact) || EVENT_OR_SRCDOC_ATTR_RE.test(compact)) return true;
  return DANGEROUS_URL_VALUE_RE.test(compact) || DANGEROUS_URL_ATTR_RE.test(compact);
}

type Entry = { kind: RestrictedHtmlKind; key: string };

function normalizeValue(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

const MAX_DEPTH = 64;

function collect(node: unknown, out: Entry[], depth: number): void {
  if (depth > MAX_DEPTH) return;
  if (typeof node === "string") {
    if (hasActiveHtml(node)) out.push({ kind: "active_html", key: normalizeValue(node) });
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) collect(item, out, depth + 1);
    return;
  }
  if (!isRecord(node)) return;
  const isHtmlWidget = node.type === "html" && isRecord(node.content);
  for (const [k, v] of Object.entries(node)) {
    if (typeof v === "string") {
      if (!v.trim()) continue;
      if (MIRROR_KEYS.has(k)) out.push({ kind: "mirror_html", key: normalizeValue(v) });
      else if (CUSTOM_CODE_KEYS.has(k)) out.push({ kind: "custom_code", key: normalizeValue(v) });
      else if (hasActiveHtml(v)) out.push({ kind: "active_html", key: normalizeValue(v) });
      continue;
    }
    if (k === "content" && isHtmlWidget && isRecord(v)) {
      const { code, ...rest } = v;
      if (typeof code === "string" && code.trim()) {
        out.push({ kind: "html_widget", key: normalizeValue(code) });
      }
      collect(rest, out, depth + 1);
      continue;
    }
    collect(v, out, depth + 1);
  }
}

export function collectRestrictedHtml(blob: unknown): Entry[] {
  const out: Entry[] = [];
  collect(blob, out, 0);
  return out;
}

export type RestrictedHtmlViolation = { kind: RestrictedHtmlKind; blob: keyof RestrictedHtmlBlobs };

/**
 * Valores restritos em `next` que não existiam (com a mesma contagem) em `previous`.
 * `previous` nulo = documento novo (criar/duplicar): qualquer valor restrito é violação.
 * Só compara os blobs presentes em `next` — um update sem `settings` não toca nas settings guardadas.
 */
export function findRestrictedHtmlChanges(
  next: RestrictedHtmlBlobs,
  previous: RestrictedHtmlBlobs | null,
): RestrictedHtmlViolation[] {
  const violations: RestrictedHtmlViolation[] = [];
  for (const blob of ["content", "settings", "tracking"] as const) {
    if (next[blob] === undefined || next[blob] === null) continue;
    const known = new Map<string, number>();
    for (const e of collectRestrictedHtml(previous?.[blob])) {
      const id = `${e.kind}\u0000${e.key}`;
      known.set(id, (known.get(id) ?? 0) + 1);
    }
    for (const e of collectRestrictedHtml(next[blob])) {
      const id = `${e.kind}\u0000${e.key}`;
      const left = known.get(id) ?? 0;
      if (left > 0) {
        known.set(id, left - 1);
        continue;
      }
      violations.push({ kind: e.kind, blob });
    }
  }
  return violations;
}
