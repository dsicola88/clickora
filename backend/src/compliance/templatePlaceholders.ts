/**
 * Marcadores de modelo que o operador deve substituir antes de publicar
 * («Edit this text…», «Placeholder quote…», «Name 2»). Se chegarem ao visitante, mostram
 * instruções internas ou testemunhos fictícios — nunca devem passar despercebidos.
 *
 * Deteção dinâmica e remoção segura na publicação: remove apenas frases/blocos de instrução
 * interna destinados ao operador, preservando todo o conteúdo comercial legítimo.
 */

import { extractPresellSignals } from "./extractPresellSignals";

const PLACEHOLDER_PATTERNS: RegExp[] = [
  // EN — instruções de edição deixadas nos modelos
  /\bedit (?:this|the) (?:text|headline|body|benefit|list|block|answer|advertorial|seal|guarantee|copy|paragraph)\b/gi,
  /\breplace (?:with (?:your|a real|label|serving|facility)|this (?:advertorial|panel|block|text|copy|headline))\b/gi,
  /\bedit (?:refund rules|role \/ quote)\b/gi,
  /\breplace (?:name|photos and names)\b/gi,
  /\buse (?:this section to (?:describe|explain|summari[sz]e)|the properties panel to change)\b/gi,
  /\bbuild great pages by dragging widgets\b/gi,
  /\bpurple band matches the original layout\b/gi,
  /\bchange colors in the section styles\b/gi,
  /\brepeat the cta below\b/gi,
  /\bdo not paste claims\b/gi,
  /\b(?:summari[sz]e why someone would order today|explain the mechanism in plain language)\b/gi,
  // EN — testemunhos / imagens fictícias
  /\b(?:(?:first|second|third) )?placeholder (?:quote|review|text|testimonial|image|copy)\b/gi,
  /\bName [1-9]\b/g,
  // PT
  /\bedite (?:este|esta|o|a) (?:texto|título|titulo|bloco|lista)\b/gi,
  /\bsubstitua (?:por|com) (?:o seu|a sua|o teu|a tua|um|uma|texto da sua|depoimento)/gi,
  /\bsubstitui (?:copy|o problema|depoimentos|as listas|por screenshot)\b/gi,
  /\bexplique o que o visitante vai ganhar ao participar\b/gi,
  /\buse uma única promessa clara\b/gi,
  /\bapresente o benefício principal em duas linhas\b/gi,
  /\bsegundo depoimento curto\s*[—-]\s*foco no resultado\b/gi,
  /\bligue (?:o botão|os botões) ao (?:link público da presell|teu funil ou calendário)\b/gi,
  /\btexto de exemplo\b/gi,
];

/** Padrões por frase/parágrafo para remoção cirúrgica sem estragar copy comercial legítima. */
const SENTENCE_INSTRUCTION_RES: RegExp[] = [
  /\bedit (?:this|the) (?:text|headline|body|benefit|list|block|answer|advertorial|seal|guarantee|copy|paragraph)\b/i,
  /\breplace (?:with (?:your|a real|label|serving|facility)|this (?:advertorial|panel|block|text|copy|headline))\b/i,
  /\bedit (?:refund rules|role\s*\/\s*quote)\b/i,
  /\breplace (?:name|photos and names)\b/i,
  /\buse (?:this section to (?:describe|explain|summari[sz]e)|the properties panel to change)\b/i,
  /\bbuild great pages by dragging widgets\b/i,
  /\bpurple band matches the original layout\b/i,
  /\bchange colors in the section styles\b/i,
  /\brepeat the cta below\b/i,
  /\bdo not paste claims\b/i,
  /\b(?:summari[sz]e why someone would order today|explain the mechanism in plain language)\b/i,
  /\b(?:(?:first|second|third) )?placeholder (?:quote|review|text|testimonial|image|copy)\b/i,
  /\bedite (?:este|esta|o|a) (?:texto|título|titulo|bloco|lista)\b/i,
  /\bsubstitua (?:por|com) (?:o seu|a sua|o teu|a tua|um|uma|texto da sua|depoimento)\b/i,
  /\bsubstitui (?:copy|o problema|depoimentos|as listas|por screenshot)\b/i,
  /\bexplique o que o visitante vai ganhar ao participar\b/i,
  /\buse uma única promessa clara\b/i,
  /\bapresente o benefício principal em duas linhas\b/i,
  /\bsegundo depoimento curto\s*[—-]\s*foco no resultado\b/i,
  /\bligue (?:o botão|os botões) ao (?:link público da presell|teu funil ou calendário)\b/i,
  /\btexto de exemplo\b/i,
];

const FAKE_TESTIMONIAL_NAME_RE =
  /^(?:Name [1-9]|Cliente [A-Z]|Cliente satisfeito|Replace name)$/i;

/** Expressões de marcador distintas encontradas no texto (máx. `limit`). */
export function findTemplatePlaceholders(text: string, limit = 8): string[] {
  const found = new Map<string, string>();
  const source = String(text || "");
  for (const re of PLACEHOLDER_PATTERNS) {
    for (const m of source.matchAll(re)) {
      const key = m[0].toLowerCase();
      if (!found.has(key)) found.set(key, m[0]);
      if (found.size >= limit) return [...found.values()];
    }
  }
  return [...found.values()];
}

function isOperatorInstructionSegment(segment: string): boolean {
  const plain = segment
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return false;
  if (FAKE_TESTIMONIAL_NAME_RE.test(plain)) return true;
  return SENTENCE_INSTRUCTION_RES.some((re) => re.test(plain));
}

function cleanPlainSentenceChunks(raw: string): { value: string; removed: string[] } {
  const removed: string[] = [];
  const lines = raw.split(/\n+/);
  const keptLines: string[] = [];

  for (const line of lines) {
    const sentences = line.split(/(?<=[.!?])\s+/);
    const keptSentences: string[] = [];
    for (const s of sentences) {
      const trimmed = s.trim();
      if (!trimmed) continue;
      if (isOperatorInstructionSegment(trimmed)) {
        removed.push(trimmed.slice(0, 120));
      } else {
        keptSentences.push(trimmed);
      }
    }
    if (keptSentences.length > 0) {
      keptLines.push(keptSentences.join(" "));
    }
  }

  return { value: keptLines.join("\n").trim(), removed };
}

/**
 * Remove frases/parágrafos de instrução interna em HTML ou texto simples, preservando tags
 * estruturais e qualquer conteúdo comercial legítimo no mesmo bloco.
 */
export function stripOperatorInstructionsFromText(raw: string): { value: string; removed: string[] } {
  if (!raw || typeof raw !== "string") return { value: raw, removed: [] };
  if (!/[<][a-z]/i.test(raw)) {
    return cleanPlainSentenceChunks(raw);
  }

  const removed: string[] = [];
  // Primeiro remove blocos <p> / <li> / <div> inteiros que só contenham instruções de operador.
  let out = raw.replace(
    /<(p|li|span|div|small)\b[^>]*>([\s\S]*?)<\/\1>/gi,
    (full, tag: string, inner: string) => {
      // Não colapsar contentores que encerram outros blocos ou botões/links/imagens reais.
      if (/<(?:a|button|img|iframe|form|input|ul|ol|p|div)\b/i.test(inner)) {
        return full;
      }
      const cleaned = cleanPlainSentenceChunks(inner);
      if (cleaned.removed.length === 0) return full;
      removed.push(...cleaned.removed);
      if (!cleaned.value) return "";
      const openTagMatch = full.match(/^<[^>]+>/);
      const openTag = openTagMatch ? openTagMatch[0] : `<${tag}>`;
      return `${openTag}${cleaned.value}</${tag}>`;
    },
  );

  // Caso ainda reste texto solto com marcador (ex.: mistura de <strong>/texto fora de <p> simples).
  const plainRemaining = out.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (plainRemaining && isOperatorInstructionSegment(plainRemaining)) {
    const cleaned = cleanPlainSentenceChunks(plainRemaining);
    if (cleaned.removed.length > 0) {
      removed.push(...cleaned.removed);
      out = cleaned.value ? `<p>${cleaned.value}</p>` : "";
    }
  }

  return { value: out.replace(/\n{3,}/g, "\n\n").trim(), removed };
}

const STRING_KEYS_TO_CLEAN = new Set([
  "text",
  "html",
  "title",
  "label",
  "message",
  "description",
  "caption",
  "body",
  "subtitle",
  "question",
  "answer",
  "quote",
  "code",
]);

function sanitizeWidget(widget: unknown, removed: string[]): { widget: unknown | null; changed: boolean } {
  if (!widget || typeof widget !== "object" || Array.isArray(widget)) {
    return { widget, changed: false };
  }
  const w = widget as Record<string, unknown>;
  const contentRaw = w.content;
  if (!contentRaw || typeof contentRaw !== "object" || Array.isArray(contentRaw)) {
    return { widget, changed: false };
  }
  const content = { ...(contentRaw as Record<string, unknown>) };
  let changed = false;

  for (const key of STRING_KEYS_TO_CLEAN) {
    const val = content[key];
    if (typeof val !== "string" || !val.trim()) continue;
    const cleaned = stripOperatorInstructionsFromText(val);
    if (cleaned.removed.length > 0 && cleaned.value !== val) {
      removed.push(...cleaned.removed);
      content[key] = cleaned.value;
      changed = true;
    }
  }

  if (Array.isArray(content.items)) {
    const nextItems: unknown[] = [];
    let itemsChanged = false;
    for (const rawItem of content.items) {
      if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
        nextItems.push(rawItem);
        continue;
      }
      const item = { ...(rawItem as Record<string, unknown>) };
      let itemChanged = false;
      const itemRemovedBefore = removed.length;

      for (const key of STRING_KEYS_TO_CLEAN) {
        const val = item[key];
        if (typeof val !== "string" || !val.trim()) continue;
        const cleaned = stripOperatorInstructionsFromText(val);
        if (cleaned.removed.length > 0 && cleaned.value !== val) {
          removed.push(...cleaned.removed);
          item[key] = cleaned.value;
          itemChanged = true;
        }
      }

      const itemName = typeof item.name === "string" ? item.name.trim() : "";
      const isFakeName = Boolean(itemName && FAKE_TESTIMONIAL_NAME_RE.test(itemName));
      const quoteAfter = typeof item.quote === "string" ? item.quote.trim() : undefined;
      const textAfter = typeof item.text === "string" ? item.text.trim() : undefined;
      const answerAfter = typeof item.answer === "string" ? item.answer.trim() : undefined;
      const descAfter = typeof item.description === "string" ? item.description.trim() : undefined;

      const hadStrippedInstruction = removed.length > itemRemovedBefore;
      const dropTestimonial =
        w.type === "testimonials" &&
        ((isFakeName && (!quoteAfter || hadStrippedInstruction)) || (hadStrippedInstruction && !quoteAfter));
      const dropGenericItem =
        w.type !== "testimonials" &&
        hadStrippedInstruction &&
        !quoteAfter &&
        !textAfter &&
        !answerAfter &&
        !descAfter;

      if (dropTestimonial || dropGenericItem) {
        itemsChanged = true;
        if (isFakeName) removed.push(itemName);
        continue;
      }

      if (itemChanged) itemsChanged = true;
      nextItems.push(itemChanged ? item : rawItem);
    }

    if (itemsChanged) {
      content.items = nextItems;
      changed = true;
    }

    if (Array.isArray(content.items) && content.items.length === 0 && changed) {
      return { widget: null, changed: true };
    }
  }

  // Se era um bloco puramente de texto/alerta/html e ficou vazio após remover instrução do operador, omitir.
  if (changed && (w.type === "text" || w.type === "alert" || w.type === "html")) {
    const remainingText = [content.html, content.text, content.message, content.code]
      .filter((x): x is string => typeof x === "string")
      .join(" ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!remainingText) {
      return { widget: null, changed: true };
    }
  }

  if (!changed) return { widget, changed: false };
  return { widget: { ...w, content }, changed: true };
}

function sanitizePageDocument(docRaw: unknown, removed: string[]): { doc: unknown; changed: boolean } {
  if (!docRaw || typeof docRaw !== "object" || Array.isArray(docRaw)) {
    return { doc: docRaw, changed: false };
  }
  const doc = docRaw as Record<string, unknown>;
  if (!Array.isArray(doc.sections)) return { doc: docRaw, changed: false };

  let anyChanged = false;
  const sections = doc.sections.map((secRaw) => {
    if (!secRaw || typeof secRaw !== "object" || Array.isArray(secRaw)) return secRaw;
    const sec = secRaw as Record<string, unknown>;
    if (!Array.isArray(sec.columns)) return secRaw;
    let secChanged = false;
    const columns = sec.columns.map((colRaw) => {
      if (!colRaw || typeof colRaw !== "object" || Array.isArray(colRaw)) return colRaw;
      const col = colRaw as Record<string, unknown>;
      if (!Array.isArray(col.widgets)) return colRaw;
      let colChanged = false;
      const nextWidgets: unknown[] = [];
      for (const widget of col.widgets) {
        const res = sanitizeWidget(widget, removed);
        if (res.changed) colChanged = true;
        if (res.widget !== null) nextWidgets.push(res.widget);
      }
      if (!colChanged) return colRaw;
      secChanged = true;
      return { ...col, widgets: nextWidgets };
    });
    if (!secChanged) return secRaw;
    anyChanged = true;
    return { ...sec, columns };
  });

  return anyChanged ? { doc: { ...doc, sections }, changed: true } : { doc: docRaw, changed: false };
}

/**
 * Remove com segurança instruções internas destinadas ao operador antes da publicação,
 * preservando conteúdo comercial legítimo (mantém `editorWorkingDocument` intacto).
 */
export function stripOperatorInstructionsFromPresellContent(contentRaw: unknown): {
  content: Record<string, unknown>;
  changed: boolean;
  removed: string[];
} {
  if (!contentRaw || typeof contentRaw !== "object" || Array.isArray(contentRaw)) {
    return { content: {}, changed: false, removed: [] };
  }
  const content = { ...(contentRaw as Record<string, unknown>) };
  const removed: string[] = [];
  let changed = false;

  for (const docKey of ["pageDocument", "page_document", "publishedDocument"] as const) {
    if (content[docKey] !== undefined) {
      const res = sanitizePageDocument(content[docKey], removed);
      if (res.changed) {
        content[docKey] = res.doc;
        changed = true;
      }
    }
  }

  for (const strKey of ["subtitle", "salesText", "sales_text"] as const) {
    const val = content[strKey];
    if (typeof val === "string" && val.trim()) {
      const res = stripOperatorInstructionsFromText(val);
      if (res.removed.length > 0 && res.value !== val) {
        removed.push(...res.removed);
        content[strKey] = res.value;
        changed = true;
      }
    }
  }

  return {
    content,
    changed,
    removed: [...new Set(removed)],
  };
}

type PageLike = {
  title?: string | null;
  type?: string | null;
  language?: string | null;
  category?: string | null;
  content?: unknown;
  settings?: unknown;
  videoUrl?: string | null;
};

function hasBuilderDocument(content: unknown): boolean {
  if (!content || typeof content !== "object" || Array.isArray(content)) return false;
  const c = content as Record<string, unknown>;
  return Boolean(c.pageDocument || c.page_document);
}

/**
 * Avisos não bloqueantes para o editor: marcadores de modelo ainda presentes no texto visível.
 * Só páginas com documento do editor (as geradas não têm modelos por editar). Nunca lança erro —
 * um aviso não pode estragar a resposta da API.
 */
export function placeholderWarningsForPage(page: PageLike): string[] {
  try {
    if ((page.type || "").trim().toLowerCase() !== "builder" && !hasBuilderDocument(page.content)) return [];
    const signals = extractPresellSignals({
      title: page.title || "",
      type: page.type,
      language: page.language,
      category: page.category,
      content: page.content,
      settings: page.settings,
      videoUrl: page.videoUrl,
    });
    return findTemplatePlaceholders(`${signals.title}\n${signals.claimsText}`);
  } catch {
    return [];
  }
}
