import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeItem } from "./assistant-context";
import { refreshTrends, type RefreshDependencies } from "./ai-trends-refresh";
import { TREND_ITEM_CAP } from "./ai-trends";
import { runProviderBatch } from "./ai-batch.server";

export async function runTrendsRefresh(
  db: SupabaseClient,
  options: { userId: string; requestId: string; scheduled: boolean },
) {
  const deps: RefreshDependencies = {
    claim: async (key, scheduled, period) => {
      const { data, error } = await db.rpc("ai_trends_claim", {
        _key: key,
        _scheduled: scheduled,
        _period: period,
      });
      if (error || !data || typeof data !== "object") return { ok: false, code: "not_installed" };
      return {
        ok: data.ok === true,
        token: typeof data.token === "string" ? data.token : undefined,
        code: typeof data.code === "string" ? data.code : undefined,
      };
    },
    loadItems: async () => {
      const { data, error } = await db
        .from("radar_items_public")
        .select("id,data")
        .order("id")
        .limit(TREND_ITEM_CAP + 1);
      if (error) throw new Error("public_read_failed");
      return (data ?? []).flatMap((row) => {
        const item = normalizeItem(row.id, row.data);
        return item ? [item] : [];
      });
    },
    generate: async (system, requestKey, scheduled) => {
      const user = "Write the technology trends report now.";
      const result = await runProviderBatch({
        supabaseAdmin: db,
        userId: options.userId,
        requestKey,
        inputChars: system.length + user.length,
        plan: () => [{ system, user }],
        scheduled,
        failOnTruncation: true,
      });
      if (!result.ok) return result;
      return { ok: true, text: result.texts[0] ?? "", model: result.model, host: result.host };
    },
    finish: async (token, result) => {
      const { data, error } = await db.rpc("ai_trends_finish", {
        _token: token,
        _report: result.report,
        _model: result.model,
        _host: result.host,
        _error: result.error,
      });
      return !error && data === true;
    },
  };
  return refreshTrends(deps, options);
}
