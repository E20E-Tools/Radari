import { createFileRoute } from "@tanstack/react-router";
import { getRouterInstance } from "@tanstack/react-start";
import {
  isSitemapRouteIncluded,
  sitemapPathForLocation,
  sitemapStaticPaths,
  sitemapXML,
  type SitemapEntry,
} from "@/lib/sitemap";

const BASE_URL = "https://radar.e20e.tools";

export const Route = createFileRoute("/sitemap.xml")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        const router = await getRouterInstance();
        const entries: SitemapEntry[] = sitemapStaticPaths(router).map((path) => ({ path }));

        // Dynamic public content: technology detail pages and radar sections,
        // read through the publishable key and the existing public read policies.
        const techRoute = router.routesById["/tech/$itemId"];
        const sectionRoute = router.routesById["/sections/$sectionId"];
        if (isSitemapRouteIncluded(techRoute) || isSitemapRouteIncluded(sectionRoute)) {
          const { createClient } = await import("@supabase/supabase-js");
          const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
          const supabase = createClient(process.env["SUPABASE_URL"]!, key, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: {
              fetch: (input, init) => {
                const headers = new Headers(init?.headers);
                if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`)
                  headers.delete("Authorization");
                headers.set("apikey", key);
                return fetch(input, {
                  ...init,
                  headers,
                  signal: init?.signal ?? AbortSignal.timeout(10_000),
                });
              },
            },
          });

          const pageSize = 1000;
          const sections = new Set<string>();
          for (let offset = 0; ;) {
            const { data: rows, error } = await supabase
              .from("radar_items_public")
              .select("id, data")
              .order("id")
              .range(offset, offset + pageSize - 1);
            if (error) throw error;
            if (rows.length === 0) break;
            for (const row of rows) {
              if (isSitemapRouteIncluded(techRoute)) {
                const location = router.buildLocation({
                  to: "/tech/$itemId",
                  params: { itemId: row.id },
                  search: () => ({}),
                  hash: "",
                });
                const path = sitemapPathForLocation(router, location, "/tech/$itemId");
                if (path) entries.push({ path });
              }
              const quadrant = (row.data as { quadrant?: string } | null)?.quadrant;
              if (quadrant) sections.add(quadrant);
            }
            offset += rows.length;
          }

          if (isSitemapRouteIncluded(sectionRoute)) {
            for (const sectionId of [...sections].sort()) {
              const location = router.buildLocation({
                to: "/sections/$sectionId",
                params: { sectionId },
                search: () => ({}),
                hash: "",
              });
              const path = sitemapPathForLocation(router, location, "/sections/$sectionId");
              if (path) entries.push({ path });
            }
          }
        }

        if (entries.length === 0) {
          return new Response(
            'No pages are included in this sitemap. Check route decisions and ancestor exclusions. Setting "exclude-subtree" on the root excludes the entire site.',
            { status: 404, headers: { "Cache-Control": "no-store" } },
          );
        }
        return new Response(sitemapXML(BASE_URL, entries), {
          headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" },
        });
      },
    },
  },
});
