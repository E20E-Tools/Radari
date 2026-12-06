import map from "virtual:code-map";
import type { CodeMap } from "./code-map.shared";

/**
 * Server only. The component map of the code this build was made from (scripts/code-map.ts).
 * Imported only from the admin server function, so it never reaches the browser bundle; the
 * plugin also refuses to load it for the client build.
 */
export function readCodeMap(): CodeMap {
  return map;
}
