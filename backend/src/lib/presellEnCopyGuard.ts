/**
 * Guarda do texto em inglês (EUA / Canadá / Austrália) que o comprador lê na presell.
 *
 * O visitante nunca deve ver linguagem de bastidores (anúncios, landing, funil, link rastreado,
 * nome da plataforma). Esta guarda é aplicada à saída da IA: se houver fuga, o chamador cai para
 * o texto determinístico revisto — o prompt sozinho não é garantia suficiente.
 */

/** Vocabulário de bastidores que nunca deve aparecer no texto visível (black e white). */
const EN_BUYER_LEAK_RE =
  /\b(?:ads?|adverts?|advertis(?:e|es|ed|ing|ement|ements)|landing(?:\s+pages?)?|presells?|pre-sells?|funnels?|tracked\s+links?|tracking\s+links?|hop\s?links?|campaigns?|clickora|bridge\s+pages?|google\s+ads|adwords|ppc|source\s+(?:page|site|url|material|text))\b/i;

/**
 * White (Super Presell): o corpo é uma página de produto limpa — a divulgação vive só na linha
 * dedicada (`productNote`) e no rodapé, não no corpo.
 */
const EN_WHITE_BODY_RE =
  /\b(?:affiliates?|commissions?|independent(?:ly)?|not\s+the\s+manufacturer|do(?:es)?\s+not\s+process\s+payments?|official\s+(?:site|website|store))\b/i;

export type EnCopyBlocks = {
  kicker: string;
  headline: string;
  intro: string;
  pillarsTitle: string;
  pillars: Array<{ title: string; body: string }>;
  productNote: string;
  ctaLabel: string;
};

/** Devolve as expressões que não podem aparecer num campo de texto visível. */
export function findEnBuyerLeaks(text: string, opts: { white?: boolean } = {}): string[] {
  const out: string[] = [];
  const leak = EN_BUYER_LEAK_RE.exec(text || "");
  if (leak) out.push(leak[0]);
  if (opts.white) {
    const body = EN_WHITE_BODY_RE.exec(text || "");
    if (body) out.push(body[0]);
  }
  return out;
}

/**
 * Valida todos os campos visíveis de um artigo. No white, o `productNote` é a divulgação fixa
 * (afiliado/comissão permitidos ali), por isso só leva a verificação geral.
 */
export function articleEnLeaks(article: EnCopyBlocks, white: boolean): string[] {
  const body = [
    article.kicker,
    article.headline,
    article.intro,
    article.pillarsTitle,
    article.ctaLabel,
    ...article.pillars.flatMap((p) => [p.title, p.body]),
  ];
  const found = body.flatMap((t) => findEnBuyerLeaks(t, { white }));
  found.push(...findEnBuyerLeaks(article.productNote));
  return found;
}
