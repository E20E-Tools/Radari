import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { featureGuard } from "./features.functions";
import { assertActiveAdmin } from "./admin-guard";
import type { ParseResult } from "./radar-comparison";

/**
 * Admin-only import of another radar's export by URL, for read-only comparison. SSRF controls
 * (docs/OUTBOUND-HTTP.md): https only, exact host allowlist from the server environment
 * (`RADAR_COMPARE_HOSTS`, empty = URL import off), no IP literals or credentials, public
 * addresses only (DNS-over-HTTPS check), redirects refused, one 10 s deadline and a 5 MB cap.
 * The result is parsed here and only the normalised technologies (name, ring, quadrant) return.
 */
export const fetchComparisonRadar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("radar_comparison")])
  .validator((d: unknown) =>
    z
      .object({ url: z.string().trim().min(8).max(2000) })
      .strict()
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<ParseResult> => {
    await assertActiveAdmin(context, "radar_comparison_fetch");
    const { requireAuthRate } = await import("./auth-rate.server");
    await requireAuthRate(context.userId, "radarComparison:fetchComparisonRadar");
    const { checkComparisonUrl, comparisonHosts, parseRadarExport, COMPARISON_MAX_BYTES } =
      await import("./radar-comparison");
    const hosts = comparisonHosts(process.env["RADAR_COMPARE_HOSTS"]);
    if (!hosts.length)
      return {
        ok: false,
        error: "Importing by URL is not set up. Upload the export file instead.",
      };
    const url = checkComparisonUrl(data.url, hosts);
    if (!url)
      return { ok: false, error: "That address is not on the approved list of radar sites." };
    const { fetchRadarExport } = await import("./radar-comparison-fetch.server");
    const got = await fetchRadarExport(url.toString(), COMPARISON_MAX_BYTES);
    if (!got.ok) return { ok: false, error: got.error };
    return parseRadarExport(got.text);
  });
