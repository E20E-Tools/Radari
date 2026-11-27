import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { requireAuthRate } from "./auth-rate.server";
import type { ToolResult } from "./ai-tools";
import { loadVisibleRows, type ViewRowsClient, type VisibleRows } from "./ai-view-rows";
import {
  LIMITS,
  VIEW_SPEC_SCHEMA,
  parseViewSpec,
  runViewSpec,
  viewInstructions,
  viewPromptSchema,
  type ViewKind,
  type ViewResult,
  type ViewSpec,
} from "./ai-view-spec";
import { riyadhToday } from "./riyadh-date";
import {
  canPin,
  effectivePinned,
  isMissingTable,
  pinTarget,
  readPinRows,
  type PanelPinRow,
  type PinTable,
} from "./ai-panel-pins";

/**
 * AI report and dashboard builder (docs/agents/ai.md root-19g). The AI call is the same as every
 * other AI tool (root-19b): signed in, its own switch (off by default), rate keyed `ai:<name>`, one
 * budgeted `runJsonAi` call through `runTool` (account check, scope guard on the typed request,
 * daily limit). The model sees only the field allow-list and quadrant names, never radar rows.
 * Its reply is a declarative spec that is validated here and run in TypeScript over the rows the
 * caller's own session can read. Running a stored spec and the saved panels never call the AI.
 */

type Db = SupabaseClient;
type Ctx = { supabase: unknown; userId: string };
const db = (c: Ctx) => c.supabase as Db;
const today = () => riyadhToday();

/** Radar rows the caller may read, flagged `incomplete` when any read failed (ai-view-rows.ts). */
const loadVisible = (client: Db): Promise<VisibleRows> =>
  loadVisibleRows(client as unknown as ViewRowsClient);

export interface BuiltView {
  spec: ViewSpec;
  result: ViewResult;
  /** Parts of the AI's answer that broke a rule and were left out, with the reason. */
  dropped: string[];
  /** Some radar rows or labels could not be read, so the result may be missing data. */
  incomplete: boolean;
}

async function build(kind: ViewKind, data: z.infer<typeof viewPromptSchema>, context: Ctx) {
  const { runTool } = await import("./ai-tools.server");
  const visible = await loadVisible(db(context));
  const r = await runTool<unknown>({
    db: db(context),
    userId: context.userId,
    requestId: data.requestId,
    schemaName: `${kind}_view_spec`,
    schema: VIEW_SPEC_SCHEMA,
    userText: data.prompt,
    instructions: viewInstructions(kind, visible.categories),
    input: `Request: ${data.prompt}\nToday: ${today()}`,
  });
  if (!r.ok) return r;
  const parsed = parseViewSpec(r.value, kind);
  if (!parsed.ok) return { ok: false as const, error: parsed.error };
  return {
    ok: true as const,
    value: {
      spec: parsed.spec,
      result: runViewSpec(parsed.spec, visible.items, visible.categories, today()),
      dropped: parsed.dropped,
      incomplete: visible.incomplete,
    },
  };
}

export const aiBuildReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_report_builder")])
  .validator((d: unknown) => viewPromptSchema.parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<BuiltView>> => {
    await requireAuthRate(context.userId, "ai:aiBuildReport");
    return build("report", data, context);
  });

export const aiBuildDashboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_dashboard_builder")])
  .validator((d: unknown) => viewPromptSchema.parse(d))
  .handler(async ({ data, context }): Promise<ToolResult<BuiltView>> => {
    await requireAuthRate(context.userId, "ai:aiBuildDashboard");
    return build("dashboard", data, context);
  });

/** Runs an already-built spec again (Archy hand-off, refresh). No AI call. */
async function rerun(kind: ViewKind, spec: unknown, context: Ctx): Promise<ToolResult<BuiltView>> {
  const parsed = parseViewSpec(spec, kind);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const visible = await loadVisible(db(context));
  return {
    ok: true,
    value: {
      spec: parsed.spec,
      result: runViewSpec(parsed.spec, visible.items, visible.categories, today()),
      dropped: parsed.dropped,
      incomplete: visible.incomplete,
    },
  };
}
const specInput = z.object({ spec: z.unknown() });

export const runAiReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_report_builder")])
  .validator((d: unknown) => specInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "views:runAiReport");
    return rerun("report", data.spec, context);
  });

export const runAiDashboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_dashboard_builder")])
  .validator((d: unknown) => specInput.parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "views:runAiDashboard");
    return rerun("dashboard", data.spec, context);
  });

// ---------- saved dashboard panels (table ai_dashboard_panels, owner-only RLS) ----------
export interface SavedPanel {
  id: string;
  title: string;
  pinned: boolean;
  shared: boolean;
  mine: boolean;
  /** Whether this person may pin or unpin it (own panels; shared panels once personal pins exist). */
  canPin: boolean;
  position: number;
  updatedAt: string;
  /** Null when the stored spec no longer passes validation (shown as a broken panel). */
  view: BuiltView | null;
  error: string;
}
type PanelRow = {
  id: string;
  owner_id: string;
  title: string;
  spec: unknown;
  pinned: boolean;
  shared: boolean;
  position: number;
  updated_at: string;
};
const uuid = z.string().uuid();

export const listAiPanels = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("ai_dashboard_builder")])
  .handler(async ({ context }): Promise<SavedPanel[]> => {
    await requireAuthRate(context.userId, "views:listAiPanels");
    const { data, error } = await db(context)
      .from("ai_dashboard_panels")
      .select("id,owner_id,title,spec,pinned,shared,position,updated_at")
      .order("position")
      .order("updated_at", { ascending: false })
      .limit(LIMITS.panels * 3);
    if (error) throw new Error("Saved dashboard panels could not be loaded.");
    const rows = (data ?? []) as PanelRow[];
    // Personal pins for shared panels (L5); a missing table means "not installed yet".
    const pinTable: PinTable = rows.some((r) => r.shared)
      ? await (async () => {
          const res = await db(context)
            .from("ai_dashboard_panel_pins")
            .select("panel_id,pinned")
            .eq("user_id", context.userId);
          return readPinRows(res.data, res.error);
        })()
      : { installed: false, pins: new Map() };
    const visible: VisibleRows = rows.length
      ? await loadVisible(db(context))
      : { items: [], categories: [], incomplete: false };
    return rows.map((r): SavedPanel => {
      const base = {
        id: r.id,
        title: r.title,
        pinned: effectivePinned(r, pinTable),
        shared: r.shared,
        mine: r.owner_id === context.userId,
        canPin: canPin(r, context.userId, pinTable),
        position: r.position,
        updatedAt: r.updated_at,
      };
      const parsed = parseViewSpec(r.spec, "dashboard");
      if (!parsed.ok)
        return { ...base, view: null, error: "This panel's saved description is no longer valid." };
      // One panel that cannot be computed is shown as broken; it never fails the whole list.
      try {
        return {
          ...base,
          view: {
            spec: parsed.spec,
            result: runViewSpec(parsed.spec, visible.items, visible.categories, today()),
            dropped: parsed.dropped,
            incomplete: visible.incomplete,
          },
          error: "",
        };
      } catch {
        return { ...base, view: null, error: "This panel could not be shown right now." };
      }
    });
  });

export const saveAiPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_dashboard_builder")])
  .validator((d: unknown) =>
    z
      .object({
        spec: z.unknown(),
        title: z.string().trim().min(1).max(LIMITS.title),
        /** Only admins may share (RLS); everyone else saves a private panel. */
        shared: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true } | { ok: false; error: string }> => {
    await requireAuthRate(context.userId, "views:saveAiPanel");
    const parsed = parseViewSpec(data.spec, "dashboard");
    if (!parsed.ok) return { ok: false, error: parsed.error };
    // Pin only what renders: the spec must run against the caller's own rows before it is saved.
    const visible = await loadVisible(db(context));
    try {
      runViewSpec(parsed.spec, visible.items, visible.categories, today());
    } catch {
      return { ok: false, error: "This view did not render, so it was not pinned." };
    }
    const { error } = await db(context).from("ai_dashboard_panels").insert({
      title: data.title,
      spec: parsed.spec,
      pinned: true,
      shared: data.shared,
    });
    if (error) {
      const limit = /panel_limit/.test(error.message ?? "");
      return {
        ok: false,
        error: limit
          ? `You can keep up to ${LIMITS.panels} saved panels. Delete one first.`
          : "The panel could not be saved.",
      };
    }
    return { ok: true };
  });

export const setAiPanelPinned = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_dashboard_builder")])
  .validator((d: unknown) => z.object({ id: uuid, pinned: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "views:setAiPanelPinned");
    const failed = { ok: false as const, error: "The panel could not be changed." };
    const { data: found, error: readError } = await db(context)
      .from("ai_dashboard_panels")
      .select("id,owner_id,pinned,shared")
      .eq("id", data.id);
    const row = (found ?? [])[0] as PanelPinRow | undefined;
    if (readError || !row) return failed;
    // Shared panels: the person's own pin (L5) once that table exists; otherwise the panel row.
    let installed = false;
    if (row.shared) {
      const probe = await db(context).from("ai_dashboard_panel_pins").select("panel_id").limit(1);
      if (probe.error && !isMissingTable(probe.error)) return failed;
      installed = !probe.error;
    }
    const target = pinTarget(row, context.userId, installed);
    if (target === "denied") return failed;
    if (target === "personal") {
      const { error } = await db(context)
        .from("ai_dashboard_panel_pins")
        .upsert(
          { panel_id: row.id, user_id: context.userId, pinned: data.pinned },
          { onConflict: "panel_id,user_id" },
        );
      return error ? failed : { ok: true as const };
    }
    const { data: rows, error } = await db(context)
      .from("ai_dashboard_panels")
      .update({ pinned: data.pinned })
      .eq("id", data.id)
      .select("id");
    if (error || !rows?.length) return failed;
    return { ok: true as const };
  });

export const deleteAiPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("ai_dashboard_builder")])
  .validator((d: unknown) => z.object({ id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "views:deleteAiPanel");
    const failed = { ok: false as const, error: "The panel could not be deleted." };
    // A panel the caller cannot see (someone else's private panel, or already gone) is reported as
    // not deleted, never as success (review 2026-11-27 L4).
    const { data: before, error: readError } = await db(context)
      .from("ai_dashboard_panels")
      .select("id")
      .eq("id", data.id);
    if (readError || !before?.length) return failed;
    const { error } = await db(context).from("ai_dashboard_panels").delete().eq("id", data.id);
    // RLS turns a delete the caller may not do into "0 rows"; check the row is really gone.
    const { data: left } = await db(context)
      .from("ai_dashboard_panels")
      .select("id")
      .eq("id", data.id);
    if (error || left?.length) return failed;
    return { ok: true as const };
  });
