/**
 * Tech Radar self-hosted: runs a compiled query as the caller. Each request is one transaction
 * that takes on the caller's role (anon / authenticated / service_role) and claims, exactly the
 * settings the app's database functions and row-level security policies read.
 */
import type { Caller, QueryResult, QuerySpec, WireError } from "../shared/spec";
import { catalog } from "./catalog";
import { ApiError, compile } from "./compile";
import { db } from "./db";
import { verifyAccessToken, type Claims } from "./tokens";

export interface Identity {
  role: "anon" | "authenticated" | "service_role";
  claims: Record<string, unknown>;
}

export async function identify(caller: Caller): Promise<Identity> {
  if (caller.kind === "service") return { role: "service_role", claims: { role: "service_role" } };
  if (caller.kind === "anon") return { role: "anon", claims: { role: "anon" } };
  const claims = await verifyAccessToken(caller.token);
  if (!claims) throw new ApiError(401, "PGRST301", "JWT expired or invalid");
  return { role: "authenticated", claims: claims as Claims & Record<string, unknown> };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Tx = { unsafe: (q: string, p?: unknown[]) => Promise<any[] & { count: number }> };

/** Runs `fn` in a transaction as the identity (role, claims, request settings). */
export async function asIdentity<T>(
  who: Identity,
  fn: (tx: Tx) => Promise<T>,
  requestId?: string,
): Promise<T> {
  return db().begin(async (tx) => {
    await tx.unsafe(
      `select set_config('role', $1, true), set_config('request.jwt.claims', $2, true),
              set_config('request.jwt.claim.sub', $3, true), set_config('request.jwt.claim.role', $1, true),
              set_config('request.headers', $4, true), set_config('statement_timeout', '60s', true)`,
      [
        who.role,
        JSON.stringify(who.claims),
        String(who.claims["sub"] ?? ""),
        JSON.stringify(requestId ? { "x-request-id": requestId } : {}),
      ],
    );
    return fn(tx as unknown as Tx);
  }) as Promise<T>;
}

export function pgError(e: unknown): { status: number; error: WireError } {
  if (e instanceof ApiError)
    return {
      status: e.status,
      error: { message: e.message, code: e.code, details: e.details, hint: e.hint },
    };
  const pg = e as { code?: string; message?: string; detail?: string; hint?: string };
  const code = pg.code ?? "";
  const status =
    code === "42501"
      ? 403
      : code === "23505" || code === "23503"
        ? 409
        : code === "P0001"
          ? 400
          : code.startsWith("22") || code.startsWith("23")
            ? 400
            : code === "57014"
              ? 500
              : code
                ? 400
                : 500;
  return {
    status,
    error: {
      message: pg.message ?? String(e),
      code,
      details: pg.detail ?? null,
      hint: pg.hint ?? null,
    },
  };
}

function fail(status: number, error: WireError): QueryResult {
  return { data: null, error, count: null, status, statusText: "" };
}

export async function runQuery(spec: QuerySpec, caller: Caller): Promise<QueryResult> {
  try {
    const who = await identify(caller);
    let cat = await catalog(db());
    let compiled;
    try {
      compiled = compile(spec, cat);
    } catch (e) {
      // A migration may have added the table or function since the catalog was read.
      if (
        e instanceof ApiError &&
        (e.code === "PGRST205" || e.code === "PGRST202" || e.code === "PGRST200")
      ) {
        cat = await catalog(db(), true);
        compiled = compile(spec, cat);
      } else throw e;
    }
    const c = compiled;
    return await asIdentity(who, async (tx) => {
      let count: number | null = null;
      if (c.countText) {
        const [r] = await tx.unsafe(c.countText, c.params);
        count = Number(r?.["n"] ?? 0);
      }
      if (spec.head && c.shape === "rows")
        return { data: null, error: null, count, status: 200, statusText: "OK" };
      const res = await tx.unsafe(c.text, c.params);
      if (c.shape === "command") {
        return {
          data: null,
          error: null,
          count: spec.count ? res.count : null,
          status: spec.kind === "insert" || spec.kind === "upsert" ? 201 : 204,
          statusText: "OK",
        };
      }
      if (c.shape === "void")
        return { data: null, error: null, count, status: 204, statusText: "OK" };
      const raw = res[0]?.["data"] as string | null | undefined;
      let data: unknown = raw == null ? null : JSON.parse(raw);
      if (c.shape === "object") data = Array.isArray(data) ? (data[0] ?? null) : data;
      if (c.shape === "rows" && spec.kind !== "select" && spec.kind !== "rpc" && spec.count)
        count = (data as unknown[]).length;
      if (spec.single && c.shape === "rows") {
        const rows = data as unknown[];
        if (rows.length === 1) data = rows[0];
        else if (rows.length === 0 && spec.single === "maybe") data = null;
        else {
          // supabase-js maybeSingle(): more than one row is an error, as is single() with none.
          throw new ApiError(
            406,
            "PGRST116",
            "JSON object requested, multiple (or no) rows returned",
            `The result contains ${rows.length} rows`,
          );
        }
      }
      return {
        data,
        error: null,
        count,
        status: spec.kind === "insert" || spec.kind === "upsert" ? 201 : 200,
        statusText: "OK",
      };
    });
  } catch (e) {
    const { status, error } = pgError(e);
    if (status >= 500) console.error("[selfhost] query failed:", error.message);
    return fail(status, error);
  }
}
