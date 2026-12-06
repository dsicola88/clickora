/**
 * Quando a conta Google do projecto muda, IDs externos da conta anterior
 * deixam de ser inventário válido — voltam a rascunho local (sem inventar métricas).
 * Usar na troca de customer ID / re-import — NÃO no disconnect completo.
 */
import { prisma } from "./paidPrisma";

export async function detachStaleGoogleCampaignLinks(
  projectId: string,
  opts?: { keepExternalIds?: Set<string> | string[] },
): Promise<{ detached: number }> {
  const keep = new Set(
    [...(opts?.keepExternalIds ?? [])].map((id) => String(id).replace(/\D/g, "")).filter(Boolean),
  );

  const linked = await prisma.paidAdsCampaign.findMany({
    where: {
      projectId,
      platform: "google_ads",
      externalCampaignId: { not: null },
    },
    select: { id: true, externalCampaignId: true },
  });

  const toDetach = linked.filter((c) => {
    const ext = (c.externalCampaignId ?? "").replace(/\D/g, "");
    if (!ext) return true;
    if (keep.size === 0) return true;
    return !keep.has(ext);
  });

  if (toDetach.length === 0) return { detached: 0 };

  await prisma.paidAdsCampaign.updateMany({
    where: { id: { in: toDetach.map((c) => c.id) } },
    data: {
      externalCampaignId: null,
      status: "draft",
    },
  });

  return { detached: toDetach.length };
}

/**
 * Remover conta Google (Studio ou Integrações): apaga inventário local google_ads
 * (campanhas importadas + rascunhos), com cascata a grupos/KW/RSA.
 * Não toca na rede Google — só limpa o espelho no Ads Studio.
 */
export async function purgeGoogleAdsInventoryOnDisconnect(
  projectId: string,
): Promise<{ deleted: number }> {
  const result = await prisma.paidAdsCampaign.deleteMany({
    where: {
      projectId,
      platform: "google_ads",
    },
  });
  return { deleted: result.count };
}
