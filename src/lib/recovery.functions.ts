import { createServerFn } from "@tanstack/react-start";
import { getRequestHeaders } from "@tanstack/react-start/server";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { trustedClientIp } from "@/lib/analytics";
import { hashApiKey } from "@/lib/api-keys";
import { RECOVERY_LIMITS, runRecovery, type RecoveryResult } from "@/lib/recovery-flow";
import { typedRpc, type RpcCapable } from "@/lib/typed-rpc";

type Admin = RpcCapable;

function requestIp(): string {
  try {
    return trustedClientIp(new Headers(getRequestHeaders() as HeadersInit)) ?? "unknown";
  } catch {
    return "unknown";
  }
}

async function log(
  admin: Admin,
  actor: string | null,
  outcome: string,
  email: string,
  why: string,
) {
  await typedRpc(admin, "audit_record", {
    _actor: actor,
    _action: "auth.recovery_signin",
    _target: email.slice(0, 200),
    _outcome: outcome,
    _details: `ip=${requestIp()} at=${new Date().toISOString()} ${why}`,
  });
}

/** Admins-only emergency password sign-in: rate-limited (fail closed), audited, alerting; non-admins never get a session. */
export const recoverySignIn = createServerFn({ method: "POST" })
  .validator((i: { email: string; password: string }) => ({
    email: String(i?.email ?? "")
      .trim()
      .toLowerCase()
      .slice(0, 200),
    password: String(i?.password ?? "").slice(0, 200),
  }))
  .handler(async ({ data }): Promise<RecoveryResult> => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admin = supabaseAdmin as unknown as Admin;
    const ip = requestIp();
    const salt = new Date().toISOString().slice(0, 10);
    const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
    const pub = createClient(process.env["SUPABASE_URL"]!, key, {
      auth: { persistSession: false, autoRefreshToken: false, storage: undefined },
      global: {
        fetch: (input, init) => {
          const h = new Headers(init?.headers);
          if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
            h.delete("Authorization");
          h.set("apikey", key);
          return fetch(input, {
            ...init,
            headers: h,
            signal: init?.signal ?? AbortSignal.timeout(10_000),
          });
        },
      },
    });
    return runRecovery(
      {
        hit: async (scope) => {
          const id = scope === "ip" ? ip : data.email;
          const { data: r, error } = await supabaseAdmin.rpc("recovery_attempt_hit", {
            _client: await hashApiKey(`${salt}|recovery|${id}`),
            _scope: scope,
          });
          if (error || !r) return null;
          return { allowed: Boolean((r as { allowed?: boolean }).allowed) };
        },
        signIn: async () => {
          const { data: s, error } = await pub.auth.signInWithPassword(data);
          if (error || !s.session || !s.user) return null;
          const banned = (s.user as { banned_until?: string | null }).banned_until;
          return {
            userId: s.user.id,
            banned: Boolean(banned && new Date(banned) > new Date()),
            access_token: s.session.access_token,
            refresh_token: s.session.refresh_token,
          };
        },
        signOut: async () => {
          await pub.auth.signOut();
        },
        eligible: async (uid) => {
          const { data: ok } = await supabaseAdmin.rpc("recovery_admin_eligible", { _uid: uid });
          return ok === true;
        },
        log: (actor, outcome, why) => log(admin, actor, outcome, data.email, why),
        recentFailures: async () => {
          const since = new Date(Date.now() - RECOVERY_LIMITS.alertWindowMinutes * 60000);
          const { count } = await supabaseAdmin
            .from("admin_activity")
            .select("id", { count: "exact", head: true })
            .eq("action", "auth.recovery_signin")
            .eq("target", data.email.slice(0, 200))
            .eq("outcome", "denied")
            .gte("created_at", since.toISOString());
          return count ?? 0;
        },
        alertAdmins: async (n) => {
          const { data: ids } = await supabaseAdmin.rpc("active_admin_ids");
          const hour = new Date().toISOString().slice(0, 13);
          await typedRpc(supabaseAdmin, "notify_users", {
            _user_ids: (ids ?? []) as string[],
            _key: `recovery-alert:${await hashApiKey(data.email)}:${hour}`,
            _kind: "account_security",
            _item: null,
            _en: `Repeated failed emergency sign-in attempts (${n}) for one account in the last hour.`,
            _ar: `Repeated failed emergency sign-in attempts (${n}) for one account in the last hour.`,
          });
          await typedRpc(admin, "audit_record", {
            _actor: null,
            _action: "auth.recovery_alert",
            _target: data.email.slice(0, 200),
            _outcome: "alert",
            _details: `failures_1h=${n} ip=${ip}`,
          });
        },
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        now: () => Date.now(),
      },
      data,
    );
  });

/** Records that the emergency sign-in finished its required two-step check. */
export const recoveryMfaPassed = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Each call writes an audit row, so a signed-in account cannot flood the emergency sign-in log.
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "auth:recoveryMfaPassed");
    const aal = (context.claims as { aal?: string }).aal;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await log(
      supabaseAdmin as unknown as Admin,
      context.userId,
      aal === "aal2" ? "success" : "denied",
      "",
      `mfa ${aal ?? "none"}`,
    );
    return { ok: aal === "aal2" };
  });
