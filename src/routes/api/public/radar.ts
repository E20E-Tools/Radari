import { createFileRoute } from "@tanstack/react-router";
import { createClient } from "@supabase/supabase-js";
import { EXPORT_SCHEMA_VERSION, publicCsv, toPublicRecord } from "@/lib/search";
import { readAll } from "@/lib/read-all";

// Read-only public export of the published radar (sanitized projection only). ?format=json|csv
export const Route = createFileRoute("/api/public/radar")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { checkRateLimit, tooManyRequests } = await import("@/lib/rate-limit");
        const rate = await checkRateLimit(request, "radar", "anonymous");
        if (!rate.allowed) return tooManyRequests(rate, request.headers.get("accept-language"));
        const url = new URL(request.url);
        const format = url.searchParams.get("format") === "csv" ? "csv" : "json";
        const sb = createClient(
          process.env["SUPABASE_URL"]!,
          process.env["SUPABASE_PUBLISHABLE_KEY"]!,
          { auth: { persistSession: false } },
        );
        const { publicRecordStatus, toStatusDateMap } = await import("@/lib/item-status");
        const [{ data, error }, { data: dateRows }] = await Promise.all([
          // Paged: one response is capped by the server's max rows, which would cut the export short.
          readAll((from, to) =>
            sb
              .from("radar_items_public")
              .select("id,data,sort")
              .order("sort")
              .order("id")
              .range(from, to),
          ),
          sb.rpc("radar_item_status_dates"),
        ]);
        const dates = toStatusDateMap(dateRows);
        if (error) return Response.json({ error: "unavailable" }, { status: 503 });
        const records = (data ?? []).map((r) =>
          toPublicRecord(
            publicRecordStatus({ ...(r.data as Record<string, unknown>), id: r.id }, dates),
          ),
        );
        const headers = {
          "Cache-Control": "public, max-age=300",
          "X-Schema-Version": EXPORT_SCHEMA_VERSION,
          "Access-Control-Allow-Origin": "*",
        };
        if (format === "csv") {
          return new Response(publicCsv(records), {
            headers: {
              ...headers,
              "Content-Type": "text/csv; charset=utf-8",
              "Content-Disposition": 'attachment; filename="tech-radar.csv"',
            },
          });
        }
        return Response.json(
          {
            schemaVersion: EXPORT_SCHEMA_VERSION,
            generatedAt: new Date().toISOString(),
            count: records.length,
            items: records,
          },
          { headers },
        );
      },
    },
  },
});
