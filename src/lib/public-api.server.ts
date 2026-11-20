import { createClient } from "@supabase/supabase-js";
import { verifyApiKey } from "./api-keys.server";
import { checkRateLimit, rateHeaders, tooManyRequests } from "./rate-limit";
import { publicJson, technologyQuery, retiredEditionsResponse } from "./public-api";
import { toPublicRecord } from "./search";
import { decodeCursor, nextCursor } from "./pagination";
/** Called only inside request handlers; never forwards caller credentials. */
export function publicClient() {
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
  return createClient(process.env["SUPABASE_URL"]!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(input instanceof Request ? input.headers : undefined);
        new Headers(init?.headers).forEach((v, k) => headers.set(k, v));
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`)
          headers.delete("Authorization");
        headers.set("apikey", key);
        return fetch(input, {
          ...init,
          headers,
          signal: init?.signal ?? AbortSignal.timeout(10_000),
        });
      },
    },
  });
}
export async function readPublicApi(
  request: Request,
  kind: "technologies" | "technology" | "editions" | "openapi",
  id?: string,
) {
  try {
    const auth = request.headers.get("authorization");
    const keyed = auth !== null;
    // Limit first (by IP) so invalid keys are throttled too; verified keys then get their own budget.
    const pre = await checkRateLimit(request, `v1:${kind}`, "anonymous");
    if (!keyed && !pre.allowed) return tooManyRequests(pre, request.headers.get("accept-language"));
    if (keyed && !(await verifyApiKey(auth, "read"))) {
      if (!pre.allowed) return tooManyRequests(pre, request.headers.get("accept-language"));
      const { recordSecurityEvent } = await import("./security-events.server");
      await recordSecurityEvent(request, {
        category: "unauthorized",
        severity: "medium",
        action: "invalid_api_key",
        resource: `/api/public/v1/${kind}`,
        trust: "server",
      });
      return publicJson({ error: "unauthorized" }, 401);
    }
    const rate = keyed ? await checkRateLimit(request, `v1k:${kind}`, "api_key") : pre;
    if (!rate.allowed) return tooManyRequests(rate, request.headers.get("accept-language"));
    const res = await readInner(request, kind, keyed, id);
    for (const [k, v] of Object.entries(rateHeaders(rate))) res.headers.set(k, v);
    return res;
  } catch {
    return publicJson({ error: "unavailable" }, 503);
  }
}
async function readInner(
  request: Request,
  kind: "technologies" | "technology" | "editions" | "openapi",
  keyed: boolean,
  id?: string,
) {
  try {
    if (kind === "openapi") {
      const { openapi } = await import("./openapi");
      return publicJson(openapi);
    }
    if (kind === "editions") return retiredEditionsResponse();
    const sb = publicClient();
    const { publicRecordStatus, toStatusDateMap } = await import("./item-status");
    // Displayed "New" status expires by the shared rule; stored data is untouched.
    const datesRead = sb.rpc("radar_item_status_dates").then(
      ({ data }) => toStatusDateMap(data),
      () => toStatusDateMap(null),
    );
    if (kind === "technology") {
      // Bounded id before it reaches the database (item ids are at most 120 characters).
      if (!id || id.length > 120) return publicJson({ error: "not_found" }, 404);
      const { data, error } = await sb
        .from("radar_items_public")
        .select("id,data")
        .eq("id", id!)
        .maybeSingle();
      if (error) return publicJson({ error: "unavailable" }, 503);
      return data
        ? publicJson({
            data: toPublicRecord(
              publicRecordStatus({ ...data.data, id: data.id }, await datesRead),
            ),
          })
        : publicJson({ error: "not_found" }, 404);
    }
    const parsed = technologyQuery(keyed).safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!parsed.success)
      return publicJson({ error: "invalid_query", issues: parsed.error.issues }, 400);
    const { page, per_page, ring, quadrant, q, cursor } = parsed.data;
    const fromCursor = cursor === undefined ? null : decodeCursor(cursor);
    if (cursor !== undefined && fromCursor === null)
      return publicJson({ error: "invalid_cursor" }, 400);
    const start = fromCursor ?? (page - 1) * per_page;
    if (!Number.isSafeInteger(start + per_page)) return publicJson({ error: "invalid_query" }, 400);
    let query = sb.from("radar_items_public").select("id,data,sort", { count: "exact" });
    if (ring) query = query.eq("data->>ring", ring);
    if (quadrant) query = query.eq("data->>quadrant", quadrant);
    // Filter values never enter PostgREST's raw .or() grammar.
    if (q) query = query.ilike("data->>name", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
    const { data, error, count } = await query
      .order("sort")
      .order("id")
      .range(start, start + per_page - 1);
    const dates = await datesRead;
    return error
      ? publicJson({ error: "unavailable" }, 503)
      : publicJson({
          data: (data ?? []).map((r) =>
            toPublicRecord(publicRecordStatus({ ...r.data, id: r.id }, dates)),
          ),
          page,
          per_page,
          total: count ?? 0,
          next_cursor: nextCursor(start, per_page, count ?? 0),
        });
  } catch {
    return publicJson({ error: "unavailable" }, 503);
  }
}
