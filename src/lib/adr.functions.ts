import { featureGuard } from "./features.functions";
import { isActiveAdminCaller } from "./admin-guard";
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { adrAccess, parseAllowedRepos, toRawAdrUrl } from "@/lib/adr";
import { fetchAdrRaw } from "@/lib/adr-fetch";

/** Admins: allowed ADR repositories from server env (read-only display). */
export const adrSourceInfo = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth, featureGuard("adr_viewer")])
  .handler(async ({ context }) => {
    const data = await isActiveAdminCaller(context, "adr_sources");
    if (!data) return { repos: [] as string[], token: false };
    return {
      repos: parseAllowedRepos(process.env["ADR_ALLOWED_REPOS"]).map((r) =>
        r.prefix ? `${r.repo}:${r.prefix}` : r.repo,
      ),
      token: Boolean(process.env["GITHUB_ADR_TOKEN"]),
    };
  });

/** Fetches an ADR markdown file from an approved repository for signed-in role holders. */
export const fetchAdr = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("adr_viewer")])
  .inputValidator((i: { url: string }) => ({ url: String(i?.url ?? "").slice(0, 1000) }))
  .handler(async ({ data, context }) => {
    const { data: holder } = await context.supabase.rpc("is_role_holder", {
      _user_id: context.userId,
    });
    if (!holder) return { ok: false as const, error: "forbidden" };
    const extra = (process.env["ADR_ALLOWED_HOSTS"] ?? "").split(",");
    const raw = toRawAdrUrl(data.url, extra);
    if (!raw) return { ok: false as const, error: "not_approved" };
    const access = adrAccess(raw, parseAllowedRepos(process.env["ADR_ALLOWED_REPOS"]));
    if (!access.allowed) return { ok: false as const, error: "not_approved" };
    return fetchAdrRaw(raw, access.sendToken ? process.env["GITHUB_ADR_TOKEN"] : undefined);
  });
