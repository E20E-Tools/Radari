import type { Theme } from "./theme";

// New opt-in key: legacy personal theme settings remain ignored.
export const PERSONAL_MODE_KEY = "radar-night-mode-v1";
export function parsePersonalMode(value: unknown): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}
export function effectiveMode(saved: Theme, personal: unknown): Theme {
  return parsePersonalMode(personal) ?? saved;
}
