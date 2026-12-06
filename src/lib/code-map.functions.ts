import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertActiveAdmin } from "./admin-guard";
import { BUILD_ID } from "./build-id";
import type { CodeMap } from "./code-map.shared";

export interface CodeMapView {
  map: CodeMap;
  /** Commit the running deployment was built from, when the host reports it. */
  commit: string | null;
  build: string;
}

/**
 * Settings -> System health -> Component map (admins only). Returns the map made at build time;
 * nothing is analysed at request time and no source text is included.
 */
export const getCodeMap = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<CodeMapView> => {
    await assertActiveAdmin(context, "code_map");
    const { readCodeMap } = await import("./code-map.server");
    const { deploymentInfo } = await import("./architecture.shared");
    return {
      map: readCodeMap(),
      commit: deploymentInfo(process.env, BUILD_ID).commit,
      build: BUILD_ID,
    };
  });
