import { expect, test } from "bun:test";

const ALLOWED = new Set([
  "SUPABASE_PROJECT_ID",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_URL",
  "VITE_SUPABASE_PROJECT_ID",
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_URL",
]);

test("the settings file carries only public project values, never secrets", async () => {
  const file = Bun.file(".env");
  if (!(await file.exists())) return;
  const lines = (await file.text())
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  for (const line of lines) {
    const [key, ...rest] = line.split("=");
    const value = rest.join("=").replace(/^"|"$/g, "");
    expect(ALLOWED.has(key!)).toBe(true);
    if (key!.endsWith("PUBLISHABLE_KEY")) expect(value.startsWith("sb_secret_")).toBe(false);
    expect(/service_role|sb_secret_/i.test(value)).toBe(false);
  }
});
