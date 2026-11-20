import {
  parseTrendReport,
  trendsPrompt,
  weekStart,
  TREND_ITEM_CAP,
  type TrendReport,
} from "./ai-trends";
import type { AssistantItem } from "./assistant-context";

export type RefreshResult =
  { ok: true; skipped?: string } | { ok: false; error: string; code: string };
export interface RefreshDependencies {
  claim: (
    key: string,
    scheduled: boolean,
    period: string,
  ) => Promise<{ ok: boolean; token?: string; code?: string }>;
  loadItems: () => Promise<AssistantItem[]>;
  generate: (
    system: string,
    key: string,
    scheduled: boolean,
  ) => Promise<
    | { ok: true; text: string; model: string; host: string }
    | { ok: false; code: string; error: string }
  >;
  finish: (
    token: string,
    result: {
      report: TrendReport | null;
      model: string | null;
      host: string | null;
      error: string | null;
    },
  ) => Promise<boolean>;
}

/** One bounded run, no provider retries or chained invocation. Last good data is owned by atomic finish. */
export async function refreshTrends(
  deps: RefreshDependencies,
  options: { requestId: string; scheduled: boolean; now?: Date },
): Promise<RefreshResult> {
  const period = weekStart(options.now ?? new Date());
  const key = options.scheduled ? `cron-trends-en-${period}` : options.requestId;
  const claim = await deps.claim(key, options.scheduled, period);
  if (!claim.ok || !claim.token) {
    const code = claim.code ?? "unavailable";
    if (code === "fresh" || code === "weekly_disabled") return { ok: true, skipped: code };
    return {
      ok: false,
      code,
      error:
        code === "busy"
          ? "A trends refresh is already running."
          : code === "unknown_outcome"
            ? "A previous refresh has an uncertain outcome. An administrator must review it before another attempt."
            : "AI trends refresh is paused or unavailable. An administrator can review the AI settings.",
    };
  }
  const token = claim.token;
  let result: Parameters<RefreshDependencies["finish"]>[1] = {
    report: null,
    model: null,
    host: null,
    error: "unknown_outcome",
  };
  let error = "The trends refresh could not complete. The last successful report is unchanged.";
  try {
    const items = await deps.loadItems();
    if (!items.length || items.length > TREND_ITEM_CAP) {
      result.error = items.length ? "item_cap" : "empty_radar";
      error = items.length
        ? `AI trends supports up to ${TREND_ITEM_CAP} technologies per refresh; no AI request was sent.`
        : "No public technologies are available to analyse.";
    } else {
      const generated = await deps.generate(trendsPrompt(items), key, options.scheduled);
      if (!generated.ok) {
        result.error = ["network", "timeout", "usage_unrecorded"].includes(generated.code)
          ? "unknown_outcome"
          : generated.code;
        error = generated.error;
      } else {
        const report = parseTrendReport(generated.text, items);
        result = {
          report,
          model: generated.model,
          host: generated.host,
          error: report ? null : "invalid_response",
        };
        if (!report)
          error =
            "AI returned an incomplete or invalid report. The last successful report is unchanged.";
      }
    }
  } catch {
    result.error = "unknown_outcome";
  }
  try {
    if (!(await deps.finish(token, result)))
      return {
        ok: false,
        code: "save_unconfirmed",
        error:
          "The refresh could not be confirmed as saved. Do not repeat it until an administrator reviews its status.",
      };
  } catch {
    return {
      ok: false,
      code: "save_unconfirmed",
      error:
        "The refresh could not be confirmed as saved. Do not repeat it until an administrator reviews its status.",
    };
  }
  return result.report ? { ok: true } : { ok: false, code: result.error ?? "unavailable", error };
}
