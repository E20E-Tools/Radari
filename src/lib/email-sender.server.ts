import { fetchWithTimeout, OUTBOUND_TIMEOUTS } from "@/lib/http-guard";
import { maskEmail } from "./credential-guard";
import { log } from "./logger";

type Recipient = { email: string; userId?: string };
type RecipientAccount = { app_metadata: Record<string, unknown> };
export type EmailLookup = (recipient: Recipient) => Promise<RecipientAccount | null>;

/** Auth Admin lookup only: user-editable metadata must never suppress or authorize mail. */
async function lookupRecipient(recipient: Recipient): Promise<RecipientAccount | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  if (recipient.userId) {
    const { data, error } = await supabaseAdmin.auth.admin.getUserById(recipient.userId);
    if (error) throw new Error("recipient_lookup_failed");
    return data.user;
  }
  // Auth Admin has no exact-email lookup API. Page completely; no arbitrary account cap.
  for (let page = 1; ; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("recipient_lookup_failed");
    const user = data.users.find((u) => u.email?.toLowerCase() === recipient.email.toLowerCase());
    if (user) return user;
    if (data.users.length < 1000) return null;
  }
}

/** Single delivery boundary shared by app mail and Auth password-reset delivery. */
export async function emailRecipientAllowed(
  recipient: Recipient,
  lookup: EmailLookup = lookupRecipient,
): Promise<boolean> {
  if (isUndeliverableEmail(recipient.email)) return false;
  try {
    const user = await lookup(recipient);
    if (user?.app_metadata["test_account"] === true) {
      log.info("email_recipient_skipped", {
        address: maskEmail(recipient.email),
        reason: "test_account",
      });
      return false;
    }
  } catch {
    // Preserve pre-existing delivery behavior on lookup failure (owner request).
    log.warn("email_recipient_lookup_failed", { address: maskEmail(recipient.email) });
  }
  return true;
}

/** Keep Auth's recovery template/transport, but pass through the same recipient policy. */
export async function sendPasswordReset(
  recipient: Recipient,
  redirectTo?: string,
  deps?: {
    lookup?: EmailLookup;
    deliver?: (email: string, redirectTo?: string) => Promise<boolean>;
  },
): Promise<boolean> {
  if (!(await emailRecipientAllowed(recipient, deps?.lookup))) return true;
  if (deps?.deliver) return deps.deliver(recipient.email, redirectTo);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.auth.resetPasswordForEmail(
    recipient.email,
    redirectTo ? { redirectTo } : undefined,
  );
  return !error;
}

/** Undeliverable addresses: blank, or on the reserved .invalid top-level domain (RFC 2606). */
export function isUndeliverableEmail(email: string | null | undefined): boolean {
  const e = (email ?? "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (!e || at < 1) return true;
  const domain = e.slice(at + 1);
  return domain === "invalid" || domain.endsWith(".invalid");
}

/**
 * Shared Resend sender (committee minutes, weekly digest). Keys come only from server env
 * secrets RESEND_API_KEY + COMMITTEE_FROM_EMAIL; results are short codes, never provider bodies.
 */
export function emailConfigured(): boolean {
  return Boolean(process.env["RESEND_API_KEY"] && process.env["COMMITTEE_FROM_EMAIL"]);
}

export interface EmailMessage {
  to: string[];
  subject: string;
  text: string;
  attachments?: { filename: string; content: string }[];
}

export async function sendEmail(
  msg: EmailMessage,
  deps?: { lookup?: EmailLookup },
): Promise<{ ok: true; code: "ok" } | { ok: false; code: string; status?: number }> {
  const key = process.env["RESEND_API_KEY"];
  const from = process.env["COMMITTEE_FROM_EMAIL"];
  if (!key || !from) return { ok: false, code: "not_configured" };
  // Sample committee members and other reserved *.invalid addresses are never sent to, on any path.
  const allowed = await Promise.all(
    msg.to.map((email) => emailRecipientAllowed({ email }, deps?.lookup)),
  );
  const to = msg.to.filter((_, index) => allowed[index]);
  if (!to.length) return { ok: false, code: "no_recipients" };
  const res = await fetchWithTimeout(
    "https://api.resend.com/emails",
    {
      method: "POST",
      redirect: "manual",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to,
        subject: msg.subject.slice(0, 200),
        text: msg.text,
        ...(msg.attachments ? { attachments: msg.attachments } : {}),
      }),
    },
    OUTBOUND_TIMEOUTS.email,
  ).catch(() => null);
  if (!res) return { ok: false, code: "network_error" };
  if (!res.ok) return { ok: false, code: `http_${res.status}`, status: res.status };
  return { ok: true, code: "ok" };
}
