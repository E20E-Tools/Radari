import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { requireFeature } from "./features.server";
import {
  assertHomeImagesAllowed,
  emptyHomeConfig,
  publishedHomeLayout,
  sanitizeHomeLayout,
  type HomeConfig,
  type HomeLayout,
} from "./home-layout";

export const getHomeLayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireFeature("appearance", context);
    const db = await assertActiveAdmin(context, "home_layout.read");
    const { data, error } = await db.rpc("home_layout_read");
    if (error) {
      if (["PGRST202", "42883"].includes(error.code))
        return { ready: false, stamp: null as string | null, config: emptyHomeConfig() };
      throw new Error("Home Page Builder settings could not be loaded.");
    }
    const raw = data as { value?: HomeConfig; updated_at?: string } | null;
    const value = raw?.value;
    return {
      ready: true,
      stamp: raw?.updated_at ?? null,
      config: {
        draft: value?.draft ? sanitizeHomeLayout(value.draft) : null,
        published: publishedHomeLayout(value?.published),
        history: (value?.history ?? []).slice(0, 20).map((v) => ({
          id: v.id,
          actor: v.actor,
          actorName: v.actorName ?? null,
          at: v.at,
          layout: sanitizeHomeLayout(v.layout),
        })),
      } satisfies HomeConfig,
    };
  });
export type HomeAction = "draft" | "publish" | "restore" | "reset" | "import";
export const saveHomeLayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    (input: {
      layout: HomeLayout;
      stamp: string | null;
      action: HomeAction;
      version?: string | undefined;
      confirmation?: string | undefined;
    }) => {
      if (!["draft", "publish", "restore", "reset", "import"].includes(input.action))
        throw new Error("Invalid layout action");
      if (input.stamp !== null && (typeof input.stamp !== "string" || input.stamp.length > 50))
        throw new Error("Invalid revision");
      if (input.action === "reset" && input.confirmation !== "RESET")
        throw new Error("Type RESET to restore defaults");
      if (input.version && !/^[a-zA-Z0-9-]{1,80}$/.test(input.version))
        throw new Error("Invalid version");
      const layout = sanitizeHomeLayout(input.layout);
      assertHomeImagesAllowed(layout);
      return { ...input, layout };
    },
  )
  .handler(async ({ context, data }) => {
    await requireFeature("appearance", context);
    const db = await assertActiveAdmin(context, `home_layout.${data.action}`);
    const { data: result, error } = await db.rpc("home_layout_save", {
      _layout: data.layout,
      _expected: data.stamp,
      _action: data.action,
      _version: data.version ?? null,
      _confirmation: data.confirmation ?? null,
    });
    if (error) {
      if (["PGRST202", "42883"].includes(error.code))
        throw new Error("Saving needs approval to activate the staged database changes.");
      if (error.message.includes("home_layout_conflict"))
        throw new Error("Another admin saved first. Reload and review before saving again.");
      throw new Error("Layout not saved. Check permissions and validation, then retry.");
    }
    return result as { updated_at: string; value: HomeConfig };
  });
