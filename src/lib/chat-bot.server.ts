import { createClient } from "@supabase/supabase-js";
import { readTextCapped } from "@/lib/dependency-ingest-read";
import { hashApiKey } from "@/lib/api-keys";
import { siteUrl } from "@/lib/site-url";
import {
  buildAnswer,
  CHAT_BODY_LIMIT,
  CHAT_RATE,
  CHAT_SECRETS,
  HELP_TEXT,
  notFoundText,
  parseQuery,
  rankMatches,
  RATE_LIMITED_TEXT,
  slackReply,
  teamsReply,
  toPublicTech,
  UNAVAILABLE_TEXT,
  verifySlack,
  verifyTeams,
  type ChatAnswer,
  type PublicTech,
} from "@/lib/chat-bot";

export type ChatPlatform = "slack" | "teams";
const NO_STORE = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE });

export interface ChatDeps {
  /** Public radar rows for a name query (anonymous key: RLS limits reads to `radar_items_public`). */
  search: (query: string) => Promise<{ items: PublicTech[]; quadrants: Record<string, string> }>;
  /** Counts one lookup; false = over the limit or the limiter could not be checked (fail closed). */
  allow: (platform: ChatPlatform, workspace: string, user: string) => Promise<boolean>;
  featureOn: () => Promise<boolean>;
  secret: (platform: ChatPlatform) => string | undefined;
  site: () => string;
}

/** Same filter-safe characters parseQuery keeps; PostgREST wildcards and separators never pass. */
const likePattern = (q: string) => `%${q.replace(/[%_*,()\\]/g, " ")}%`;

export async function publicSearch(query: string) {
  const sb = createClient(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const [{ data, error }, { data: cfg }] = await Promise.all([
    sb
      .from("radar_items_public")
      .select("id,data")
      .ilike("data->>name", likePattern(query))
      .limit(25),
    sb.rpc("radar_config_public"),
  ]);
  if (error) throw new Error("radar_unavailable");
  const cats = ((Array.isArray(cfg) ? cfg : []) as { key: string; value: unknown }[]).find(
    (r) => r.key === "categories",
  )?.value;
  const quadrants = Object.fromEntries(
    (Array.isArray(cats) ? cats : [])
      .filter((c): c is { id: string; name: string } => !!c && typeof c.id === "string")
      .map((c) => [c.id, String(c.name ?? c.id)]),
  );
  return {
    items: (data ?? []).map(toPublicTech).filter((t): t is PublicTech => t !== null),
    quadrants,
  };
}

async function rateAllow(platform: ChatPlatform, workspace: string, user: string) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const salt = new Date().toISOString().slice(0, 10);
    const hit = async (scope: string, id: string, limit: number) => {
      const { data, error } = await supabaseAdmin.rpc("api_rate_hit_window", {
        _client: await hashApiKey(`${salt}|${platform}|${id}`),
        _endpoint: `chat_bot:${scope}`,
        _limit: limit,
        _window_seconds: 60,
      });
      return !error && (data as { allowed?: boolean } | null)?.allowed === true;
    };
    // Workspace first so one noisy workspace cannot spend other users' allowance.
    return (
      (await hit("workspace", workspace, CHAT_RATE.workspace)) &&
      (await hit("user", `${workspace}|${user}`, CHAT_RATE.user))
    );
  } catch {
    return false;
  }
}

export const defaultChatDeps: ChatDeps = {
  search: publicSearch,
  allow: rateAllow,
  featureOn: async () => {
    const { requireFeature } = await import("@/lib/features.server");
    try {
      await requireFeature("chat_bot");
      return true;
    } catch {
      return false;
    }
  },
  secret: (p) => process.env[CHAT_SECRETS[p]]?.trim() || undefined,
  site: siteUrl,
};

const id = (v: unknown) =>
  typeof v === "string" && /^[A-Za-z0-9:._@-]{1,120}$/.test(v) ? v : "unknown";

/**
 * Order: size cap → secret present → signature (no database work before it) → feature switch →
 * rate limit (fail closed) → public read. Only signed requests reach the database.
 */
export async function handleChat(
  platform: ChatPlatform,
  request: Request,
  deps: ChatDeps = defaultChatDeps,
): Promise<Response> {
  const limit = CHAT_BODY_LIMIT[platform];
  const len = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(len) || len > limit) return json({ error: "too_large" }, 413);
  const body = await readTextCapped(request, limit);
  if (body === null) return json({ error: "too_large" }, 413);
  const secret = deps.secret(platform);
  if (!secret) return json({ error: "not_configured" }, 503);
  const check =
    platform === "slack"
      ? await verifySlack(request.headers, body, secret)
      : await verifyTeams(request.headers, body, secret);
  if (!check.ok) return json({ error: check.code }, 401);
  if (!(await deps.featureOn())) return json({ error: "feature_disabled" }, 404);

  let text = "";
  let workspace = "unknown";
  let user = "unknown";
  if (platform === "slack") {
    const form = new URLSearchParams(body);
    if (form.get("ssl_check") === "1")
      return new Response(null, { status: 200, headers: NO_STORE });
    text = form.get("text") ?? "";
    workspace = id(form.get("team_id"));
    user = id(form.get("user_id"));
  } else {
    try {
      const a = JSON.parse(body) as {
        text?: unknown;
        from?: { id?: unknown; aadObjectId?: unknown };
        channelData?: { tenant?: { id?: unknown } };
      };
      text = typeof a.text === "string" ? a.text : "";
      workspace = id(a.channelData?.tenant?.id);
      user = id(a.from?.aadObjectId ?? a.from?.id);
    } catch {
      return json({ error: "bad_request" }, 400);
    }
  }
  const reply = (a: ChatAnswer | string) =>
    json(platform === "slack" ? slackReply(a) : teamsReply(a));

  if (!(await deps.allow(platform, workspace, user))) return reply(RATE_LIMITED_TEXT);
  const q = parseQuery(text);
  if (q.kind === "help") return reply(HELP_TEXT);
  try {
    const { items, quadrants } = await deps.search(q.query);
    const answer = buildAnswer(
      q.query,
      rankMatches(items, q.query),
      (qid) => quadrants[qid] ?? "",
      deps.site(),
    );
    return reply(answer ?? notFoundText(q.query));
  } catch {
    return reply(UNAVAILABLE_TEXT);
  }
}
