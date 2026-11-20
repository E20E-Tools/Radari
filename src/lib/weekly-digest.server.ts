import type { SupabaseClient } from "@supabase/supabase-js";
import { groupProposals } from "./proposals";
import type { TechnologyRequest } from "./technology-requests";
import type { RadarItem } from "./radar-types";

/** Staff-only source data. Never expose this summary on a public read endpoint. */
export async function compileWeeklyDigest(client: SupabaseClient, now = new Date()) {
  const since = new Date(now.getTime() - 7 * 86400000).toISOString();
  const results = await Promise.all([
    client.from("radar_items").select("id,data"),
    client
      .from("radar_change_events")
      .select("item_id,operation")
      .gte("created_at", since)
      .eq("operation", "create"),
    client.from("technology_requests").select("*"),
    client.from("request_assignments").select("request_id,stage,reviewer_id"),
    client.from("request_decisions").select("request_id,stage,round,actor_id,action"),
  ]);
  for (const result of results) if (result.error) throw result.error;
  const [items, added, requests, assignments, decisions] = results;
  const moves = (items.data ?? []).flatMap((row) => {
    const item = row.data as RadarItem;
    return (item.history ?? []).flatMap((entry, index, history) =>
      entry.date >= since.slice(0, 10) &&
      entry.date <= now.toISOString().slice(0, 10) &&
      index > 0 &&
      history[index - 1]!.ring !== entry.ring
        ? [
            {
              name: item.name,
              from: history[index - 1]!.ring,
              to: entry.ring,
              date: entry.date,
            },
          ]
        : [],
    );
  });
  const allRequests = (requests.data ?? []) as TechnologyRequest[];
  const reviewers = [...new Set((assignments.data ?? []).map((a) => a.reviewer_id as string))].map(
    (id) => {
      const grouped = groupProposals(
        allRequests,
        assignments.data ?? [],
        decisions.data ?? [],
        id,
        now,
      );
      return {
        id,
        pending: grouped.mine.length,
        overdue: grouped.mine.filter((r) => grouped.overdue.some((o) => o.id === r.id)).length,
      };
    },
  );
  return {
    since,
    until: now.toISOString(),
    moves,
    added: (added.data ?? []).map((event) => ({
      id: event.item_id,
      name: items.data?.find((i) => i.id === event.item_id)?.data?.name ?? event.item_id,
    })),
    requests: allRequests
      .filter((r) => r.created_at >= since && r.created_at <= now.toISOString())
      .map((r) => ({ id: r.id, name: r.payload.name, status: r.status })),
    reviewers,
  };
}

export async function sendWeeklyDigest(client: SupabaseClient, onlyUser?: string) {
  const summary = await compileWeeklyDigest(client);
  let recipients: string[];
  if (onlyUser) recipients = [onlyUser];
  else {
    const { data, error } = await client
      .from("notification_preferences")
      .select("user_id")
      .eq("weekly_digest", true)
      .eq("unsubscribed_all", false);
    if (error) throw error; // Missing migration must fail closed, never send to a fallback list.
    recipients = (data ?? []).map((p) => p.user_id);
  }
  // notify_users currently permits request_stage only; a weekly event key provides retry deduplication.
  // Text is deliberately short: this existing pipeline caps each localized title at 300 characters.
  const weeklyTitle = `Weekly summary: ${summary.moves.length} ring moves · ${summary.added.length} added · ${summary.requests.length} new requests · ${summary.reviewers.reduce((n, r) => n + r.pending, 0)} pending reviews · ${summary.reviewers.reduce((n, r) => n + r.overdue, 0)} overdue`;
  const { error } = await client.rpc("notify_users", {
    _user_ids: recipients,
    _kind: "request_stage",
    _item: null,
    _key: onlyUser
      ? `weekly:test:${onlyUser}:${crypto.randomUUID()}`
      : `weekly:${summary.until.slice(0, 10)}`,
    _en: weeklyTitle,
    _ar: weeklyTitle, // English only; the column is required
  });
  if (error) throw error;
  const email = onlyUser ? null : await emailWeeklyDigest(client, recipients, summary);
  return { recipients: recipients.length, ...(email ? { email } : {}) };
}

type Summary = Awaited<ReturnType<typeof compileWeeklyDigest>>;
export function digestEmailText(s: Summary): string {
  const pending = s.reviewers.reduce((n, r) => n + r.pending, 0);
  const overdue = s.reviewers.reduce((n, r) => n + r.overdue, 0);
  const lines = [
    `Technology Radar weekly summary (${s.since.slice(0, 10)} to ${s.until.slice(0, 10)})`,
    "",
    `Ring moves (${s.moves.length})`,
    ...s.moves.map((m) => `- ${m.name}: ${m.from} -> ${m.to}`),
    "",
    `Technologies added (${s.added.length})`,
    ...s.added.map((a) => `- ${a.name}`),
    "",
    `New requests (${s.requests.length})`,
    ...s.requests.map((r) => `- ${r.name} (${r.status})`),
    "",
    `Reviews: ${pending} pending, ${overdue} overdue`,
    "",
    'You receive this because you chose "Also email me" for the weekly digest. Turn it off in your notification preferences.',
  ];
  return lines.join("\n").slice(0, 20000);
}

/**
 * Opt-in email copy. Skips silently (code only) without secrets. One email per user per week,
 * enforced by the service-only digest_email_sends ledger, which stores result codes only.
 */
export async function emailWeeklyDigest(
  client: SupabaseClient,
  recipients: string[],
  summary: Summary,
): Promise<Record<string, number> | { skipped: string }> {
  const { emailConfigured, sendEmail } = await import("./email-sender.server");
  if (!emailConfigured()) {
    console.info("weekly digest email skipped: not_configured");
    return { skipped: "not_configured" };
  }
  if (!recipients.length) return {};
  const { data, error } = await client
    .from("notification_preferences")
    .select("user_id")
    .in("user_id", recipients)
    .eq("weekly_digest_email", true);
  if (error) {
    console.error("weekly digest email skipped: prefs_error");
    return { skipped: "prefs_error" };
  }
  const week = summary.until.slice(0, 10);
  const text = digestEmailText(summary);
  const codes: Record<string, number> = {};
  for (const { user_id } of data ?? []) {
    const claim = await client
      .from("digest_email_sends")
      .insert({ user_id, week, code: "pending" })
      .select("user_id");
    if (claim.error || !claim.data?.length) {
      codes["rate_limited"] = (codes["rate_limited"] ?? 0) + 1;
      continue;
    }
    const { data: u } = await client.auth.admin.getUserById(user_id);
    const to = u?.user?.email;
    const res = to
      ? await sendEmail({ to: [to], subject: "Technology Radar — weekly summary", text })
      : ({ ok: false, code: "no_email" } as const);
    codes[res.code] = (codes[res.code] ?? 0) + 1;
    await client
      .from("digest_email_sends")
      .update({ code: res.code })
      .eq("user_id", user_id)
      .eq("week", week);
  }
  console.info("weekly digest email codes", JSON.stringify(codes));
  return codes;
}
