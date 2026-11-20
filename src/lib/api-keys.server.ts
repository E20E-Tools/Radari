import { hashApiKey, hasApiScope, type ApiScope } from "./api-keys";
import { typedRpc } from "@/lib/typed-rpc";
/** Only a service-role RPC can read hashes; failures fail closed. */
export async function verifyApiKey(
  authorization: string | null,
  scope: ApiScope,
): Promise<boolean> {
  const match = /^Bearer (rk_[A-Za-z0-9_-]{43})$/.exec(authorization ?? "");
  if (!match) return false;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await typedRpc(supabaseAdmin, "api_key_verify", {
    _hash: await hashApiKey(match[1]!),
  });
  return !error && Array.isArray(data) && data.length === 1 && hasApiScope(data[0]!.scopes, scope);
}
