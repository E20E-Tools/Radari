import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { featureGuard } from "./features.functions";

/** Backup reviewer while an admin is away (migration 0132). */
export interface ReviewCover {
  backupId: string;
  startsOn: string;
  endsOn: string;
  note: string;
}

export const getReviewCover = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("review_cover")])
  .handler(async ({ context }) => {
    const db = (await assertActiveAdmin(context, "requests.review_cover")) as SupabaseClient;
    const [{ data: row }, { data: ids }] = await Promise.all([
      db
        .from("request_review_cover")
        .select("backup_id,starts_on,ends_on,note")
        .eq("admin_id", context.userId)
        .maybeSingle(),
      db.rpc("active_admin_ids"),
    ]);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const admins = await Promise.all(
      ((ids ?? []) as string[])
        .filter((id) => id !== context.userId)
        .map(async (id) => {
          const { data } = await supabaseAdmin.auth.admin.getUserById(id);
          return { id, email: data?.user?.email ?? id };
        }),
    );
    const r = row as { backup_id: string; starts_on: string; ends_on: string; note: string } | null;
    return {
      cover: r
        ? { backupId: r.backup_id, startsOn: r.starts_on, endsOn: r.ends_on, note: r.note }
        : null,
      admins,
    };
  });

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const setReviewCover = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("review_cover")])
  .validator((d: unknown) =>
    z
      .union([
        z.object({ clear: z.literal(true) }).strict(),
        z
          .object({
            backupId: z.string().uuid(),
            startsOn: day,
            endsOn: day,
            note: z.string().trim().max(300).default(""),
          })
          .strict(),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "requests:setReviewCover");
    const db = context.supabase as SupabaseClient;
    const { error } =
      "clear" in data
        ? await db.rpc("review_cover_set", {
            _backup: null,
            _starts: null,
            _ends: null,
            _note: null,
          })
        : await db.rpc("review_cover_set", {
            _backup: data.backupId,
            _starts: data.startsOn,
            _ends: data.endsOn,
            _note: data.note,
          });
    if (error) {
      const m = error.message;
      throw new Error(
        m.includes("backup_must_be_another_admin")
          ? "The backup must be another active administrator."
          : m.includes("invalid_dates")
            ? "Choose dates up to 120 days long, ending today or later."
            : "Could not save the backup reviewer.",
      );
    }
    return { ok: true };
  });
