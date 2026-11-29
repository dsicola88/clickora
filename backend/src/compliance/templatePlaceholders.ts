/**
 * Marcadores de modelo que o operador deve substituir antes de publicar
 * («Edit this text…», «Placeholder quote…», «Name 2»). Se chegarem ao visitante, mostram
 * instruções internas ou testemunhos fictícios — nunca devem passar despercebidos.
 *
 * Deteção dinâmica sobre o texto realmente presente na página (não há lista de páginas).
 * Frases específicas dos modelos, para não dar falsos positivos em copy legítima.
 */

import { extractPresellSignals } from "./extractPresellSignals";

const PLACEHOLDER_PATTERNS: RegExp[] = [
  // EN — instruções de edição deixadas nos modelos
  /\bedit (?:this|the) (?:text|headline|body|benefit|list|block|answer|advertorial|seal|guarantee|copy)\b/gi,
  /\breplace (?:with (?:your|a real|label|serving|facility)|this (?:advertorial|panel|block|text|copy|headline))\b/gi,
  /\bedit (?:refund rules|role \/ quote)\b/gi,
  /\breplace (?:name|photos and names)\b/gi,
  /\buse this section to (?:describe|explain|summari[sz]e)\b/gi,
  /\bdo not paste claims\b/gi,
  /\b(?:summari[sz]e why someone would order today|explain the mechanism in plain language)\b/gi,
  // EN — testemunhos / imagens fictícias
  /\b(?:(?:first|second|third) )?placeholder (?:quote|review|text|testimonial|image|copy)\b/gi,
  /\bName [1-9]\b/g,
  // PT
  /\bedite (?:este|esta|o|a) (?:texto|título|titulo|bloco|lista)\b/gi,
  /\bsubstitua (?:por|com) (?:o seu|a sua|o teu|a tua|um|uma)\b/gi,
  /\btexto de exemplo\b/gi,
];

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
