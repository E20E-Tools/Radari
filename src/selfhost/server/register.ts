/**
 * Tech Radar self-hosted: installs the in-process backend the replacement client uses on the
 * server (client/transport.ts), routes the app's Resend mail to SMTP, and starts the small
 * background loop (off-server copies, admin e-mail alerts).
 */
import { authOp } from "./auth";
import { runQuery } from "./execute";
import { storageOp } from "./storage";
import { resendBridge, mailConfigured } from "./mail";
import { applySavedSettings } from "./ops";
import { startBackground } from "./alerts";

let done = false;

export function registerSelfhost() {
  if (done) return;
  done = true;
  globalThis.__radarSelfhost = {
    query: (spec, caller) => runQuery(spec, caller),
    auth: (op, body, caller, meta) => authOp(op, body, caller, meta),
    storage: (op, body, caller, file) => storageOp(op, body, caller, file),
  };

  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("https://api.resend.com/emails") && mailConfigured()) return resendBridge(init);
    return original(input, init);
  }) as typeof fetch;

  void applySavedSettings().catch((e) => console.error("[selfhost] settings:", e instanceof Error ? e.message : e));
  startBackground();
}
