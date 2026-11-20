import { createServerFn } from "@tanstack/react-start";
import { featureGuard } from "./features.functions";

/** Returns the company SSO domain only when a visitor chooses company sign-in. */
export const getSsoDomain = createServerFn({ method: "POST" })
  .middleware([featureGuard("sso")])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.rpc("radar_sso_domain");
    return { domain: typeof data === "string" ? data : "" };
  });
