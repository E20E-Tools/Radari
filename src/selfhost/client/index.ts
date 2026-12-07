/**
 * Tech Radar self-hosted: stands in for `@supabase/supabase-js` (alias in vite.config.ts).
 * Same `createClient` call and the methods the app uses; everything runs against this app's
 * own server and PostgreSQL, so no Supabase service is involved.
 * Type checking still uses the real package's types (it stays a devDependency).
 */
import { AuthClient } from "./auth";
import { Channel } from "./realtime";
import { QueryBuilder } from "./query";
import { StorageClient } from "./storage";
import { createTransport } from "./transport";

/* eslint-disable @typescript-eslint/no-explicit-any */

// The app's siteUrl() reads SITE_URL on the server and a build-time VITE_SITE_URL in the browser,
// which would fall back to the hosted service's address. A self-hosted build serves many
// addresses, so in the browser the site's address is the page's own origin.
if (typeof window !== "undefined" && typeof (globalThis as any).process === "undefined") {
  (globalThis as any).process = {
    env: { SITE_URL: window.location.origin, NODE_ENV: "production" },
  };
}

interface Options {
  global?: { headers?: Record<string, string>; fetch?: unknown };
  auth?: {
    storage?: Storage | undefined;
    persistSession?: boolean;
    autoRefreshToken?: boolean;
    detectSessionInUrl?: boolean;
    storageKey?: string;
  };
  db?: { schema?: string };
}

class SelfhostClient {
  readonly auth: AuthClient;
  readonly storage: StorageClient;
  private readonly channels = new Set<Channel>();
  private readonly t;
  private readonly schemaName: string;

  constructor(
    private readonly apiKey: string,
    options: Options = {},
  ) {
    const customFetch =
      typeof options.global?.fetch === "function"
        ? (options.global.fetch as Parameters<typeof createTransport>[1])
        : undefined;
    this.t = createTransport(apiKey, customFetch);
    this.schemaName = options.db?.schema ?? "public";
    const header =
      options.global?.headers?.["Authorization"] ?? options.global?.headers?.["authorization"];
    const headerToken = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
    const browser = typeof window !== "undefined";
    this.auth = new AuthClient(this.t, {
      persist: browser && options.auth?.persistSession !== false,
      storage: options.auth?.storage ?? (browser ? window.localStorage : undefined),
      storageKey: options.auth?.storageKey ?? "sb-selfhost-auth-token",
      autoRefresh: browser && options.auth?.autoRefreshToken !== false,
      headerToken: headerToken && headerToken !== apiKey ? headerToken : undefined,
    });
    this.storage = new StorageClient(this.t, () => this.token());
  }

  private token() {
    return this.auth.accessToken();
  }

  private runner() {
    return async (spec: any, signal?: AbortSignal) => {
      const token = await this.token();
      const r = await this.t.query(spec, token, signal);
      // A stored sign-in the server no longer accepts (expired early, signed out elsewhere, or
      // from an earlier installation of this site): refresh it or sign out, then retry once.
      if (token && (r as any)?.error?.code === "PGRST301") {
        const next = await this.auth.tokenRejected(token);
        if (next !== token) return this.t.query(spec, next, signal);
      }
      return r;
    };
  }

  from(table: string) {
    return new QueryBuilder(this.runner(), { kind: "select", schema: this.schemaName, table });
  }

  schema(name: string) {
    return {
      from: (table: string) =>
        new QueryBuilder(this.runner(), { kind: "select", schema: name, table }),
      rpc: (
        fn: string,
        args?: Record<string, unknown>,
        opts?: { head?: boolean; count?: "exact" },
      ) => this.rpcIn(name, fn, args, opts),
    };
  }

  rpc(
    fn: string,
    args?: Record<string, unknown>,
    opts?: { head?: boolean; count?: "exact" | "planned" | "estimated"; get?: boolean },
  ) {
    return this.rpcIn(this.schemaName, fn, args, opts);
  }

  private rpcIn(
    schema: string,
    fn: string,
    args?: Record<string, unknown>,
    opts?: { head?: boolean; count?: "exact" | "planned" | "estimated" },
  ) {
    const b = new QueryBuilder(this.runner(), { kind: "rpc", schema, fn, args: args ?? {} });
    if (opts?.count || opts?.head)
      b.select("*", {
        ...(opts.count ? { count: opts.count } : {}),
        ...(opts.head ? { head: true } : {}),
      });
    return b;
  }

  channel(name: string) {
    const ch = new Channel(name, () => this.token());
    this.channels.add(ch);
    return ch;
  }
  getChannels() {
    return [...this.channels];
  }
  async removeChannel(ch: Channel) {
    this.channels.delete(ch);
    return ch.unsubscribe();
  }
  async removeAllChannels() {
    const all = [...this.channels];
    this.channels.clear();
    return Promise.all(all.map((c) => c.unsubscribe()));
  }

  /** supabase-js exposes these; the app does not rely on them. */
  get realtime() {
    return { setAuth: () => undefined };
  }
  get functions() {
    return {
      invoke: async () => ({
        data: null,
        error: new Error("Edge functions are not available in the self-hosted edition"),
      }),
    };
  }
  get supabaseKey() {
    return this.apiKey;
  }
}

export function createClient(_url: string, key: string, options?: Options): any {
  return new SelfhostClient(key, options);
}

export type SupabaseClient = any;
export type User = any;
export type Session = any;
export { AuthError } from "./auth";
