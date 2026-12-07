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
import { seedDemo } from "./demo";
import { logFailure } from "./debug";
import { CAPTURE_URL } from "../client/transport";

let done = false;

export function registerSelfhost() {
  if (done) return;
  done = true;
  globalThis.__radarSelfhost = {
    query: async (spec, caller) => {
      const r = await runQuery(spec, caller);
      logFailure("query", `${caller.kind} ${spec.kind} ${spec.table ?? spec.fn ?? ""}`, r);
      return r;
    },
    auth: async (op, body, caller, meta) => {
      const r = await authOp(op, body, caller, meta);
      logFailure("auth", `${caller.kind} ${op}`, r);
      return r;
    },
    storage: async (op, body, caller, file) => {
      const r = await storageOp(op, body, caller, file);
      logFailure("storage", `${caller.kind} ${op}`, r);
      return r;
    },
  };

  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === CAPTURE_URL) {
      // Echo the Authorization header an app fetch wrapper produced (client/transport.ts).
      const headers = new Headers(input instanceof Request ? input.headers : undefined);
      new Headers(init?.headers).forEach((v, k) => headers.set(k, v));
      return new Response(null, {
        status: 204,
        headers: { "x-selfhost-authorization": headers.get("authorization") ?? "" },
      });
    }
    if (url.startsWith("https://api.resend.com/emails") && mailConfigured())
      return resendBridge(init);
    return original(input, init);
  }) as typeof fetch;

  void applySavedSettings().catch((e) =>
    console.error("[selfhost] settings:", e instanceof Error ? e.message : e),
  );
  // New installation: hosted look and demo technologies, once. Retried while the database is
  // still being prepared (on some platforms the app can start before the migration job ends).
  const seed = (left: number) =>
    void seedDemo().catch((e) => {
      if (left > 0) setTimeout(() => seed(left - 1), 30_000).unref();
      else console.error("[selfhost] demo data:", e instanceof Error ? e.message : e);
    });
  seed(10);
  startBackground();
}
