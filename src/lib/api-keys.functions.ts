import { requireAuthRate } from "./auth-rate.server";
import { featureGuard } from "./features.functions";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertAdmin } from "./admin-guard";
import { generateApiKey, hashApiKey } from "./api-keys";
export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  created_at: string;
  expires_at: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
}
const adminDb = assertAdmin;
export const listApiKeys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("api_keys")])
  .handler(async ({ context }) => {
    const db = await adminDb(context);
    const { data, error } = await db.rpc("api_keys_list");
    if (error) throw new Error("Unable to list API keys");
    return (data ?? []) as ApiKeySummary[];
  });
export const createApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("api_keys")])
  .inputValidator((input: { name: string; scopes: string[]; expires_at: string | null }) =>
    z
      .object({
        name: z.string().trim().min(1).max(120),
        scopes: z.array(z.enum(["read", "sync"])).min(1),
        expires_at: z
          .string()
          .datetime()
          .nullable()
          .refine((v) => v === null || Date.parse(v) > Date.now()),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "api-keys:createApiKey");
    const db = await adminDb(context);
    const key = generateApiKey();
    const { error } = await db.rpc("api_key_create", {
      _name: data.name,
      _scopes: data.scopes,
      _expires_at: data.expires_at,
      _hash: await hashApiKey(key),
      _prefix: key.slice(0, 11),
    });
    if (error) throw new Error("Unable to create API key");
    return { key };
  });
export const revokeApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, featureGuard("api_keys")])
  .inputValidator((input: { id: string }) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireAuthRate(context.userId, "api-keys:revokeApiKey");
    const db = await adminDb(context);
    const { error } = await db.rpc("api_key_revoke", { _id: data.id });
    if (error) throw new Error("Unable to revoke API key");
    return { ok: true };
  });
