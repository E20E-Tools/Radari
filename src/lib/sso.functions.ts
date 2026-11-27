import { createServerFn } from "@tanstack/react-start";
import { featureGuard } from "./features.functions";

/**
 * Returns the company SSO domain only when a visitor chooses company sign-in. Public, so it is rate
 * limited per visitor like the other anonymous reads (fails open: a limiter fault must not block
 * sign-in); over the limit it answers with no domain (review 2026-11-27 L7).
 */
export const getSsoDomain = createServerFn({ method: "POST" })
  .middleware([featureGuard("sso")])
  .handler(async () => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { checkRateLimit } = await import("./rate-limit");
    const rate = await checkRateLimit(getRequest(), "auth:sso-domain", "anonymous");
    if (!rate.allowed) return { domain: "" };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.rpc("radar_sso_domain");
    return { domain: typeof data === "string" ? data : "" };
  });
