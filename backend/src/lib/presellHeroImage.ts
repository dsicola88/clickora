/** Escolhe uma foto de produto real — ignora setas, botões, ícones e pixels. */

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function str(v: unknown, max = 2000): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function isWeakPresellHeroUrl(url: string): boolean {
  const raw = url.trim();
  if (!/^https?:\/\//i.test(raw)) return true;
  let path = raw.toLowerCase();
  try {
    const parsed = new URL(raw);
    /** `https://assets/…` — caminho relativo mal absolutizado na importação. */
    if (!parsed.hostname.includes(".")) return true;
    path = parsed.pathname.toLowerCase();
  } catch {
    return true;
  }
  if (path.endsWith(".svg") || path.endsWith(".gif") || path.endsWith(".ico")) return true;
  return /(?:^|\/)(?:btn|button|icon|logo|sprite|pixel|favicon|arrow|arw|badge|star|check|spinner|loader)[-._]/i.test(
    path,
  ) || /btn-arw|arrow|sprite|favicon|1x1|pixel\.|spacer|bnr-revw|revw-star|review-star|rating-star|five-star/i.test(path);
}

function collectImageUrls(content: Record<string, unknown>): string[] {
  const out: string[] = [];
  const push = (v: unknown) => {
    const u = str(v, 2000);
    if (u && /^https?:\/\//i.test(u) && !out.includes(u)) out.push(u);
  };
  push(content.product_image_url);
  push(content.productImageUrl);
  push(content.image_url);
  push(content.hero_image);
  const imgs = content.product_images ?? content.productImages ?? content.images;
  if (Array.isArray(imgs)) {
    for (const item of imgs) {
      if (typeof item === "string") push(item);
      else if (item && typeof item === "object") push(asRecord(item).url);
    }
  }
  return out;
}

export function pickPresellHeroImage(content: unknown): string {
  const rec = asRecord(content);
  const urls = collectImageUrls(rec);
  return urls.find((u) => !isWeakPresellHeroUrl(u)) || "";
}
