import { createFileRoute } from "@tanstack/react-router";
import { BRAND_BUCKET } from "@/lib/brand-logo";
import { serveBrandFile } from "@/lib/brand-serve";

/** Site logo from the private branding bucket, served same-origin (core, never disabled). */
export const Route = createFileRoute("/brand/$file")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { log } = await import("@/lib/logger");
        return serveBrandFile(
          params.file,
          async (file) => {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            return supabaseAdmin.storage.from(BRAND_BUCKET).download(file);
          },
          log,
        );
      },
    },
  },
});
