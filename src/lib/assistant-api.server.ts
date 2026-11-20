import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { assistantRequestSchema } from "./assistant-request";
import { requireFeature } from "./features.server";
import { serviceForFeature, serviceCheckOutcome } from "./perm-matrix";
import { runAssistant } from "./assistant-run.server";

/** Raw HTTP boundary mirrors auth + featureGuard, including the permission-matrix check. */
export async function assistantStreamResponse(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store" };
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin)
    return Response.json({ error: "Forbidden" }, { status: 403, headers });
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const url = process.env["SUPABASE_URL"];
  if (!token || token.split(".").length !== 3 || !key || !url)
    return Response.json({ error: "Sign in required" }, { status: 401, headers });
  const supabase = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
      fetch: (input, init) =>
        fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(10000) }),
    },
  });
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims?.sub)
    return Response.json({ error: "Sign in required" }, { status: 401, headers });
  const context = { supabase, userId: data.claims.sub };
  // Initial acknowledgement distinguishes an admitted stream from a missing transport.
  try {
    await requireFeature("ai_assistant", context);
    const svc = serviceForFeature("ai_assistant");
    if (svc) {
      const check = await supabase.rpc("perm_require_service", { _svc: svc });
      if (serviceCheckOutcome(check.error) !== "allowed")
        return Response.json({ error: "Assistant access unavailable" }, { status: 403, headers });
    }
  } catch {
    return Response.json({ error: "Assistant access unavailable" }, { status: 403, headers });
  }
  // Bound request size before JSON parsing (same maximum validated conversation as the RPC).
  const { readCappedText } = await import("./http-guard");
  let parsed;
  try {
    parsed = assistantRequestSchema.safeParse(
      JSON.parse((await readCappedText(new Response(request.body), 220000, request.signal)) ?? ""),
    );
  } catch {
    return Response.json({ error: "Invalid conversation" }, { status: 400, headers });
  }
  if (!parsed.success)
    return Response.json({ error: "Invalid conversation" }, { status: 400, headers });
  const abort = new AbortController();
  const signal = AbortSignal.any([abort.signal, request.signal]);
  let task: Promise<void> | undefined;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: object) => {
        if (!signal.aborted)
          controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      emit({ type: "ready" });
      task = runAssistant(parsed.data, context, {
        signal,
        // Strict settlement: only progress phases cross before the settled terminal result.
        onProgress: (phase) => emit({ type: "status", phase }),
      })
        .then((result) => emit({ type: "done", result }))
        .catch(() =>
          emit({
            type: "done",
            result: { ok: false, error: "Could not complete the assistant answer." },
          }),
        )
        .finally(() => {
          if (!signal.aborted) controller.close();
        });
      // Nitro attaches the Worker lifetime hook to its Request. Keep settlement alive on disconnect.
      (request as Request & { waitUntil?: (promise: Promise<unknown>) => void }).waitUntil?.(task);
    },
    async cancel() {
      abort.abort();
      await task;
    },
  });
  return new Response(body, {
    headers: {
      ...headers,
      "Content-Type": "text/event-stream; charset=utf-8",
      "X-Accel-Buffering": "no",
    },
  });
}
