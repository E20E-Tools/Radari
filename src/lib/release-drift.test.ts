import { describe, expect, test } from "bun:test";
import { FEATURES } from "./features";
import { releaseDrift, type LiveFeature } from "./release-drift";

const live = (): LiveFeature[] =>
  FEATURES.map((f) => ({
    key: f.key,
    core: !!f.core,
    default_on: f.defaultOn,
    depends_on: [...(f.dependsOn ?? [])],
    depends_on_any: [...(f.dependsOnAny ?? [])],
  }));

describe("releaseDrift", () => {
  test("matching build and database: no issues", () => {
    expect(
      releaseDrift(
        FEATURES,
        { count: 10, lastWhen: 5 },
        { features: live(), migrations: 10, lastMigrationAt: 5 },
      ),
    ).toEqual({ ok: true, issues: [] });
  });
  test("missing switch, changed default, extra switch and missing migrations", () => {
    const rows = live().filter((f) => f.key !== "compare");
    rows.find((f) => f.key === "timeline")!.default_on = false;
    rows.push({
      key: "old_thing",
      core: false,
      default_on: true,
      depends_on: [],
      depends_on_any: [],
    });
    const r = releaseDrift(
      FEATURES,
      { count: 12, lastWhen: 9 },
      { features: rows, migrations: 11, lastMigrationAt: 8 },
    );
    expect(r.ok).toBe(false);
    expect(r.issues).toEqual([
      'Switch "Compare" (compare) is missing from the database.',
      '"Timeline": default on/off differs.',
      'Database switch "old_thing" is not in this build.',
      "Database has 11 migrations; this build expects 12. Apply the missing ones.",
    ]);
  });
  test("database ahead of the build", () => {
    const r = releaseDrift(
      FEATURES,
      { count: 12, lastWhen: 9 },
      { features: live(), migrations: 13, lastMigrationAt: 10 },
    );
    expect(r.issues).toEqual([
      "Database has migrations newer than this build. Deploy the latest code.",
    ]);
  });
});
