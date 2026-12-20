/**
 * Gera HTML isolado para o E2E do Playwright (stdin JSON → stdout HTML).
 * Uso: npx tsx scripts/renderIsolatedLanderFixture.ts < payload.json
 */
import { buildIsolatedLanderHtml } from "../src/lib/isolatedLanderHtml";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const raw = await readStdin();
  const input = JSON.parse(raw) as Parameters<typeof buildIsolatedLanderHtml>[0];
  const built = buildIsolatedLanderHtml(input);
  process.stdout.write(built.html);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
