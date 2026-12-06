import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { analyticsService } from "@/services/analyticsService";
import { rangeLast30Days } from "@/lib/dateRangePresets";
import { tenantQueryKey } from "@/lib/tenantQueryKey";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import type { AnalyticsSummary } from "@/types/api";

type Props = {
  presellId: string | null | undefined;
  className?: string;
};

function pickSummary(
  raw: Awaited<ReturnType<typeof analyticsService.getSummary>>["data"],
  presellId: string,
): AnalyticsSummary | null {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    return raw.find((r) => r.presell_id === presellId) ?? raw[0] ?? null;
  }
  const list = raw.by_presell;
  if (Array.isArray(list)) {
    return list.find((r) => r.presell_id === presellId) ?? list[0] ?? null;
  }
  return null;
}

/**
 * KPIs desta presell (últimos 30 dias) via `getSummary({ presell_id })`.
 * Só leitura — não altera tracking / hop.
 */
export function PresellSingleKpiStrip({ presellId, className }: Props) {
  const { user } = useAuth();
  const tenantKey = tenantQueryKey(user);
  const range = rangeLast30Days();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["presell-kpi-strip", tenantKey, presellId, range.from, range.to],
    enabled: Boolean(presellId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data: body, error } = await analyticsService.getSummary({
        presell_id: presellId!,
        from: range.from,
        to: range.to,
      });
      if (error) throw new Error(error);
      return pickSummary(body, presellId!);
    },
  });

  if (!presellId) return null;

  const stat =
    "rounded-lg border border-border/60 bg-background/80 px-3 py-2 min-w-0";
  const label = "text-[10px] font-medium uppercase tracking-wide text-muted-foreground";
  const value = "mt-0.5 text-base font-semibold tabular-nums text-foreground";

  return (
    <div
      className={cn(
        "rounded-xl border border-border/60 bg-card px-3 py-3 space-y-2",
        className,
      )}
      data-testid="presell-single-kpi-strip"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-foreground">KPIs desta página (30 dias)</p>
        <Link
          to="/resultados/por-presell/presells"
          className="text-[11px] text-primary font-medium underline underline-offset-2"
        >
          Analytics
        </Link>
      </div>
      {isLoading ? (
        <p className="text-xs text-muted-foreground">A carregar…</p>
      ) : isError ? (
        <p className="text-xs text-muted-foreground">Sem métricas disponíveis agora.</p>
      ) : !data ? (
        <p className="text-xs text-muted-foreground">Ainda sem impressões nesta URL.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className={stat}>
            <p className={label}>Visitas</p>
            <p className={value}>{(data.impressions ?? 0).toLocaleString()}</p>
          </div>
          <div className={stat}>
            <p className={label}>Cliques</p>
            <p className={value}>{(data.clicks ?? 0).toLocaleString()}</p>
          </div>
          <div className={stat}>
            <p className={label}>CTR</p>
            <p className={value}>
              {typeof data.ctr === "number" ? `${data.ctr.toFixed(1)}%` : "—"}
            </p>
          </div>
          <div className={stat}>
            <p className={label}>Conversões</p>
            <p className={value}>{(data.conversions ?? 0).toLocaleString()}</p>
          </div>
        </div>
      )}
    </div>
  );
}
