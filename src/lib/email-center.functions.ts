import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAuthRate } from "./auth-rate.server";
import { assertActiveAdmin } from "./admin-guard";
import { dbError } from "./safe-db-error";
import { BRIDGE_TOPICS, EMAIL_TOPICS } from "./email-center";

type Ctx = { supabase: import("@supabase/supabase-js").SupabaseClient; userId: string };

/** Admin overview: provider status, topic switches and what is waiting for an email copy. */
export const getEmailCenter = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertActiveAdmin(context as never, "email_center");
    const { emailConfigured } = await import("./email-sender.server");
    const db = (context as Ctx).supabase;
    const [{ data: topics }, { data: gov }] = await Promise.all([
      db.from("email_topics" as never).select("key,enabled,updated_at"),
      db.from("gov_settings").select("notices_released").maybeSingle(),
    ]);
    return {
      provider: emailConfigured(),
      topics: ((topics ?? []) as { key: string; enabled: boolean; updated_at: string }[]).filter(
        (t) => BRIDGE_TOPICS.includes(t.key),
      ),
      committeeReleased: !!(gov as { notices_released?: boolean } | null)?.notices_released,
    };
  });

export const setEmailTopic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .object({ key: z.string().refine((k) => BRIDGE_TOPICS.includes(k)), enabled: z.boolean() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "email:setEmailTopic");
    const { error } = await (context as Ctx).supabase.rpc(
      "email_topic_set" as never,
      {
        _key: data.key,
        _enabled: data.enabled,
      } as never,
    );
    if (error) throw dbError(error.message);
    return { ok: true };
  });

/**
 * Sends a message only to the signed-in admin's own address: a topic's sample, or text they
 * wrote on the page (e.g. the executive briefing). Never to anyone else.
 */
export const sendEmailToMe = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((d: unknown) =>
    z
      .union([
        z.object({ topic: z.string().refine((k) => EMAIL_TOPICS.some((t) => t.key === k)) }),
        z.object({
          subject: z.string().trim().min(1).max(200),
          text: z.string().trim().min(1).max(20000),
        }),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "email:sendEmailToMe");
    await assertActiveAdmin(context as never, "email_center");
    const { emailConfigured, sendEmail } = await import("./email-sender.server");
    if (!emailConfigured()) return { ok: false as const, code: "not_configured" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: u, error } = await supabaseAdmin.auth.admin.getUserById(context.userId);
    const email = u?.user?.email;
    if (error || !email) return { ok: false as const, code: "no_address" };
    const msg =
      "topic" in data
        ? (() => {
            const t = EMAIL_TOPICS.find((x) => x.key === data.topic)!;
            return {
              subject: `[Test] ${t.sample.subject}`,
              text: `${t.sample.body}\n\n— Test email from the Email center.`,
            };
          })()
        : { subject: data.subject, text: data.text };
    const r = await sendEmail({ to: [email], subject: msg.subject, text: msg.text });
    return r.ok ? { ok: true as const, code: "ok" } : { ok: false as const, code: r.code };
  });
