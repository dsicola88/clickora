/**
 * Confirma que o hostname da lander aponta para o edge isolado (Cloudflare for SaaS ou Railway),
 * e que já não aponta para o A/CNAME partilhado da Vercel.
 */
import dns from "node:dns/promises";
import { isolatedLanderCnameTarget } from "./isolatedLanderEdge";
import { isCloudflareSaasConfigured } from "./cloudflareCustomHostnames";

export const VERCEL_SHARED_APEX_A = "216.198.79.1";

export type IsolatedDnsPointerResult =
  | { ok: true }
  | { ok: false; reason: "vercel" | "mismatch" | "unresolved" | "timeout" };

type DnsLike = {
  resolve4(hostname: string): Promise<string[]>;
  resolveCname(hostname: string): Promise<string[]>;
};

const LOOKUP_MS = 8000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { code: "TIMEOUT" })), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

async function collectCnames(resolver: DnsLike, hostname: string): Promise<string[]> {
  const out: string[] = [];
  let current = hostname;
  for (let i = 0; i < 5; i++) {
    try {
      const next = await resolver.resolveCname(current);
      const n = (next[0] || "").trim().toLowerCase().replace(/\.$/, "");
      if (!n) break;
      out.push(n);
      current = n;
    } catch {
      break;
    }
  }
  return out;
}

async function collectA(resolver: DnsLike, hostname: string): Promise<string[]> {
  try {
    return (await resolver.resolve4(hostname)).map((ip) => ip.trim());
  } catch {
    return [];
  }
}

export async function checkIsolatedDnsPointer(
  hostname: string,
  resolver: DnsLike = dns,
  target = isolatedLanderCnameTarget(),
  extraTargets: string[] = [],
): Promise<IsolatedDnsPointerResult> {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  const wants = [
    target,
    ...extraTargets,
  ]
    .map((t) => t.trim().toLowerCase().replace(/\.$/, ""))
    .filter(Boolean);
  const uniqueWants = [...new Set(wants)];
  try {
    const [cnames, hostA, ...targetAs] = await withTimeout(
      Promise.all([
        collectCnames(resolver, host),
        collectA(resolver, host),
        ...uniqueWants.map((w) => collectA(resolver, w)),
      ]),
      LOOKUP_MS,
    );
    const targetA = targetAs.flat();

    if (cnames.some((c) => c.includes("vercel-dns.com") || c.includes("vercel.app"))) {
      return { ok: false, reason: "vercel" };
    }
    if (hostA.includes(VERCEL_SHARED_APEX_A)) {
      return { ok: false, reason: "vercel" };
    }
    if (cnames.some((c) => uniqueWants.some((want) => c === want || c.endsWith(`.${want}`)))) {
      return { ok: true };
    }
    if (hostA.length && targetA.length && hostA.some((ip) => targetA.includes(ip))) {
      return { ok: true };
    }
    if (!cnames.length && !hostA.length) {
      return { ok: false, reason: "unresolved" };
    }
    return { ok: false, reason: "mismatch" };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "TIMEOUT") return { ok: false, reason: "timeout" };
    return { ok: false, reason: "unresolved" };
  }
}

/** HTTPS isolado só conta se o hostname já não está no projecto Vercel partilhado. */
export function isolatedHttpsResponseIsReady(args: {
  status: number;
  server?: string | null;
  vercelId?: string | null;
  isolatedHeader?: string | null;
  body: string;
}): boolean {
  const body = args.body || "";
  const server = String(args.server || "").toLowerCase();
  if (/DEPLOYMENT_NOT_FOUND/i.test(body)) return false;
  if (/Application not found/i.test(body)) return false;
  if (/cf-error-details|error code:?\s*10\d\d/i.test(body)) return false;
  if (server.includes("vercel") || String(args.vercelId || "").trim()) return false;
  if (args.status < 200 || args.status >= 500) return false;
  return true;
}

export async function probeIsolatedHostnameHttps(hostname: string): Promise<boolean> {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8_000);
  try {
    const res = await fetch(`https://${host}/`, {
      method: "GET",
      redirect: "manual",
      signal: ac.signal,
      headers: { "User-Agent": "dclickora-isolated-ssl-probe/1" },
    });
    const body = await res.text().catch(() => "");
    return isolatedHttpsResponseIsReady({
      status: res.status,
      server: res.headers.get("server"),
      vercelId: res.headers.get("x-vercel-id"),
      isolatedHeader: res.headers.get("x-isolated-lander"),
      body,
    });
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

export function isolatedDnsPointerError(reason: "vercel" | "mismatch" | "unresolved" | "timeout"): string {
  if (isCloudflareSaasConfigured() && reason !== "timeout") {
    if (reason === "vercel") {
      return "O DNS ainda aponta para a Vercel partilhada (A 216.198.79.1 ou CNAME vercel-dns). Remova esses registos e crie o CNAME indicado pela dclickora.";
    }
    if (reason === "unresolved") {
      return "O domínio ainda não resolve. Crie o CNAME com o nome e o alvo indicados (no domínio raiz, o nome é www) e os TXT de posse.";
    }
    return "O CNAME ainda não aponta para o alvo indicado pela dclickora. Actualize o DNS e volte a verificar.";
  }
  if (reason === "vercel") {
    return "O DNS ainda aponta para a Vercel partilhada (A 216.198.79.1 ou CNAME vercel-dns). Remova esses registos e aponte CNAME/ALIAS para o alvo indicado pela dclickora.";
  }
  if (reason === "timeout") {
    return "A consulta DNS do CNAME demorou demasiado. Tente «Verificar» de novo em instantes.";
  }
  if (reason === "unresolved") {
    return "O domínio ainda não resolve. Crie o CNAME (ou ALIAS no domínio raiz) para o alvo indicado e os TXT de posse.";
  }
  return "O CNAME/ALIAS ainda não aponta para o alvo indicado pela dclickora. Actualize o DNS e volte a verificar.";
}
