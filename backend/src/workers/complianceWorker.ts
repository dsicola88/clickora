/**
 * Worker dedicado de auditoria de conformidade.
 * Produção: serviço Railway `clickora-compliance-worker` com start command
 * `node dist/workers/complianceWorker.js` — não arranca a API HTTP.
 */
import {
  claimNextComplianceJob,
  newComplianceWorkerId,
  processClaimedComplianceJob,
  reclaimExpiredLeases,
  recoverStuckCheckingPages,
} from "../lib/complianceJobs";

const workerId = newComplianceWorkerId("railway-worker");
const concurrency = Math.max(1, Math.min(4, Number(process.env.COMPLIANCE_AUDIT_CONCURRENCY || "2") || 2));
const pollMs = Math.max(100, Number(process.env.COMPLIANCE_WORKER_POLL_MS || "400") || 400);

let accepting = true;
let inFlight = 0;

async function tick(lastReclaim: { at: number }): Promise<void> {
  const now = Date.now();
  if (now - lastReclaim.at > 30_000) {
    lastReclaim.at = now;
    try {
      await reclaimExpiredLeases();
      await recoverStuckCheckingPages({ olderThanMinutes: 20 });
    } catch (e) {
      console.warn("[complianceWorker] reclaim falhou", e instanceof Error ? e.message : e);
    }
  }
  while (accepting && inFlight < concurrency) {
    const job = await claimNextComplianceJob(workerId);
    if (!job) break;
    inFlight += 1;
    void processClaimedComplianceJob(job).finally(() => {
      inFlight = Math.max(0, inFlight - 1);
    });
  }
}

async function main(): Promise<void> {
  if (!process.env.DATABASE_URL) {
    console.error("[complianceWorker] DATABASE_URL em falta");
    process.exit(1);
  }
  console.info("[complianceWorker] activo", { workerId, concurrency, pollMs });
  const lastReclaim = { at: 0 };
  const timer = setInterval(() => {
    void tick(lastReclaim).catch((e) => {
      console.warn("[complianceWorker] tick falhou", e instanceof Error ? e.message : e);
    });
  }, pollMs);

  const shutdown = async (sig: string) => {
    console.info("[complianceWorker] a encerrar", sig);
    accepting = false;
    clearInterval(timer);
    const deadline = Date.now() + 10_000;
    while (inFlight > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 100));
    }
    process.exit(0);
  };
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

void main();
