import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  analyzeCodeMap,
  codeMapPlugin,
  diffCodeMaps,
  diffMarkdown,
  moduleKind,
  packageName,
  schemaNames,
} from "./code-map";
import { LINK_DYNAMIC, LINK_TYPE_ONLY, type CodeMap } from "../src/lib/code-map.shared";

const SECRET = "sk_live_DO_NOT_LEAK_123";
const fixture = mkdtempSync(join(tmpdir(), "code-map-"));
const write = (rel: string, text: string) => {
  const file = join(fixture, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
write("tsconfig.json", JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
write(
  "supabase/tests/schema-current.sql",
  "CREATE TABLE public.radar_items (id int);\nCREATE VIEW public.radar_items_public AS SELECT 1;\nCREATE FUNCTION public.audit_record(x int) RETURNS void;\n",
);
write(
  "src/lib/a.ts",
  `// comment with ${SECRET}\nimport { b } from "./b";\nimport type { T } from "@/lib/types";\nimport icon from "../../diagrams/x.svg?url";\nimport { z } from "zod/v4";\nimport { readFileSync } from "node:fs";\nexport const key = "${SECRET}";\nexport const a = () => b + String(icon) + z + readFileSync;\nexport type U = T;\n`,
);
write("src/lib/b.ts", `import { a } from "./a";\nexport const b = 1;\nexport const c = () => a;\n`);
write("src/lib/types.ts", `export type T = string;\n`);
write(
  "src/lib/x.functions.ts",
  `import { createServerFn } from "@tanstack/react-start";\nexport const getX = createServerFn({ method: "GET" }).handler(async () => {\n  const db = {} as any;\n  await db.from("radar_items").select();\n  await db.from("branding_bucket");\n  await db.rpc("audit_record");\n  await db.rpc("not_in_schema");\n  return (await import("./c.server")).c;\n});\nconst hidden = createServerFn({ method: "GET" });\nvoid hidden;\n`,
);
write(
  "src/lib/c.server.ts",
  `import { b } from "./b";\nimport { b as again } from "./b";\nexport const c = b + again;\n`,
);
write(
  "src/routes/page.tsx",
  `import { createFileRoute } from "@tanstack/react-router";\nimport { getX } from "@/lib/x.functions";\nexport const Route = createFileRoute("/page")({ component: () => String(getX) });\n`,
);
write("src/lib/a.test.ts", `import { a } from "./a";\nvoid a;\n`);
write("src/hooks/useThing.ts", `export function useThing() {}\n`);

afterAll(() => rmSync(fixture, { recursive: true, force: true }));

const map = analyzeCodeMap(fixture);
const idx = (p: string) => map.modules.findIndex((m) => m.path === p);
const link = (from: string, to: string) =>
  map.links.find(([f, t]) => f === idx(from) && t === idx(to));

describe("component map analyser", () => {
  test("lists src files, skips tests, and sorts by path", () => {
    expect(map.modules.map((m) => m.path)).toEqual([
      "hooks/useThing.ts",
      "lib/a.ts",
      "lib/b.ts",
      "lib/c.server.ts",
      "lib/types.ts",
      "lib/x.functions.ts",
      "routes/page.tsx",
    ]);
  });

  test("resolves relative and tsconfig alias imports and flags dynamic and type-only links", () => {
    expect(link("lib/a.ts", "lib/b.ts")?.[2]).toBe(0);
    expect(link("lib/a.ts", "lib/types.ts")?.[2]).toBe(LINK_TYPE_ONLY);
    expect(link("lib/x.functions.ts", "lib/c.server.ts")?.[2]).toBe(LINK_DYNAMIC);
    expect(link("routes/page.tsx", "lib/x.functions.ts")?.[2]).toBe(0);
    // Two imports of one file make one link.
    expect(
      map.links.filter(([f, t]) => f === idx("lib/c.server.ts") && t === idx("lib/b.ts")),
    ).toHaveLength(1);
    // Assets (?url) and packages are not module links.
    expect(map.links.every(([f, t]) => f !== t && map.modules[f] && map.modules[t])).toBe(true);
  });

  test("records pages, server functions, schema tables and packages", () => {
    const fns = map.modules[idx("lib/x.functions.ts")]!;
    expect(fns.kind).toBe("server-functions");
    expect(fns.serverFns).toEqual(["getX"]);
    expect(fns.tables).toEqual(["radar_items"]);
    expect(fns.rpcs).toEqual(["audit_record"]);
    expect(map.modules[idx("routes/page.tsx")]!.route).toBe("/page");
    expect(map.modules[idx("lib/a.ts")]!.packages).toEqual(["zod"]);
    expect(map.modules[idx("hooks/useThing.ts")]!.kind).toBe("hook");
  });

  test("keeps no source text, comments or string values", () => {
    const json = JSON.stringify(map);
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain("comment");
    expect(json).not.toContain("branding_bucket");
    expect(json).not.toContain("not_in_schema");
  });

  test("is deterministic", () => {
    expect(JSON.stringify(analyzeCodeMap(fixture))).toBe(JSON.stringify(map));
  });

  test("helpers", () => {
    expect(packageName("@tanstack/react-router/x")).toBe("@tanstack/react-router");
    expect(packageName("zod/v4")).toBe("zod");
    expect(packageName("node:fs")).toBeNull();
    expect(packageName("virtual:code-map")).toBeNull();
    expect(moduleKind("components/manage/X.tsx")).toBe("component");
    expect(moduleKind("lib/y.server.ts")).toBe("server");
    expect(moduleKind("integrations/supabase/client.ts")).toBe("integration");
    const names = schemaNames(
      'CREATE TABLE public."quoted" (x int);\nCREATE OR REPLACE FUNCTION public.f() RETURNS int;',
    );
    expect([...names.relations]).toEqual(["quoted"]);
    expect([...names.functions]).toEqual(["f"]);
  });
});

describe("daily comparison", () => {
  test("lists added and removed files and new cycles", () => {
    const prev: CodeMap = {
      ...map,
      modules: map.modules.filter((m) => m.path !== "hooks/useThing.ts"),
      links: [],
    };
    const cyclic: CodeMap = {
      ...map,
      links: [...map.links, [idx("lib/b.ts"), idx("lib/c.server.ts"), 0]],
    };
    const d = diffCodeMaps(prev, cyclic);
    expect(d.added).toEqual(["hooks/useThing.ts"]);
    expect(d.removed).toEqual([]);
    expect(d.newCycles).toEqual([["lib/a.ts", "lib/b.ts", "lib/c.server.ts"]]);
    const md = diffMarkdown(d, "0123456789abcdef");
    expect(md).toContain("## Component map (commit `0123456`)");
    expect(md).toContain("| Files | 6 | 7 | +1 |");
    expect(md).toContain("- `src/hooks/useThing.ts`");
    expect(md).toContain("### New import cycles (1)");
    expect(md).not.toContain(SECRET);
  });

  test("first run has nothing to compare with", () => {
    const d = diffCodeMaps(null, map);
    expect(d.before).toBeNull();
    expect(d.added).toEqual([]);
    expect(diffMarkdown(d, null)).toContain("No previous run to compare with.");
  });
});

describe("vite plugin", () => {
  const plugin = codeMapPlugin(fixture);
  test("serves the map to the server build", () => {
    expect(plugin.resolveId("virtual:code-map")).toBe("\0virtual:code-map");
    expect(plugin.resolveId("./other")).toBeUndefined();
    const code = plugin.load.call({ environment: { name: "ssr" } }, "\0virtual:code-map");
    expect(code?.startsWith("export default {")).toBe(true);
  });
  test("refuses the browser build", () => {
    expect(() =>
      plugin.load.call({ environment: { name: "client" } }, "\0virtual:code-map"),
    ).toThrow(/server-only/);
  });
});

describe("this repository's map", () => {
  const real: CodeMap = analyzeCodeMap(join(import.meta.dir, ".."));
  const path = (i: number) => real.modules[i]!.path;

  test("holds only paths, identifiers and route paths", () => {
    const allowed = /^[\w$@./[\]()-]{1,160}$/;
    const strings: string[] = [];
    const collect = (v: unknown) => {
      if (typeof v === "string") strings.push(v);
      else if (Array.isArray(v)) v.forEach(collect);
      else if (v && typeof v === "object") Object.values(v).forEach(collect);
    };
    collect(real);
    expect(strings.filter((s) => !allowed.test(s))).toEqual([]);
  });

  test("the map reaches the client only through the admin server function", () => {
    const importersOf = (p: string) =>
      real.links.filter(([, t]) => path(t) === p).map(([f, , flags]) => [path(f), flags]);
    // Only the server function imports code-map.server, and only on demand.
    expect(importersOf("lib/code-map.server.ts")).toEqual([
      ["lib/code-map.functions.ts", LINK_DYNAMIC],
    ]);
    const fns = real.modules.find((m) => m.path === "lib/code-map.functions.ts");
    expect(fns?.serverFns).toEqual(["getCodeMap"]);
  });

  test("finds the known structure", () => {
    const manage = real.modules.find((m) => m.path === "routes/_authenticated/manage.tsx");
    expect(manage?.route).toBe("/_authenticated/manage");
    expect(real.modules.length).toBeGreaterThan(300);
    expect(real.links.length).toBeGreaterThan(real.modules.length);
  });
});

describe("daily workflow", () => {
  const text = readFileSync(
    join(import.meta.dir, "../.github/workflows/component-map.yml"),
    "utf8",
  );
  const wf = Bun.YAML.parse(text) as {
    on: { schedule: { cron: string }[] };
    permissions: Record<string, string>;
    jobs: { map: { if: string; steps: { uses?: string; run?: string }[] } };
  };

  test("runs daily and can only read", () => {
    expect(wf.on.schedule[0]?.cron).toMatch(/^\d+ \d+ \* \* \*$/);
    expect(wf.permissions).toEqual({ contents: "read", actions: "read" });
    expect(wf.jobs.map.if).toBe("github.repository == 'E20E-Tools/tech-radar-v2'");
  });

  test("never pushes, opens pull requests or deploys; actions are pinned", () => {
    const runs = wf.jobs.map.steps.map((s) => s.run ?? "").join("\n");
    expect(runs).not.toMatch(/git (push|commit)|gh pr|vercel/);
    for (const s of wf.jobs.map.steps) if (s.uses) expect(s.uses).toMatch(/@[0-9a-f]{40}$/);
  });
});
