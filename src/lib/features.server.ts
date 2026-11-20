import type { SupabaseClient } from "@supabase/supabase-js";
import {
  FEATURES,
  FEATURE_DISABLED,
  isFeatureAllowed,
  type FeatureFlags,
  type FeatureRole,
} from "./features";
import { createClient } from "@supabase/supabase-js";
import { cachedFeatureState, serverFeatureCache } from "./feature-state-read";
import { log } from "./logger";
import { typedRpc } from "@/lib/typed-rpc";

function featureClient(token?: string) {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const url = process.env["SUPABASE_URL"];
  if (!key || !url) throw new Error("Feature configuration unavailable");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        headers.set("apikey", key);
        if (token) headers.set("Authorization", `Bearer ${token}`);
        else if (key.startsWith("sb_")) headers.delete("Authorization");
        return fetch(input, {
          ...init,
          headers,
          signal: init?.signal ?? AbortSignal.timeout(10_000),
        });
      },
    },
  });
}

export async function getFeatureState(): Promise<FeatureFlags> {
  return cachedFeatureState(
    () => featureClient().from("feature_flags_public").select("key,enabled,audience"),
    serverFeatureCache,
    () => log.error("feature_state_unavailable"),
  );
}
export function invalidateFeatureState() {
  // After an admin change, forget the fallback so an outage cannot revive the old state.
  serverFeatureCache.flags = null;
}
export async function callerRole(context?: {
  supabase: unknown;
  userId: string;
}): Promise<FeatureRole> {
  if (!context) return "guest";
  const db = context.supabase as SupabaseClient;
  const { data, error } = await db
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId)
    .maybeSingle();
  if (error || !data) return "signed_in";
  if (data.role === "admin") {
    const { data: active } = await db.rpc("is_active_admin", { _user_id: context.userId });
    return active ? "admin" : "signed_in";
  }
  return data.role === "editor" ? "editor" : data.role === "viewer" ? "viewer" : "signed_in";
}
export async function requireFeature(key: string, context?: { supabase: unknown; userId: string }) {
  if (FEATURES.find((f) => f.key === key)?.core) return;
  const role = await callerRole(context);
  // Authenticated callers use the database gate, bypassing the read cache for mutations/inference.
  if (context) {
    const { data, error } = await typedRpc(context.supabase as SupabaseClient, "feature_allowed", {
      _key: key,
      _uid: context.userId,
    });
    if (error || !data) throw new Error(`feature_disabled: ${FEATURE_DISABLED}`);
    return;
  }
  if (!isFeatureAllowed(key, await getFeatureState(), role))
    throw new Error(`feature_disabled: ${FEATURE_DISABLED}`);
}
export async function requestFeatureRole(request: Request): Promise<FeatureRole> {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!token || token.startsWith("rk_")) return "guest";
  const db = featureClient(token);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return "guest";
  const { data: roleRow } = await db
    .from("user_roles")
    .select("role")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (roleRow?.role === "admin") {
    // Only account activity here; ordinary protected operations retain their session-policy checks.
    const { data: active } = await db.rpc("is_active_admin", { _user_id: data.user.id });
    return active ? "admin" : "signed_in";
  }
  return roleRow?.role === "editor"
    ? "editor"
    : roleRow?.role === "viewer"
      ? "viewer"
      : "signed_in";
}
export async function jobFeatureAllowed(key: string): Promise<boolean> {
  if (FEATURES.find((f) => f.key === key)?.core) return true;
  // Scheduled work has no interactive audience; dependencies and enabled states still apply.
  try {
    const flags = await getFeatureState();
    const systemFlags = Object.fromEntries(
      FEATURES.map((f) => [
        f.key,
        {
          ...flags[f.key],
          key: f.key,
          enabled: flags[f.key]?.enabled ?? !!f.core,
          audience: "everyone",
        },
      ]),
    ) as FeatureFlags;
    return isFeatureAllowed(key, systemFlags, "admin");
  } catch {
    return false;
  }
}
