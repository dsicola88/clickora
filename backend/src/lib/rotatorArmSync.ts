/**
 * Ao editar um rotador o painel reenvia sempre a lista completa de braços.
 * Apagar e recriar tudo zerava `clicksDelivered` (limites `max_clicks`) e trocava os IDs
 * (estatísticas A/B e cookie sticky ligados ao braço). Aqui decidimos o que manter:
 * um braço mantém a identidade enquanto o destino não muda; destino novo = braço novo;
 * destino que desapareceu = braço removido.
 */

export type ExistingArmRef = { id: string; destinationUrl: string };

export type ArmSyncPlan<N> = {
  /** Braços existentes a actualizar (preservam id e contadores). */
  keep: Array<{ id: string; data: N }>;
  /** Braços novos a criar. */
  create: N[];
  /** IDs de braços existentes que já não constam da lista. */
  deleteIds: string[];
};

function urlKey(url: string): string {
  return url.trim();
}

export function planArmSync<N extends { destinationUrl: string }>(
  existing: ExistingArmRef[],
  incoming: N[],
): ArmSyncPlan<N> {
  const pool = new Map<string, string[]>();
  for (const e of existing) {
    const k = urlKey(e.destinationUrl);
    const list = pool.get(k);
    if (list) list.push(e.id);
    else pool.set(k, [e.id]);
  }

  const keep: ArmSyncPlan<N>["keep"] = [];
  const create: N[] = [];
  for (const arm of incoming) {
    const ids = pool.get(urlKey(arm.destinationUrl));
    const id = ids?.shift();
    if (id) keep.push({ id, data: arm });
    else create.push(arm);
  }

  const deleteIds: string[] = [];
  for (const ids of pool.values()) deleteIds.push(...ids);
  return { keep, create, deleteIds };
}
