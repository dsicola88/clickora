/**
 * POST /track/event é público (CORS aberto no lander) e os IDs das presells estão no HTML.
 * Só eventos de medição passiva: cliques vêm do hop `/track/r/`, conversões/leads do postback autenticado.
 */
const PUBLIC_TRACK_EVENT_TYPES = new Set(["pageview", "impression"]);

export function isForbiddenPublicTrackEventType(eventType: string): boolean {
  return !PUBLIC_TRACK_EVENT_TYPES.has(eventType);
}
