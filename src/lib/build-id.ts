/**
 * Identifier of the running build: a timestamp plus random suffix fixed at build time
 * (vite `define`). Reveals nothing beyond "which build"; used only by the new-version notice.
 */
declare const __APP_BUILD_ID__: string | undefined;

export const BUILD_ID: string =
  typeof __APP_BUILD_ID__ === "string" && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : "dev";
