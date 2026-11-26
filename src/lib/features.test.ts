import { describe, test, expect } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FEATURES,
  AUDIENCES,
  featureState,
  isFeatureAllowed,
  stageFeature,
  changedFeatures,
  featureForPath,
  type FeatureFlags,
  type FeatureRole,
} from "./features";
import { visibleMenu } from "./nav-menu";
import { ARCHITECTURE_ASSISTANTS } from "./ai-architecture";
describe("service switch rules", () => {
  test("Archy can be disabled and restored without changing other AI services", () => {
    const saved: FeatureFlags = {};
    const off = stageFeature(saved, "ai_assistant", { enabled: false });
    for (const role of ["guest", "viewer", "editor", "admin"] as const) {
      expect(isFeatureAllowed("ai_assistant", off, role)).toBe(false);
      expect(
        isFeatureAllowed(
          "ai_assistant",
          stageFeature(off, "ai_assistant", { enabled: true }),
          role,
        ),
      ).toBe(true);
      expect(isFeatureAllowed("ai_insights", off, role)).toBe(true);
    }
    expect(changedFeatures(saved, off)).toEqual([
      { key: "ai_assistant", enabled: false, audience: "everyone" },
    ]);
    expect(saved).toEqual({});
  });
  test("existing services remain on; AI trends and AI Suggest email default off", () => {
    // 67 + five switches added 24 Nov 2026 (all on by default) + ticketing and chat bot (off).
    expect(FEATURES).toHaveLength(74);
    expect(new Set(FEATURES.map((f) => f.key)).size).toBe(74);
    // 67 + five switches added 24 Nov 2026 (all on by default) + three governance health
    // switches (staged, off by default).
    expect(FEATURES).toHaveLength(75);
    expect(new Set(FEATURES.map((f) => f.key)).size).toBe(75);
    // 67 + five switches added 24 Nov 2026 (all on by default) + usage discovery (off).
    expect(FEATURES).toHaveLength(73);
    expect(new Set(FEATURES.map((f) => f.key)).size).toBe(73);
    // 67 + five switches added 24 Nov 2026 (all on by default) + two lifecycle switches (off).
    expect(FEATURES).toHaveLength(74);
    expect(new Set(FEATURES.map((f) => f.key)).size).toBe(74);
    // 67 + five switches added 24 Nov 2026 (all on by default) + six architecture assistants
    // (staged, off by default).
    expect(FEATURES).toHaveLength(78);
    expect(new Set(FEATURES.map((f) => f.key)).size).toBe(78);
    const offByDefault = new Set([
      "ai_trends",
      "ai_suggest_email",
      "evaluation_reminder",
      "tech_feedback_summary",
      "request_update_email",
      "teams_notifications",
      // Scheduled email/backup jobs stay off until the owner approves them (database default).
      "monthly_report_email",
      "scheduled_backup",
      // Outbound tickets and the inbound chat bot stay off until the owner activates them.
      "ticketing",
      "chat_bot",
      // Governance health batch: staged in supabase/pending, off until the owner approves.
      "health_score",
      "exit_plan_tracking",
      "radar_comparison",
      // Usage discovery stays off until the owner approves the GitHub token and schedule.
      "usage_discovery",
      // Lifecycle data and its AI summary stay off until the staged SQL is approved.
      "lifecycle_data",
      "ai_release_notes",
      // Architecture assistants: staged in supabase/pending, off until the owner approves.
      ...ARCHITECTURE_ASSISTANTS,
    ]);
    expect(FEATURES.filter((f) => !offByDefault.has(f.key)).every((f) => f.defaultOn)).toBe(true);
    expect(FEATURES.find((f) => f.key === "ai_trends")?.defaultOn).toBe(false);
    expect(FEATURES.find((f) => f.key === "ai_suggest_email")?.defaultOn).toBe(false);
    expect(isFeatureAllowed("ai_trends", {}, "admin")).toBe(false);
  });
  for (const key of [
    "radar_home",
    "tech_detail",
    "governance_center",
    "appearance",
    "backups",
    "settings_access",
    "identity_security",
    "help",
  ]) {
    test(`${key} cannot be disabled or audience-limited`, () => {
      const flags: FeatureFlags = { [key]: { key, enabled: false, audience: "admins" } };
      expect(featureState(key, flags)).toEqual({ key, enabled: true, audience: "everyone" });
      expect(isFeatureAllowed(key, flags, "guest")).toBe(true);
      expect(stageFeature({}, key, { enabled: false })).toEqual({});
    });
  }
  for (const child of [
    "ai_assistant",
    "ai_analyst",
    "ai_monthly_review",
    "ai_classify",
    "ai_insights",
    "ai_trends",
  ]) {
    test(`AI off stops ${child}`, () => {
      expect(
        isFeatureAllowed(
          child,
          { ai: { key: "ai", enabled: false, audience: "everyone" } },
          "admin",
        ),
      ).toBe(false);
    });
  }
  test("dashboard off stops saved views", () => {
    expect(
      isFeatureAllowed(
        "saved_views",
        { dashboard: { key: "dashboard", enabled: false, audience: "everyone" } },
        "admin",
      ),
    ).toBe(false);
  });
  test("retired switches are gone", () => {
    for (const key of ["email_server", "editions", "whats_new", "board_review"])
      expect(FEATURES.some((f) => f.key === key)).toBe(false);
  });
  test("follows off stops weekly digest", () => {
    expect(
      isFeatureAllowed(
        "weekly_digest",
        { follows: { key: "follows", enabled: false, audience: "everyone" } },
        "admin",
      ),
    ).toBe(false);
  });
  test("API keys need public API OR Git sync", () => {
    const off = {
      public_api: { key: "public_api", enabled: false, audience: "everyone" as const },
      git_sync: { key: "git_sync", enabled: false, audience: "everyone" as const },
    };
    expect(isFeatureAllowed("api_keys", off, "admin")).toBe(false);
    expect(
      isFeatureAllowed(
        "api_keys",
        { ...off, git_sync: { ...off.git_sync, enabled: true } },
        "admin",
      ),
    ).toBe(true);
  });
  const roles: FeatureRole[] = ["guest", "signed_in", "viewer", "editor", "admin"];
  const matrix: Record<string, boolean[]> = {
    everyone: [true, true, true, true, true],
    signed_in: [false, false, true, true, true],
    staff: [false, false, false, true, true],
    admins: [false, false, false, false, true],
  };
  for (const audience of AUDIENCES)
    for (const [index, role] of roles.entries())
      test(`${audience} / ${role}`, () => {
        expect(
          isFeatureAllowed(
            "compare",
            { compare: { key: "compare", enabled: true, audience } },
            role,
          ),
        ).toBe(matrix[audience]?.[index] ?? false);
      });
  test("staging then discard leaves saved state untouched", () => {
    const saved: FeatureFlags = {};
    const staged = stageFeature(saved, "compare", { enabled: false });
    expect(changedFeatures(saved, staged)).toEqual([
      { key: "compare", enabled: false, audience: "everyone" },
    ]);
    expect(saved).toEqual({});
    expect(changedFeatures(saved, saved)).toEqual([]);
  });
  test("menu hides Compare then restores it without deleting saved entries", () => {
    const off = { compare: { key: "compare", enabled: false, audience: "everyone" as const } };
    const has = (flags: FeatureFlags) =>
      visibleMenu(undefined, "admin", false, flags)
        .flatMap((e) => e.children ?? [e])
        .some((e) => e.to === "/compare");
    expect(has(off)).toBe(false);
    expect(has({})).toBe(true);
  });
  test("all non-core page and API routes have exactly one owner", () => {
    const exceptions = new Set([
      "/__root",
      "/_authenticated",
      "/_authenticated/route",
      "/auth",
      "/reset-password",
      "/manage",
      "/manage/help",
      "/manage/governance",
      "/unavailable",
      "/api/public/csp-report",
      // Public uptime monitor is deliberately always on, independent of feature switches.
      "/api/public/health",
      // Public SEO endpoints: no feature switch, always on like robots.txt.
      "/sitemap.xml",
      "/sitemap[.]xml",
      // Build ID for the new-version notice: core, always on for guests and users.
      "/version.json",
      "/version[.]json",
      // Retired pages that only forward old links to History.
      "/editions",
      "/whats-new",
    ]);
    function walk(dir: string): string[] {
      return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
      );
    }
    for (const file of walk(join(import.meta.dir, "../routes")).filter((f) => /\.tsx?$/.test(f))) {
      const code = readFileSync(file, "utf8");
      const match = code.match(/createFileRoute\(["']([^"']+)["']\)/);
      if (!match) continue;
      const raw = match[1] ?? "";
      const path = raw
        .replace("/_authenticated", "")
        .replace("manage_", "manage")
        .replace("board_", "board")
        .replace("requests_", "requests");
      if (exceptions.has(raw) || exceptions.has(path)) continue;
      expect(featureForPath(path), file).toBeDefined();
      const owners = FEATURES.filter((f) =>
        [...f.routes, ...f.apiRoutes, ...f.jobs].some(
          (pattern) =>
            featureForPath(path)?.key === f.key &&
            (pattern === path || (pattern.endsWith("*") && path.startsWith(pattern.slice(0, -1)))),
        ),
      );
      expect(owners.length, file).toBe(1);
    }
  });
});
