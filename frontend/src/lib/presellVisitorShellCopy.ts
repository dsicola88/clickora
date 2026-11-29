type ShellCopy = { loadingAria: string; loading: string; unavailable: string; network: string };

const COPY: Record<string, ShellCopy> = {
  pt: {
    loadingAria: "A carregar página",
    loading: "A abrir a página…",
    unavailable: "Esta página não está disponível.",
    network: "Não foi possível carregar a página. Verifique a ligação e tente de novo.",
  },
  es: {
    loadingAria: "Cargando página",
    loading: "Abriendo la página…",
    unavailable: "Esta página no está disponible.",
    network: "No se pudo cargar la página. Comprueba tu conexión e inténtalo de nuevo.",
  },
  en: {
    loadingAria: "Loading page",
    loading: "Loading…",
    unavailable: "This page is not available.",
    network: "We couldn't load this page. Check your connection and try again.",
  },
};

/**
 * Antes de a presell carregar não sabemos o idioma dela: o visitante (ex.: EUA) vê a língua
 * do navegador, nunca português por defeito.
 */
export function presellVisitorShellCopy(browserLanguage?: string): ShellCopy {
  const raw = browserLanguage ?? (typeof navigator !== "undefined" ? navigator.language : "") ?? "";
  const base = raw.toLowerCase().split(/[-_]/)[0];
  return COPY[base] ?? COPY.en;
}
