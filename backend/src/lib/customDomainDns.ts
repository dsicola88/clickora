import { randomBytes } from "node:crypto";
import dns from "node:dns/promises";

const TXT_PREFIX = "dclickora-verification=";

/** Normaliza input do utilizador para FQDN em minúsculas. */
export function normalizeHostname(raw: string): string {
  let s = raw.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, "");
  s = s.split("/")[0] ?? "";
  s = s.split(":")[0] ?? "";
  s = s.replace(/\.$/, "");
  return s;
}

const BLOCKED = new Set([
  "dclickora.com",
  "www.dclickora.com",
  "localhost",
  "127.0.0.1",
  "0.0.0.0",
]);

function isBlocked(hostname: string): boolean {
  if (BLOCKED.has(hostname)) return true;
  if (hostname.endsWith(".vercel.app") || hostname.endsWith(".railway.app")) return true;
  if (hostname.endsWith(".dclickora.com")) return true;
  return false;
}

/** Valida formato; não garante que o domínio existe. */
export function validateHostnameOrThrow(hostname: string): void {
  if (!hostname || hostname.length > 253) {
    throw new Error("Hostname inválido.");
  }
  if (isBlocked(hostname)) {
    throw new Error("Este hostname não pode ser usado como domínio personalizado.");
  }
  // Evita caminhos / query colados por engano
  if (hostname.includes("/") || hostname.includes("?") || hostname.includes(" ")) {
    throw new Error("Use só o domínio (ex.: www.seusite.com), sem https ou caminhos.");
  }
  const labels = hostname.split(".");
  if (labels.length < 2) {
    throw new Error("Indique um domínio completo (ex.: www.seusite.com ou seusite.com).");
  }
  for (const part of labels) {
    if (!part.length || part.length > 63) throw new Error("Hostname inválido.");
  }
}

export function newVerificationToken(): string {
  return randomBytes(24).toString("hex");
}

/** Nome DNS completo do registo TXT de verificação. */
export function verificationTxtRecordName(hostname: string): string {
  return `_dclickora-verify.${hostname}`;
}

export function verificationTxtValue(token: string): string {
  return `${TXT_PREFIX}${token}`;
}

/** Limite para não ultrapassar timeouts de proxy (Vercel → Railway) durante «Verificar». */
const DNS_TXT_LOOKUP_MS = 8000;

/**
 * timeout: a consulta demorou demasiado.
 * resolver_error: nenhum resolver conseguiu responder (SERVFAIL/timeout/rede) — não prova que o TXT falta.
 */
export type DnsTxtVerificationResult = "match" | "no_match" | "timeout" | "resolver_error";

/** Resolver mínimo: `dns` (sistema) ou `new dns.Resolver()` com servidores públicos. */
export type TxtResolver = { resolveTxt(hostname: string): Promise<string[][]> };

/** Servidores públicos para contornar caches negativas do resolver do host (ex.: Railway). */
export const PUBLIC_DNS_SERVERS = ["1.1.1.1", "8.8.8.8"];

/**
 * Procura o TXT de posse em cada resolver por ordem. Um resolver que responde sem o registo
 * (ENODATA/ENOTFOUND) não prova que o registo falta: a cache negativa pode estar desatualizada.
 */
export async function txtVerificationFromResolvers(
  name: string,
  expected: string,
  resolvers: TxtResolver[],
): Promise<DnsTxtVerificationResult> {
  let anyAnswered = false;
  for (const resolver of resolvers) {
    try {
      const chunks = await resolver.resolveTxt(name);
      anyAnswered = true;
      const joined = chunks.map((c) => c.join("")).join("");
      if (txtJoinedContainsVerification(joined, expected)) return "match";
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENODATA" || code === "ENOTFOUND") anyAnswered = true;
    }
  }
  return anyAnswered ? "no_match" : "resolver_error";
}

/** Alguns painéis DNS guardam o TXT com aspas à volta; o resolve devolve-as e a comparação falhava. */
function txtJoinedContainsVerification(joined: string, expected: string): boolean {
  if (joined.includes(expected)) return true;
  const trimmed = joined.trim().replace(/^"+|"+$/g, "");
  return trimmed.includes(expected);
}

export async function dnsTxtContainsVerification(
  hostname: string,
  token: string,
): Promise<DnsTxtVerificationResult> {
  const name = verificationTxtRecordName(hostname);
  const expected = verificationTxtValue(token);

  const publicResolver = new dns.Resolver({ timeout: 3000, tries: 2 });
  publicResolver.setServers(PUBLIC_DNS_SERVERS);

  const lookup = () => txtVerificationFromResolvers(name, expected, [dns, publicResolver]);

  const timeout = new Promise<DnsTxtVerificationResult>((resolve) => {
    setTimeout(() => resolve("timeout"), DNS_TXT_LOOKUP_MS);
  });

  return Promise.race([lookup(), timeout]);
}
