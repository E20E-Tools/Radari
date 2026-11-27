import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

/** Public recovery action: never disclose account existence or the suppression decision. */
export const requestPasswordReset = createServerFn({ method: "POST" })
  .validator((value: unknown) =>
    z.object({ email: z.string().trim().email().max(320) }).parse(value),
  )
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const request = getRequest();
    const { checkRateLimit } = await import("./rate-limit");
    const rate = await checkRateLimit(request, "auth:password-reset", "anonymous", true);
    if (!rate.allowed) return { ok: true };
    const { sendPasswordReset } = await import("./email-sender.server");
    const { passwordResetRedirect } = await import("./site-url");
    await sendPasswordReset({ email: data.email }, passwordResetRedirect()).catch(() => false);
    return { ok: true };
  });
