import nodemailer from "nodemailer";

export type SendMailResult = { sent: true } | { sent: false; reason: string };

/** True se o envio por e-mail pode ser tentado (SMTP explícito ou só Resend com `RESEND_API_KEY`). */
export function isTransactionalEmailConfigured(): boolean {
  const from = process.env.SMTP_FROM?.trim();
  if (!from) return false;
  if (process.env.SMTP_HOST?.trim()) return true;
  if (process.env.RESEND_API_KEY?.trim()) return true;
  return false;
}

type SmtpResolved = {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
};

/**
 * Resolve host/porta/auth: SMTP explícito no .env, ou atalho Resend (smtp.resend.com:587 + user `resend`).
 * @see https://resend.com/docs/send-with-smtp
 */
function resolveSmtp(): SmtpResolved | null {
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const explicitHost = process.env.SMTP_HOST?.trim();

  if (explicitHost) {
    const port = Number(process.env.SMTP_PORT || "587");
    const secure = process.env.SMTP_SECURE === "true" || port === 465;
    let user = process.env.SMTP_USER?.trim();
    const pass = process.env.SMTP_PASS?.trim() || resendKey;
    if (!user && pass && explicitHost.includes("resend.com")) {
      user = "resend";
    }
    return { host: explicitHost, port, secure, user: user || undefined, pass: pass || undefined };
  }

  if (resendKey) {
    return {
      host: "smtp.resend.com",
      port: 587,
      secure: false,
      user: "resend",
      pass: resendKey,
    };
  }

  return null;
}

/** Chave Resend (`RESEND_API_KEY`, ou `SMTP_PASS` re_… com SMTP_HOST da Resend). */
function resendApiKey(): string | null {
  const explicit = process.env.RESEND_API_KEY?.trim();
  if (explicit) return explicit;
  const host = process.env.SMTP_HOST?.trim() || "";
  const pass = process.env.SMTP_PASS?.trim() || "";
  if (host.includes("resend.com") && /^re_/.test(pass)) return pass;
  return null;
}

/** Hosting como o Railway bloqueia SMTP de saída (25/465/587): o timeout chega antes do servidor. */
function isSmtpNetworkFailure(message: string): boolean {
  return /timeout|timed out|ETIMEDOUT|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|greeting never received/i.test(
    message,
  );
}

/** API HTTPS da Resend (porta 443) — funciona onde o SMTP está bloqueado. */
async function sendViaResendApi(
  apiKey: string,
  params: { from: string; to: string; subject: string; text: string; html: string },
): Promise<SendMailResult> {
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: params.from,
        to: [params.to],
        subject: params.subject,
        text: params.text,
        html: params.html,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (r.ok) return { sent: true };
    const body = (await r.json().catch(() => null)) as { message?: string } | null;
    return { sent: false, reason: `Resend API ${r.status}: ${body?.message || r.statusText}` };
  } catch (e) {
    return { sent: false, reason: e instanceof Error ? e.message : "Falha de rede na API Resend" };
  }
}

/**
 * Envio transacional. Com chave Resend e sem SMTP de outro fornecedor, usa a API HTTPS;
 * caso contrário Nodemailer (SMTP), com recurso à API Resend se a ligação SMTP falhar na rede.
 */
export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<SendMailResult> {
  const from = process.env.SMTP_FROM?.trim();
  if (!from) {
    return {
      sent: false,
      reason:
        "Servidor sem remetente. Defina SMTP_FROM e (RESEND_API_KEY ou SMTP_HOST) no .env da API.",
    };
  }

  const html = params.html ?? `<pre style="font-family:system-ui,sans-serif">${escapeHtml(params.text)}</pre>`;
  const apiKey = resendApiKey();
  const explicitHost = process.env.SMTP_HOST?.trim() || "";
  if (apiKey && (!explicitHost || explicitHost.includes("resend.com"))) {
    return sendViaResendApi(apiKey, { from, to: params.to, subject: params.subject, text: params.text, html });
  }

  const smtp = resolveSmtp();
  if (!smtp) {
    return {
      sent: false,
      reason:
        "Servidor sem SMTP. Defina SMTP_FROM e (RESEND_API_KEY ou SMTP_HOST) no .env da API.",
    };
  }

  const auth =
    smtp.user && smtp.pass ? { user: smtp.user, pass: smtp.pass } : undefined;

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth,
      connectionTimeout: 12_000,
      greetingTimeout: 10_000,
      socketTimeout: 25_000,
    });

    await transporter.sendMail({
      from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html,
    });
    return { sent: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Erro desconhecido ao enviar e-mail";
    if (apiKey && isSmtpNetworkFailure(msg)) {
      return sendViaResendApi(apiKey, { from, to: params.to, subject: params.subject, text: params.text, html });
    }
    return { sent: false, reason: msg };
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
