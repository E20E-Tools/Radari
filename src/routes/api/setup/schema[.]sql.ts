// TEMPORARY (V2 bootstrap, 2026-11-20): lets the new, empty database fetch its schema once
// (the same supabase/v2/schema.sql already in this repository; no data). Served only when
// SETUP_TOKEN is set and the request carries it. Remove this file and SETUP_TOKEN afterwards.
import { createFileRoute } from "@tanstack/react-router";
import schemaSql from "../../../../supabase/v2/schema.sql?raw";

export const Route = createFileRoute("/api/setup/schema.sql")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const expected = process.env["SETUP_TOKEN"];
        const given = request.headers.get("x-setup-token") ?? "";
        if (!expected || expected.length < 32)
          return Response.json({ error: "not_found" }, { status: 404 });
        const { createHash, timingSafeEqual } = await import("node:crypto");
        const digest = (v: string) => createHash("sha256").update(v, "utf8").digest();
        if (!timingSafeEqual(digest(given), digest(expected)))
          return Response.json({ error: "not_found" }, { status: 404 });
        return new Response(schemaSql, {
          headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
        });
      },
    },
  },
});
