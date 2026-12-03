/**
 * Tech Radar self-hosted: e-mail over the organization's own SMTP server.
 * The app sends its mail to Resend's API; register.ts routes those requests here when SMTP is
 * configured, so the app's own recipient policy and templates stay unchanged.
 */
export function mailConfigured(): boolean {
  return (
    !!process.env["SMTP_HOST"] &&
    !!(process.env["SMTP_FROM"] || process.env["COMMITTEE_FROM_EMAIL"])
  );
}

type Transport = { sendMail(m: Record<string, unknown>): Promise<{ messageId?: string }> };
let transport: Promise<Transport> | undefined;
let transportKey = "";

function smtp(): Promise<Transport> {
  // Settings saved in the panel change process.env; a changed setting needs a new transport.
  const key = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASSWORD", "SMTP_SECURE"]
    .map((k) => process.env[k] ?? "")
    .join("\u0001");
  if (key !== transportKey) {
    transport = undefined;
    transportKey = key;
  }
  if (!transport) {
    transport = import("nodemailer").then((m) => {
      const port = Number(process.env["SMTP_PORT"] ?? 587);
      const user = process.env["SMTP_USER"];
      return m.default.createTransport({
        host: process.env["SMTP_HOST"],
        port,
        secure: process.env["SMTP_SECURE"] ? process.env["SMTP_SECURE"] === "true" : port === 465,
        ...(user ? { auth: { user, pass: process.env["SMTP_PASSWORD"] ?? "" } } : {}),
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      }) as unknown as Transport;
    });
    transport.catch(() => (transport = undefined));
  }
  return transport;
}

export interface Mail {
  to: string[];
  subject: string;
  text: string;
  from?: string;
  attachments?: { filename: string; content: string }[];
}

export async function sendMail(m: Mail): Promise<string> {
  if (!mailConfigured()) throw new Error("SMTP is not configured");
  const t = await smtp();
  const r = await t.sendMail({
    from: m.from || process.env["SMTP_FROM"] || process.env["COMMITTEE_FROM_EMAIL"],
    to: m.to,
    subject: m.subject.slice(0, 200),
    text: m.text,
    ...(m.attachments
      ? {
          attachments: m.attachments.map((a) => ({
            filename: a.filename,
            content: Buffer.from(a.content, "base64"),
          })),
        }
      : {}),
  });
  return r.messageId ?? "sent";
}

/** Handles a Resend-style `POST /emails` body. */
export async function resendBridge(init: RequestInit | undefined): Promise<Response> {
  try {
    const body = JSON.parse(String(init?.body ?? "{}")) as Mail & { to: string | string[] };
    const id = await sendMail({ ...body, to: Array.isArray(body.to) ? body.to : [body.to] });
    return new Response(JSON.stringify({ id }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  } catch (e) {
    console.error("[selfhost] SMTP delivery failed:", e instanceof Error ? e.message : e);
    return new Response(JSON.stringify({ name: "smtp_error", message: "delivery failed" }), {
      status: 502,
    });
  }
}
